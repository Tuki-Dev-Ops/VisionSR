"""Build local street geometry from VWorld WFS. Requires shapely 2, httpx and VisionSR."""

import gzip
import json
import sys
from pathlib import Path

import httpx
import numpy as np
from shapely import LineString, Polygon, STRtree, get_parts
from shapely.geometry import shape

from visionsr.core.config import get_settings
from visionsr.driving.drives import load_replay
from visionsr.driving.geo import LocalFrame

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend/public/driving/survey"


def build(name):
    drive = load_replay(name)
    frame = LocalFrame(*drive["origin"])
    xy = np.asarray(drive["path"])
    corridor = LineString(xy).buffer(130)
    box = [*frame.to_lonlat(xy.min(axis=0) - 135), *frame.to_lonlat(xy.max(axis=0) + 135)]
    data = dict(lines=[], walks=[], lights=[], marks=[], buildings=[], remove=[])
    with gzip.open(ROOT / f"frontend/public/driving/city/{name}.json.gz") as src:
        city = json.load(src)
    tree = STRtree([Polygon(b["ring"]).buffer(0) for b in city])
    landmarks = [
        Polygon(drive["buildings"][i]["ring"]).buffer(0)
        for m in drive["landmarks"]
        for i in m["buildings"]
    ]
    remove = set()

    def local(coords):
        return frame.to_xy(np.asarray(coords)[..., :2]).round(2).tolist()

    def features(layer):
        params = dict(
            key=get_settings().vworld_api_key,
            service="WFS",
            request="GetFeature",
            typename=layer,
            bbox=",".join(map(str, box)),
            srsname="EPSG:4326",
            output="application/json",
            maxfeatures=1000,
            domain="localhost",
        )
        with httpx.Client(timeout=35) as client:
            pending = [box]
            seen = set()
            while pending:
                bounds = pending.pop()
                params["bbox"] = ",".join(map(str, bounds))
                try:
                    rows = client.get("https://api.vworld.kr/req/wfs", params=params).json()[
                        "features"
                    ]
                except (httpx.HTTPError, ValueError, KeyError):
                    raise RuntimeError(f"WFS unavailable for {layer}") from None
                if len(rows) >= 1000:
                    axis = int(bounds[3] - bounds[1] > bounds[2] - bounds[0])
                    if bounds[axis + 2] - bounds[axis] < 0.00001:
                        raise RuntimeError("Too many overlapping features")
                    a, b = bounds.copy(), bounds.copy()
                    a[axis + 2] = b[axis] = (bounds[axis] + bounds[axis + 2]) / 2
                    pending.extend([a, b])
                    continue
                for row in rows:
                    if row["id"] in seen:
                        continue
                    seen.add(row["id"])
                    for part in get_parts(shape(row["geometry"])):
                        yield part, row["properties"]

    for g, p in features("lt_l_b2surfacelinemark"):
        line = LineString(local(g.coords)).simplify(0.05)
        if line.length and corridor.intersects(line):
            data["lines"].append(dict(points=list(line.coords), code=p["type"], kind=p["kind"]))
    for g, _ in features("lt_p_c1trafficlight"):
        point = local(g.coords)[0]
        if corridor.contains(shape(dict(type="Point", coordinates=point))):
            data["lights"].append(point)
    for layer, key in [
        ("lt_c_a4subsidiarysection", "walks"),
        ("lt_c_b3surfacemark", "marks"),
        ("lt_c_spbd", "buildings"),
    ]:
        for g, p in features(layer):
            if key == "walks" and p.get("name") != "보도":
                continue
            poly = Polygon(local(g.exterior.coords), [local(h.coords) for h in g.interiors]).buffer(
                0
            )
            if poly.geom_type != "Polygon" or poly.area < 0.1 or not corridor.intersects(poly):
                continue
            obj = dict(
                ring=list(poly.exterior.coords)[:-1],
                holes=[list(h.coords)[:-1] for h in poly.interiors],
            )
            if key == "buildings":
                if any(poly.intersects(m) for m in landmarks):
                    continue
                matches = [
                    int(i)
                    for i in tree.query(poly)
                    if poly.intersection(tree.geometries[i]).area
                    > 0.4 * min(poly.area, tree.geometries[i].area)
                ]
                if any(city[i].get("source") == "height" or city[i].get("low") for i in matches):
                    continue
                remove.update(matches)
                floors = int(p.get("gro_flo_co") or 0)
                obj.update(
                    h=3.2 * floors if floors else max([city[i]["h"] for i in matches] or [6]),
                    source="levels" if floors else "assumed",
                )
            if key == "marks":
                obj.update(kind=p["kind"])
            data[key].append(obj)
    data["remove"] = sorted(remove)
    OUT.mkdir(exist_ok=True)
    (OUT / f"{name}.json").write_text(json.dumps(data, separators=(",", ":")))
    print(name, {k: len(v) for k, v in data.items()}, flush=True)


for name in sys.argv[1:]:
    build(name)
