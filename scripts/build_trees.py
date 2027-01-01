"""Build offline tree positions within the city builder's 350 m route corridor.

Run with numpy, shapely, python-calamine and osmium installed in the project env:
    python scripts/build_trees.py seoul.xlsx south-korea-latest.osm.pbf

Seoul Metropolitan Government, 2026 street tree inventory (OA-23040):
https://data.seoul.go.kr/dataList/OA-23040/S/1/datasetView.do
Wonju: © OpenStreetMap contributors (ODbL), individual natural=tree nodes:
https://download.geofabrik.de/asia/south-korea-latest.osm.pbf
"""

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import osmium
import shapely
from python_calamine import CalamineWorkbook

from visionsr.driving.geo import LocalFrame

DRIVES = Path(__file__).resolve().parents[1] / "ai/configs/driving"


def seoul(path: str) -> list[tuple[float, float]]:
    book = CalamineWorkbook.from_path(path)
    coords = []
    for name in book.sheet_names:
        rows = book.get_sheet_by_name(name, load_merged_cells=False).iter_rows()
        next(rows)
        next(rows)
        header = next(rows)
        lon, lat = header.index("좌표(경도)"), header.index("좌표(위도)")
        for row in rows:
            try:
                coords.append((float(row[lon]), float(row[lat])))
            except (ValueError, TypeError):
                continue
    return coords


def osm_trees(path: str) -> list[tuple[float, float]]:
    nodes = osmium.FileProcessor(path, osmium.osm.NODE).with_filter(
        osmium.filter.TagFilter(("natural", "tree"))
    )
    return [(node.location.lon, node.location.lat) for node in nodes]


def build(drive: str, coords: list[tuple[float, float]]) -> None:
    with gzip.open(DRIVES / f"{drive}.json.gz") as source:
        snapshot = json.load(source)
    route = shapely.LineString(snapshot["route"])
    xy = LocalFrame(*snapshot["origin"]).to_xy(np.asarray(coords).reshape(-1, 2))
    shapely.prepare(route)
    nearby = xy[shapely.dwithin(route, shapely.points(xy), 350)]
    positions = np.unique(nearby.round(2), axis=0).tolist()
    output = DRIVES / "trees" / f"{drive}.json"
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(positions, separators=(",", ":")) + "\n")
    print(drive, len(positions))


if __name__ == "__main__":
    inventory = seoul(sys.argv[1])
    for drive_id in ("sapyeong-daero", "teheran-ro"):
        build(drive_id, inventory)
    build("wonju-bugwon-ro", osm_trees(sys.argv[2]))
