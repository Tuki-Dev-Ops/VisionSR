"""Export mapped street furniture from the same Korean OSM extract as build_barriers.py."""
import gzip
import json
import sys

import osmium
import shapely
from build_barriers import DRIVES

from visionsr.driving.geo import LocalFrame


def build(path):
    drives = {}
    for file in DRIVES.glob("*.json.gz"):
        with gzip.open(file) as source:
            data = json.load(source)
        route = shapely.LineString(data["route"])
        shapely.prepare(route)
        drives[data["id"]] = LocalFrame(*data["origin"]), route, []

    nodes = osmium.FileProcessor(path, osmium.osm.NODE).with_filter(
        osmium.filter.TagFilter(("highway", "street_lamp"), ("highway", "speed_camera"))
    )
    for node in nodes:
        if not node.location.valid():
            continue
        lon, lat = node.location.lon, node.location.lat
        for frame, route, items in drives.values():
            if abs(lon - frame.lon0) > 0.06 or abs(lat - frame.lat0) > 0.06:
                continue
            point = frame.to_xy([lon, lat])
            if shapely.dwithin(route, shapely.Point(point), 350):
                model = "street-lamp" if node.tags["highway"] == "street_lamp" else "traffic-camera"
                items.append([model, *point.round(2).tolist()])
    output = DRIVES / "furniture"
    output.mkdir(exist_ok=True)
    for name, (_, _, items) in drives.items():
        (output / f"{name}.json").write_text(json.dumps(items, separators=(",", ":")) + "\n")
        print(name, len(items))


if __name__ == "__main__":
    build(sys.argv[1])
