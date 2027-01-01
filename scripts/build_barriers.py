"""Extract barriers from © OpenStreetMap contributors (ODbL).

PYTHONPATH=/tmp/tree-libs:ai .venv/bin/python scripts/build_barriers.py /tmp/trees-kr.pbf

Point barriers retain one coordinate. Ways retain their full geometry so
openings and separate barrier segments are never joined.
"""

import gzip
import json
import re
import sys
from pathlib import Path

import numpy as np
import osmium
import shapely

from visionsr.driving.geo import LocalFrame

DRIVES = Path(__file__).resolve().parents[1] / "ai/configs/driving"
# Typical height and width in metres when the mapper omitted dimensions.
DEFAULTS = {
    "wall": (2, 0.25),
    "retaining_wall": (2, 0.4),
    "city_wall": (4, 1),
    "fence": (1.5, 0.06),
    "hedge": (1.2, 0.6),
    "guard_rail": (0.8, 0.15),
    "handrail": (1, 0.05),
    "kerb": (0.15, 0.2),
    "bollard": (0.9, 0.15),
    "gate": (1.5, 3),
    "lift_gate": (1, 3),
    "swing_gate": (1, 3),
    "block": (0.6, 0.6),
    "chain": (0.8, 0.03),
    "noise_barrier": (4, 0.2),
}


def metres(value, default):
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(cm|m|ft)?", value.strip())
    if not match:
        return default
    return float(match[1]) * {"cm": 0.01, "ft": 0.3048}.get(match[2], 1)


def build(path):
    drives = {}
    for snapshot in sorted(DRIVES.glob("*.json.gz")):
        with gzip.open(snapshot) as source:
            data = json.load(source)
        frame = LocalFrame(*data["origin"])
        route = shapely.LineString(data["route"])
        shapely.prepare(route)
        bounds = frame.to_lonlat(np.array(route.bounds).reshape(2, 2) + np.array([[-350], [350]]))
        drives[data["id"]] = frame, route, shapely.box(*bounds.ravel()), []

    objects = osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY)
    for obj in objects.with_locations().with_filter(osmium.filter.KeyFilter("barrier")):
        kind = obj.tags["barrier"]
        if kind in ("no", "none"):
            continue
        if obj.is_node():
            coords = [(obj.location.lon, obj.location.lat)]
            geometry = shapely.Point(coords[0])
        else:
            if len(obj.nodes) < 2 or any(not n.location.valid() for n in obj.nodes):
                continue
            coords = [(n.lon, n.lat) for n in obj.nodes]
            geometry = shapely.LineString(coords)
        for frame, route, bounds, items in drives.values():
            if not bounds.intersects(geometry):
                continue
            xy = frame.to_xy(coords)
            local = shapely.Point(xy[0]) if obj.is_node() else shapely.LineString(xy)
            if not shapely.dwithin(route, local, 350):
                continue
            height, width = DEFAULTS.get(kind, (1, 0.15))
            if obj.is_way() and kind.endswith("gate"):
                width = 0.1  # The way already defines the span.
            items.append(
                {
                    "id": obj.id,
                    "kind": kind,
                    "line": xy.round(2).tolist(),
                    "height": metres(obj.tags.get("height", ""), height),
                    "width": metres(obj.tags.get("width", ""), width),
                }
            )

    output = DRIVES / "barriers"
    output.mkdir(exist_ok=True)
    for drive, (_, _, _, items) in drives.items():
        (output / f"{drive}.json").write_text(json.dumps(items, separators=(",", ":")) + "\n")
        print(drive, len(items))


if __name__ == "__main__":
    build(sys.argv[1])
