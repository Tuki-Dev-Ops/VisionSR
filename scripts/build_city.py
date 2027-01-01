"""Build the city along each recorded drive: every mapped building at its true size.

    uv venv .city && uv pip install --python .city/bin/python duckdb shapely httpx numpy
    .city/bin/python scripts/build_city.py fetch <folder with the unpacked 3D-GloBFP tiles>
    <blender python> scripts/build_city.py build     # same Python as build_models.py

``fetch`` merges the open data into ``ai/configs/driving/city/<drive>.json.gz``:

* OpenStreetMap (ODbL): outlines, building parts, height, floors, colour, roof shape.
* Shi et al., buildings of East Asia (CC BY 4.0, https://doi.org/10.5281/zenodo.8174931),
  as merged by Overture Maps (ODbL): outlines OpenStreetMap does not have.
* 3D-GloBFP (CC BY 4.0, https://doi.org/10.5281/zenodo.15487037): heights estimated from
  satellite data, only where OpenStreetMap has neither a height nor a floor count. Files
  2423, 2426 and 2429 of https://doi.org/10.6084/m9.figshare.28906499 cover the drives.

``build`` turns that into ``frontend/public/driving/<drive>-city.glb`` and ``-city.json``.
Footprints and heights are data. Window rhythm, shopfronts, signs (blank) and rooftop plant
are typical of the building's height and use, not surveyed.

The GLB holds ``<material>@<column>_<row>`` nodes, one per material and 100 m tile, and
``prop.<kind>``: rooftop units, tanks, signs and awnings, modelled once. The JSON says where
each copy of those stands and where each building's height comes from.
"""

from __future__ import annotations

import gzip
import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[1]
DRIVES = REPO_ROOT / "ai" / "configs" / "driving"
CITY = DRIVES / "city"
OUT = REPO_ROOT / "frontend" / "public" / "driving"

#: Buildings up to this far from the route are kept: the scene draws nothing beyond it.
REACH_M = 350
#: Walls this close to the route, and facing it, get modelled windows and shopfronts.
DETAIL_M = 60
TILE_M = 100
#: The one file of the release that covers Seoul and Wonju, out of 512.
OVERTURE = (
    "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-12-16.0/theme=buildings/"
    "type=building/part-00504-5d721276-08c3-564b-ab5e-39bd019fc428-c000.zstd.parquet"
)

Ring = list[tuple[float, float]]

# ── Fetching ─────────────────────────────────────────────────────────────────────────────


def to_float(text: str | None) -> float | None:
    try:
        return float((text or "").split(";")[0].removesuffix("m").strip())
    except ValueError:
        return None


def openstreetmap(box: tuple[float, float, float, float]) -> list[dict[str, Any]]:
    import httpx

    w, s, e, n = box
    area = f"({s},{w},{n},{e})"
    query = (
        "[out:json][timeout:50];("
        + "".join(
            f'{kind}["{key}"]{area};'
            for kind in ("way", "relation")
            for key in ("building", "building:part")
        )
        + ");out body geom;"
    )
    response = httpx.post(
        "https://overpass-api.de/api/interpreter",
        data={"data": query},
        headers={"User-Agent": "visionsr-build-city/0.1"},
        timeout=90,
    )
    response.raise_for_status()
    elements: list[dict[str, Any]] = response.json()["elements"]
    return elements


def overture_extras(box: tuple[float, float, float, float]) -> list[tuple[str, bytes]]:
    """Outlines (id, WKB) in Overture that did not come from OpenStreetMap."""
    import duckdb

    w, s, e, n = box
    db = duckdb.connect()
    db.execute("install httpfs; load httpfs; install spatial; load spatial; set threads=4")
    rows: list[tuple[str, bytes]] = db.execute(
        "select id, ST_AsWKB(geometry) from read_parquet(?) where bbox.xmin < ? and bbox.xmax > ?"
        " and bbox.ymin < ? and bbox.ymax > ? and sources[1].dataset <> 'OpenStreetMap'",
        [OVERTURE, e, w, n, s],
    ).fetchall()
    return rows


def globfp(folder: Path, box: tuple[float, float, float, float]) -> list[tuple[np.ndarray, float]]:
    """(outline in lon/lat, height) of the shapefile records that touch the box."""
    w, s, e, n = box
    found = []
    for path in sorted(folder.rglob("*.shp")):
        data = np.memmap(path, np.uint8, "r")
        starts = np.fromfile(path.with_suffix(".shx"), ">i4", offset=100)[::2].astype(np.int64) * 2
        # Record header (8 bytes), shape type (4), then the record's own bounding box.
        bounds = np.ascontiguousarray(data[starts[:, None] + np.arange(12, 44)]).view("<f8")
        hits = np.flatnonzero(
            (bounds[:, 0] < e) & (bounds[:, 2] > w) & (bounds[:, 1] < n) & (bounds[:, 3] > s)
        )
        table = np.memmap(path.with_suffix(".dbf"), np.uint8, "r")
        first, width = (int(v) for v in np.frombuffer(table[8:12].tobytes(), "<u2"))
        at = 1
        for field in range(32, first - 1, 32):
            if table[field : field + 11].tobytes().rstrip(b"\0") == b"Height":
                break
            at += int(table[field + 16])
        else:
            raise LookupError(f"{path.name} has no Height column")
        size = int(table[field + 16])
        for k in hits:
            record = int(starts[k]) + 8
            parts, count = np.frombuffer(data[record + 36 : record + 44].tobytes(), "<i4")
            ends = np.frombuffer(data[record + 44 : record + 44 + 4 * parts].tobytes(), "<i4")
            body = record + 44 + 4 * int(parts)
            points = np.frombuffer(data[body : body + 16 * int(count)].tobytes(), "<f8")
            outer = points.reshape(-1, 2)[: ends[1] if parts > 1 else None]
            row = first + int(k) * width + at
            found.append((outer, float(table[row : row + size].tobytes())))
    return found


def shape_of(element: dict[str, Any], to_xy) -> Any:
    """A way or multipolygon relation as a shapely geometry in local metres."""
    from shapely import MultiLineString, Polygon, unary_union
    from shapely.ops import polygonize

    def points(member: dict[str, Any]) -> np.ndarray:
        return to_xy(np.array([(p["lon"], p["lat"]) for p in member["geometry"]]))

    if element["type"] == "way":
        line = points(element)
        return Polygon(line).buffer(0) if len(line) > 3 else Polygon()
    rings = {
        role: unary_union(list(polygonize(MultiLineString(lines)))) if lines else Polygon()
        for role in ("outer", "inner")
        for lines in [
            [points(m) for m in element["members"] if m.get("geometry") and m["role"] == role]
        ]
    }
    return rings["outer"].difference(rings["inner"])


def fetch_drive(snapshot: dict[str, Any], tiles: Path) -> list[dict[str, Any]]:
    from shapely import LineString, MultiPolygon, Polygon, STRtree, from_wkb, transform, unary_union

    from visionsr.driving.geo import LocalFrame

    frame = LocalFrame(*snapshot["origin"])
    driven = np.array(snapshot["route"])
    route = LineString(driven)
    corners = np.array([driven.min(0) - REACH_M - 100, driven.max(0) + REACH_M + 100])
    (w, s), (e, n) = frame.to_lonlat(corners)
    box = (float(w), float(s), float(e), float(n))

    elements = openstreetmap(box)
    whole, parts = [], []
    for element in elements:
        tags, shape = element["tags"], shape_of(element, frame.to_xy)
        if shape.area < 12:
            continue
        is_part = tags.get("building:part", "no") != "no" and element["type"] == "way"
        (parts if is_part else whole).append((f"{element['type'][0]}{element['id']}", tags, shape))
    tree = STRtree([shape for _, _, shape in whole])
    extras = 0
    for key, wkb in overture_extras(box):
        shape = transform(from_wkb(wkb), frame.to_xy).buffer(0)
        clash = sum(whole[i][2].intersection(shape).area for i in tree.query(shape))
        # Outlines traced from imagery may straddle the road under an elevated deck.
        if shape.area >= 20 and clash < 0.1 * shape.area and shape.distance(route) > 8:
            whole.append((f"o{key[:13]}", {}, shape))
            extras += 1
    print(f"{snapshot['id']}: {len(elements)} from OpenStreetMap, {extras} more outlines")

    marks = [
        Polygon(snapshot["buildings"][i]["ring"]).buffer(0)
        for m in snapshot["landmarks"]
        for i in m["buildings"]
    ]
    modelled = unary_union(marks) if marks else Polygon()

    heights = [
        (Polygon(frame.to_xy(outline)).buffer(0), height) for outline, height in globfp(tiles, box)
    ]
    estimates = STRtree([shape for shape, _ in heights])

    def estimate(shape: Any) -> float | None:
        """Height of the 3D-GloBFP outlines under this one, by area, if they cover enough."""
        weights = [
            (heights[i][0].intersection(shape).area, heights[i][1]) for i in estimates.query(shape)
        ]
        total = sum(a for a, _ in weights)
        return sum(a * h for a, h in weights) / total if total > 0.4 * shape.area else None

    # Metres per floor, from the buildings here that carry both tags.
    both = [
        (to_float(t.get("height")), to_float(t.get("building:levels")), shape)
        for _, t, shape in whole
    ]
    ratios = [h / n for h, n, _ in both if h and n and n >= 3 and 2.4 < h / n < 6]
    storey = float(np.median(ratios)) if len(ratios) > 20 else 3.4

    pairs = [
        (h or n * storey, guess)
        for h, n, shape in both
        if (h or n) and (guess := estimate(shape)) is not None
    ]
    if pairs:
        truth, guess = np.array(pairs, float).T
        print(
            f"  storey {storey:.2f} m from {len(ratios)}; 3D-GloBFP against {len(pairs)} tagged: "
            f"mean error {np.abs(guess - truth).mean():.1f} m (bias {(guess - truth).mean():+.1f}), "
            f"four floors for all: {np.abs(13.6 - truth).mean():.1f} m"
        )

    def height_of(tags: dict[str, str], shape: Any) -> tuple[float, str]:
        if height := to_float(tags.get("height")):
            return height, "height"
        if levels := to_float(tags.get("building:levels")):
            return levels * storey, "levels"
        if height := estimate(shape):
            return height, "satellite"
        return 4 * storey, "assumed"

    # Where parts are drawn, the outline they belong to is not (or only what they leave).
    part_tree = STRtree([shape for _, _, shape in parts]) if parts else None
    out: list[dict[str, Any]] = []
    volumes = []
    for key, tags, shape in whole:
        inside = [
            parts[i]
            for i in (part_tree.query(shape) if part_tree else [])
            if parts[i][2].intersection(shape).area > 0.7 * parts[i][2].area
        ]
        height, source = height_of(tags, shape)
        for part_key, part_tags, part_shape in inside:
            own = height_of(part_tags, part_shape)
            tagged = own[1] in ("height", "levels")
            volumes.append(
                (part_key, tags | part_tags, part_shape, *(own if tagged else (height, source)))
            )
        rest = shape.difference(unary_union([p[2] for p in inside])) if inside else shape
        if rest.area > 0.1 * shape.area:
            volumes.append((key, tags, rest, height, source))

    for key, tags, shape, height, source in volumes:
        if shape.intersection(modelled).area > 0.5 * shape.area:
            continue
        if tags.get("building:part") == "roof" or tags.get("building") == "roof":
            continue
        for piece in shape.geoms if isinstance(shape, MultiPolygon) else [shape]:
            piece = piece.simplify(0.15)
            distance = piece.distance(route)
            if piece.area < 12 or distance > REACH_M:
                continue
            low = to_float(tags.get("min_height")) or 0
            levels = to_float(tags.get("building:levels"))
            building = {
                "id": key,
                "use": tags.get("building", "yes"),
                "h": round(max(height, low + 2.5), 1),
                "source": source,
                "ring": np.round(piece.exterior.coords[:-1], 2).tolist(),
            }
            optional = {
                "low": low,
                "levels": round(levels) if levels else 0,
                "holes": [
                    np.round(r.coords[:-1], 2).tolist()
                    for r in piece.interiors
                    if Polygon(r).area > 6
                ],
                "roof": tags.get("roof:shape"),
                "colour": tags.get("building:colour"),
            }
            out.append(building | {k: v for k, v in optional.items() if v})
    print(f"  {len(out)} volumes, heights from {dict(Counter(b['source'] for b in out))}")
    return out


def fetch(tiles: Path) -> None:
    sys.path.insert(0, str(REPO_ROOT / "ai"))
    CITY.mkdir(exist_ok=True)
    for path in sorted(DRIVES.glob("*.json.gz")):
        snapshot = json.loads(gzip.decompress(path.read_bytes()))
        payload = json.dumps(fetch_drive(snapshot, tiles), separators=(",", ":")).encode()
        # mtime=0 keeps the archive byte-identical when the data has not changed.
        (CITY / path.name).write_bytes(gzip.compress(payload, 9, mtime=0))


if __name__ == "__main__":
    if sys.argv[1:2] == ["fetch"] and len(sys.argv) == 3:
        fetch(Path(sys.argv[2]))
    else:
        sys.exit(__doc__)
