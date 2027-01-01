"""Simulated motion on © OpenStreetMap contributors geometry (ODbL).

PYTHONPATH=/tmp/tree-libs:ai .venv/bin/python scripts/build_simulated_drives.py /tmp/trees-kr.pbf
"""

import gzip
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np
import osmium
import shapely
from build_barriers import DEFAULTS, metres

from visionsr.driving.geo import LocalFrame

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "ai/configs/driving"
ROUTES = {
    "busan": (
        (129.063, 35.162),
        [1353135349, 1353135345, 1355097579, 1355097578],
        10,
    ),
    "daegu": ((128.6, 35.866), [385706007, 825348165, 825348163, 385706006], 13),
}


def extract(path):
    data = {key: [] for key in ROUTES}
    objects = osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY).with_locations()
    for obj in objects.with_filter(
        osmium.filter.KeyFilter("highway", "building", "amenity", "barrier")
    ):
        if obj.is_node():
            loc = obj.location
        elif len(obj.nodes) >= 2:
            loc = obj.nodes[0].location
        else:
            continue
        if not loc.valid():
            continue
        for key, (origin, *_) in ROUTES.items():
            dx, dy = (0.025, 0.028) if key == "busan" else (0.03, 0.023)
            if abs(loc.lon - origin[0]) < dx and abs(loc.lat - origin[1]) < dy:
                if obj.is_node():
                    points = [(loc.lon, loc.lat)]
                elif all(n.location.valid() for n in obj.nodes):
                    points = [(n.lon, n.lat) for n in obj.nodes]
                else:
                    continue
                data[key].append((obj.id, dict(obj.tags), points))
    return data


def encode(value):
    return gzip.compress(
        json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0
    )


def motion(length, cruise, signals):
    # Trapezoidal speed profiles, with a simulated red at a mapped signal.
    stops = [s for s in signals if 150 < s < length - 150]
    # Stop before the first head, including when a junction has several.
    targets = [min(stops) - 15] if stops else []
    samples = [0.0]
    for end in [*targets, length]:
        start = samples[-1]
        ramp = 7
        duration = np.ceil(((end - start) / cruise + ramp) * 10) / 10
        t = np.arange(1, round(duration * 10) + 1) / 10
        v = (end - start) / (duration - ramp)
        distance = np.where(t < ramp, v * t * t / (2 * ramp), v * (t - ramp / 2))
        samples.extend(
            np.where(
                t > duration - ramp, end - v * (duration - t) ** 2 / (2 * ramp), start + distance
            )
        )
        if end < length:
            samples.extend([end] * 85)
    return np.round(samples, 2).tolist()


def build(key, items):
    origin, ids, cruise = ROUTES[key]
    frame = LocalFrame(*origin)
    ways = {i: (tags, p) for i, tags, p in items if len(p) > 1}
    name = ways[ids[0]][0]["name"]
    points = []
    for i in ids:
        tags, p = ways[i]
        assert tags["name"] == name and tags["oneway"] == "yes"
        assert not points or points[-1] == p[0]
        points.extend(p[1:] if points else p)
    route = frame.to_xy(points).round(2)
    path = shapely.LineString(route)
    shapely.prepare(path)
    snapshot = dict(
        id=key,
        title=f"{key.title()} · {name} (simulated)",
        road=name,
        simulated=True,
        recorded_at="",
        source="https://www.openstreetmap.org/copyright",
        attribution="© OpenStreetMap contributors (ODbL)",
        origin=origin,
        links=[],
        raw=[],
        footage=None,
        route=route.tolist(),
        landmarks=[],
        subway=[],
        signals=[],
        crossings=[],
        bus_stops=[],
        parking=[],
        roads=[],
        buildings=[],
    )
    city, barriers, signals = [], [], []
    degree = Counter()
    lanes = Counter()
    for i, t, p in items:
        xy = frame.to_xy(p).round(2).tolist()
        hw = t.get("highway")
        if len(p) == 1:
            field = {
                "traffic_signals": "signals",
                "crossing": "crossings",
                "bus_stop": "bus_stops",
            }.get(hw)
            if field:
                point = shapely.Point(xy[0])
                if path.distance(point) < 180:
                    snapshot[field].append(xy[0])
                    if field == "signals" and path.distance(point) < 15:
                        signals.append(path.project(point))
            continue
        line = shapely.LineString(xy)
        d = path.distance(line)
        if d > 350 or not line.length:
            continue
        if t.get("barrier") not in (None, "no", "none"):
            kind = t["barrier"]
            h, w = DEFAULTS.get(kind, (1, 0.15))
            barriers.append(
                dict(
                    id=i,
                    kind=kind,
                    line=xy,
                    height=metres(t.get("height", ""), h),
                    width=metres(t.get("width", ""), 0.1 if kind.endswith("gate") else w),
                )
            )
        if xy[0] == xy[-1] and len(xy) >= 4 and line.is_simple:
            if t.get("building") not in (None, "no"):
                height = metres(t.get("height", ""), 0)
                levels = metres(t.get("building:levels", ""), 0)
                h = round(height or (levels or 4) * 3.4, 1)
                source = "height" if height else "levels" if levels else "assumed"
                city.append(dict(id=f"w{i}", use=t["building"], h=h, source=source, ring=xy[:-1]))
                if d < 100:
                    snapshot["buildings"].append(dict(h=h, d=round(d), ring=xy))
            if t.get("amenity") == "parking":
                snapshot["parking"].append(xy)
        if (
            d < 200
            and hw
            and hw.split("_")[0]
            in {
                "motorway",
                "trunk",
                "primary",
                "secondary",
                "tertiary",
                "residential",
                "unclassified",
                "living",
                "service",
            }
        ):
            if t.get("oneway") == "-1":
                xy.reverse()
            one = t.get("oneway") in ("yes", "1", "true", "-1")
            tagged = t.get("lanes", "").isdigit()
            count = int(t["lanes"]) if tagged else (1 if one or hw == "service" else 2)
            snapshot["roads"].append(
                dict(name=t.get("name", ""), line=xy, lanes=count, lanes_tagged=tagged, oneway=one)
            )
            if i in ids and tagged:
                lanes[count] += line.length
            degree.update(map(tuple, xy))
            degree.update(map(tuple, xy[1:-1]))
    snapshot.update(
        route_lanes=lanes.most_common(1)[0][0],
        junctions=[p for p, n in degree.items() if n >= 3],
        speed_limit_kmh=50 if key == "busan" else 70,
        speed_limit_source="assumed" if key == "busan" else "OSM",
        progress=motion(path.length, cruise, signals),
    )
    print(
        key, name, round(path.length), len(city), len(snapshot["buildings"]), len(barriers), lanes
    )
    filename = key + ".json.gz"
    (OUT / filename).write_bytes(encode(snapshot))
    payload = encode(city)
    for folder in [OUT, ROOT / "frontend/public/driving"]:
        (folder / "city" / filename).write_bytes(payload)
    if barriers:
        (OUT / "barriers").mkdir(exist_ok=True)
        (OUT / "barriers" / (key + ".json")).write_text(
            json.dumps(barriers, separators=(",", ":")) + "\n"
        )


if __name__ == "__main__":
    for key, items in extract(sys.argv[1]).items():
        build(key, items)
