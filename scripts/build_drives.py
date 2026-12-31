"""Build the bundled driving snapshots in ``ai/configs/driving/``.

    python scripts/build_drives.py                 # rebuild all
    python scripts/build_drives.py --drive teheran-ro

Each snapshot joins two OpenStreetMap sources, both ODbL and both keyless:

* a public 10 Hz GPS trace recorded by a driver-assistance unit on a Seoul road, and
* the buildings, roads, lanes, crossings and signals around it (Overpass).

Phone-grade GPS wanders 10-15 m between towers, which is several lanes. So the trace
supplies *progress* along the road and the road centreline supplies *lateral* position;
the raw fix is kept alongside so the UI can show both.

One drive comes from a dashcam video instead: ``build_footage.py`` has already turned it
into relative speed and tracked road users, and the junctions it passes pin it to the map.

Snapshots are committed so the app and its tests need neither service at runtime.
"""

from __future__ import annotations

import argparse
import gzip
import json
import math
import sys
import xml.etree.ElementTree as ET
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "ai"))

from visionsr.driving.geo import LocalFrame, arc_length, project  # noqa: E402

OUT = REPO_ROOT / "ai" / "configs" / "driving"
HEADERS = {"User-Agent": "visionsr-build-drives/0.1"}

#: `window` is seconds into the trace. `links` are Seoul TOPIS link ids for live speed.
DRIVES: list[dict[str, Any]] = [
    {
        "id": "teheran-ro",
        "title": "Teheran-ro, Samseong to Seolleung",
        "trace": 11038655,
        "road": "테헤란로",
        "window": (0, 137),
        "links": ["1220028000", "1220026800"],
        "default_lanes": 4,
        "speed_limit_kmh": 50,
    },
    {
        "id": "sapyeong-daero",
        "title": "Sapyeong-daero, Banpo",
        "trace": 11119686,
        "road": "사평대로",
        "window": (34, 212),
        "links": [],
        "default_lanes": 4,
        "speed_limit_kmh": 50,
    },
    {
        "id": "wonju-bugwon-ro",
        "title": "Bugwon-ro, Wonju (video)",
        "footage": "wonju-bugwon-ro",
        # Seconds into the drive at which the car crosses each junction, read off the
        # street and direction signs in the picture, and where OpenStreetMap has it.
        "anchors": [
            (6.0, 127.96413, 37.42383),
            (42.5, 127.96294, 37.41956),
            (59.5, 127.96263, 37.41807),
            (99.5, 127.96242, 37.41655),
        ],
        "road": "북원로",
        "links": [],
        "default_lanes": 3,
        "speed_limit_kmh": 70,
    },
]

MARGIN_M = 300
MAX_ACCELERATION = 2.0  # m/s2, brisk driving in town
FASTEST = 21.0  # m/s, a little over the 70 km/h limit of the filmed road
#: Buildings nearer the route than this are modelled; the map's own fill in beyond it.
CITY_REACH_M = 260
#: OpenStreetMap building names, and the sculpted model that replaces their plain blocks.
LANDMARKS = {
    "트레이드타워": "trade-tower",
    "포스코센터빌딩": "posco-center",
    "포스코센터빌딩 본동": "posco-center",
    "서울고속버스터미널": "express-bus-terminal",
}
CLASS_LANES = {"motorway": 4, "trunk": 4, "primary": 4, "secondary": 3, "tertiary": 2}


def fetch_trace(trace_id: int) -> tuple[np.ndarray, np.ndarray, str]:
    """(t seconds, lon/lat, ISO start)."""
    url = f"https://www.openstreetmap.org/traces/{trace_id}/data"
    response = httpx.get(url, headers=HEADERS, timeout=60, follow_redirects=True)
    response.raise_for_status()
    root = ET.fromstring(response.content)
    ns = root.tag[: root.tag.index("}") + 1]
    points = [
        (
            datetime.fromisoformat((p.findtext(f"{ns}time") or "").replace("Z", "+00:00")),
            float(p.get("lon", "nan")),
            float(p.get("lat", "nan")),
        )
        for p in root.iter(f"{ns}trkpt")
    ]
    start = points[0][0]
    t = np.array([(p[0] - start).total_seconds() for p in points])
    return t, np.array([p[1:] for p in points]), start.isoformat()


def footage_of(drive: dict[str, Any]) -> dict[str, Any]:
    path = OUT / "footage" / f"{drive['footage']}.json"
    result: dict[str, Any] = json.loads(path.read_text())
    return result


def place_footage(drive: dict[str, Any]) -> tuple[np.ndarray, np.ndarray, str]:
    """The same as ``fetch_trace``, for a video: visual speed scaled between the anchors."""
    footage = footage_of(drive)
    speed = np.array(footage["relative_speed"], float)
    t = np.arange(len(speed)) / footage["hz"]
    when = np.array([a[0] for a in drive["anchors"]])
    where = np.array([a[1:] for a in drive["anchors"]])
    # Passing traffic makes the picture seem to rush by. A car cannot gain speed that fast,
    # so nothing may rise above what its neighbours in time allow, nor above FASTEST.
    metres = np.hypot(*(np.diff(where, axis=0) * [88_000, 111_000]).T)
    stretch = np.clip(np.searchsorted(when, t, side="right") - 1, 0, len(metres) - 1)
    inside = (t >= when[0]) & (t < when[-1])
    for _ in range(20):
        seen = np.bincount(stretch[inside], speed[inside]) / footage["hz"]
        scale = (metres / seen)[stretch]
        speed = np.minimum(speed, FASTEST / scale)
        rise = MAX_ACCELERATION / scale * np.abs(t[:, None] - t[None])
        speed = (speed[None] + rise).min(axis=1)
    travelled = np.concatenate([[0], np.cumsum(speed[:-1])]) / footage["hz"]
    mark = np.interp(when, t, travelled)
    # Straight on past the outer anchors, at the scale of the nearest stretch.
    for end, inner in ((0, 1), (-1, -2)):
        reach = travelled[end] - mark[end]
        slope = (where[end] - where[inner]) / (mark[end] - mark[inner])
        extra = where[end] + slope * reach
        if end == 0:
            mark, where = np.insert(mark, 0, travelled[0]), np.insert(where, 0, extra, axis=0)
        else:
            mark, where = np.append(mark, travelled[-1]), np.append(where, [extra], axis=0)
    lonlat = np.stack([np.interp(travelled, mark, where[:, k]) for k in (0, 1)], axis=1)
    return t, lonlat, footage["recorded_at"]


def fetch_osm(lonlat: np.ndarray) -> list[dict[str, Any]]:
    margin = np.array([MARGIN_M / 88_000, MARGIN_M / 111_000])
    (w, s), (e, n) = lonlat.min(0) - margin, lonlat.max(0) + margin
    box = f"{s},{w},{n},{e}"
    query = f"""[out:json][timeout:50];(
      way[building]({box});
      way[highway~"^(motorway|trunk|primary|secondary|tertiary)(_link)?$"]({box});
      node[highway~"^(traffic_signals|crossing|bus_stop)$"]({box});
      node[railway=subway_entrance]({box});
      way[amenity=parking][parking!~"underground|multi-storey|rooftop"]({box}););out body geom;"""
    response = httpx.post(
        "https://overpass-api.de/api/interpreter", data={"data": query}, headers=HEADERS, timeout=60
    )
    response.raise_for_status()
    elements: list[dict[str, Any]] = response.json()["elements"]
    return elements


def to_float(text: str | None) -> float | None:
    try:
        return float((text or "").split(";")[0].removesuffix("m").strip())
    except ValueError:
        return None


def is_oneway(way: dict[str, Any]) -> bool:
    return way["tags"].get("oneway") == "yes" or way["tags"]["highway"] == "motorway"


def geometry(way: dict[str, Any]) -> np.ndarray:
    return np.array([(g["lon"], g["lat"]) for g in way["geometry"]])


def stitch_route(ways: list[tuple[np.ndarray, bool]], track: np.ndarray) -> np.ndarray:
    """Join the ``(line, oneway)`` pieces the car drove along, in driving order."""
    end = arc_length(track)[-1]
    travel = track[-1] - track[0]
    pieces = []
    for xy, oneway in ways:
        # The opposite carriageway shares the road's name but runs the other way. A
        # two-way road has a single line, drawn in whichever direction its mapper chose.
        aligned = float((xy[-1] - xy[0]) @ travel) > 0
        if not aligned and not oneway:
            xy, aligned = xy[::-1], True
        s, distance = project(np.array([xy[0], xy[-1], xy[len(xy) // 2]]), track)
        if aligned and distance.min() < 25 and s[1] > 0 and s[0] < end:
            pieces.append((s[2], xy))
    if not pieces:
        raise SystemExit("no carriageway matches the trace; check the road name")
    pieces.sort(key=lambda p: p[0])

    route = pieces[0][1]
    for _, xy in pieces[1:]:
        gap = float(np.linalg.norm(route[-1] - xy[0]))
        if gap < 60:
            route = np.vstack([route, xy[1:] if gap < 1 else xy])
    return route


def smooth(values: np.ndarray, samples: int) -> np.ndarray:
    kernel = np.hanning(samples + 2)[1:-1]
    padded = np.pad(values, samples // 2, mode="edge")
    return np.convolve(padded, kernel / kernel.sum(), mode="valid")


def build(drive: dict[str, Any]) -> dict[str, Any]:
    footage = "footage" in drive
    t, lonlat, started = place_footage(drive) if footage else fetch_trace(drive["trace"])
    lo, hi = drive.get("window", (0, t[-1]))
    keep = (t >= lo) & (t <= hi)
    t, lonlat = t[keep] - t[keep][0], lonlat[keep]
    # Uniform 10 Hz; the source is nominally that, with occasional dropped fixes.
    grid = np.arange(0, t[-1], 0.1)
    lonlat = np.stack([np.interp(grid, t, lonlat[:, k]) for k in (0, 1)], axis=1)

    frame = LocalFrame(*np.round(lonlat[len(lonlat) // 2], 6).tolist())
    raw = frame.to_xy(lonlat)
    elements = fetch_osm(lonlat)
    ways = [e for e in elements if e["type"] == "way"]
    roads = [w for w in ways if "highway" in w["tags"]]

    driven = [w for w in roads if w["tags"].get("name") == drive["road"]]
    route = stitch_route([(frame.to_xy(geometry(w)), is_oneway(w)) for w in driven], raw)
    s, _ = project(raw, route)
    # GPS noise makes projected progress jitter backwards at a stop. A car does not.
    s = np.maximum.accumulate(smooth(s, 15))

    out_roads = []
    names: dict[int, set[str]] = {}
    position: dict[int, np.ndarray] = {}
    for w in roads:
        tags, line = w["tags"], frame.to_xy(geometry(w))
        oneway = is_oneway(w)
        tagged = to_float(tags.get("lanes"))
        if tagged:
            lanes = int(tagged)
        elif tags.get("name") == drive["road"]:
            lanes = drive["default_lanes"] * (1 if oneway else 2)
        else:
            lanes = CLASS_LANES.get(tags["highway"], 1) * (1 if oneway else 2)
        out_roads.append(
            {
                "name": tags.get("name", ""),
                "oneway": oneway,
                "lanes": lanes,
                "lanes_tagged": tagged is not None,
                "line": np.round(line, 2).tolist(),
            }
        )
        for node, xy in zip(w["nodes"], line, strict=True):
            names.setdefault(node, set()).add(tags.get("name", ""))
            position[node] = xy
    # A node shared by differently named roads is a junction: lane paint stops there.
    junctions = [np.round(position[n], 2).tolist() for n, seen in names.items() if len(seen) > 1]

    buildings: list[dict[str, Any]] = []
    marks: dict[str, list[int]] = {}
    for w in ways:
        if "building" not in w["tags"]:
            continue
        outline = frame.to_xy(geometry(w))
        distance = float(project(outline, route)[1].min())
        if distance > CITY_REACH_M:
            continue
        if model := LANDMARKS.get(w["tags"].get("name", "")):
            marks.setdefault(model, []).append(len(buildings))
        height = to_float(w["tags"].get("height"))
        levels = to_float(w["tags"].get("building:levels"))
        buildings.append(
            {
                "h": round(height or (levels or 4) * 3.4, 1),
                "d": round(distance),
                "ring": np.round(outline, 2).tolist(),
            }
        )

    landmarks = []
    for model, members in marks.items():
        corners = np.vstack([np.array(buildings[i]["ring"]) for i in members])
        x, y = (corners.min(0) + corners.max(0)) / 2
        # Square to the street it stands on, front (+y) towards it.
        at, _ = project(np.array([[x, y]]), route)
        ahead = np.array(
            [np.interp(at + d, arc_length(route), route[:, k])[0] for d in (-5, 5) for k in (0, 1)]
        )
        heading = math.atan2(ahead[3] - ahead[1], ahead[2] - ahead[0])
        side = (ahead[2] - ahead[0]) * (y - ahead[1]) - (ahead[3] - ahead[1]) * (x - ahead[0])
        landmarks.append(
            {
                "model": model,
                "x": round(float(x), 1),
                "y": round(float(y), 1),
                "heading": round(heading + (math.pi if side > 0 else 0), 3),
                "buildings": members,
            }
        )

    def positions(value: str, key: str = "highway") -> list[list[float]]:
        found = [
            (e["lon"], e["lat"])
            for e in elements
            if e["type"] == "node" and e["tags"].get(key) == value
        ]
        return np.round(frame.to_xy(np.array(found)), 2).tolist() if found else []

    return {
        "id": drive["id"],
        "title": drive["title"],
        "road": drive["road"],
        "recorded_at": started,
        "source": footage_of(drive)["source"]
        if footage
        else f"https://www.openstreetmap.org/traces/{drive['trace']}",
        "origin": [frame.lon0, frame.lat0],
        "links": drive["links"],
        "speed_limit_kmh": drive["speed_limit_kmh"],
        "progress": np.round(s, 2).tolist(),
        "raw": [] if footage else np.round(raw[::5], 2).tolist(),
        "route": np.round(route, 2).tolist(),
        "route_lanes": drive["default_lanes"],
        "roads": out_roads,
        "junctions": junctions,
        "buildings": buildings,
        "signals": positions("traffic_signals"),
        "crossings": positions("crossing"),
        "bus_stops": positions("bus_stop"),
        "subway": positions("subway_entrance", "railway"),
        "landmarks": landmarks,
        "parking": [
            np.round(frame.to_xy(geometry(w)), 1).tolist()
            for w in ways
            if w["tags"].get("amenity") == "parking"
        ],
        "footage": {k: footage_of(drive)[k] for k in ("video", "hz", "tracks", "fixed")}
        if footage
        else None,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--drive", choices=[d["id"] for d in DRIVES])
    args = parser.parse_args()

    OUT.mkdir(parents=True, exist_ok=True)
    for drive in DRIVES:
        if args.drive and drive["id"] != args.drive:
            continue
        snapshot = build(drive)
        path = OUT / f"{drive['id']}.json.gz"
        payload = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")).encode()
        # mtime=0 keeps the archive byte-identical when the data has not changed.
        path.write_bytes(gzip.compress(payload, 9, mtime=0))
        metres = snapshot["progress"][-1] - snapshot["progress"][0]
        print(
            f"{drive['id']}: {metres:.0f} m in {len(snapshot['progress']) / 10:.0f} s, "
            f"{len(snapshot['buildings'])} buildings, {len(snapshot['roads'])} roads, "
            f"{len(snapshot['signals'])} signals, {math.ceil(path.stat().st_size / 1024)} KB"
        )


if __name__ == "__main__":
    main()
