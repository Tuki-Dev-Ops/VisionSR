"""Build north-up Sentinel-2 ground textures. Run with PYTHONPATH=ai and
numpy, rasterio, requests and Pillow installed. Optional arguments are drive IDs.
"""

import gzip
import json
import sys
from functools import cache
from pathlib import Path

import numpy as np
import rasterio
import requests
from PIL import Image
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject

from visionsr.driving.geo import LocalFrame

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend/public/driving/satellite"
ITEMS = "https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items"
NORTH = "S2A_52SCG_20200407_1_L2A"
SCENES = {
    "wonju-bugwon-ro": "S2B_52SDG_20200402_1_L2A",
    "sapyeong-daero": NORTH,
    "teheran-ro": NORTH,
    "daegu": "S2B_52SDE_20200429_3_L2A",
    "busan": "S2B_52SED_20200429_1_L2A",
}


@cache
def scene(item):
    response = requests.get(f"{ITEMS}/{item}", timeout=30)
    response.raise_for_status()
    return response.json()


def build(drive):
    with gzip.open(ROOT / "ai/configs/driving" / f"{drive}.json.gz") as stream:
        snapshot = json.load(stream)
    frame = LocalFrame(*snapshot["origin"])
    route = np.array(snapshot["route"])
    corners = np.array([route.min(axis=0) - 350, route.max(axis=0) + 350])
    width, height = np.ceil((corners[1] - corners[0]) / 10).astype(int)
    # LocalFrame is affine in lon/lat. Warp the UTM raster to that grid
    # so its edges follow true east and north even away from the central meridian.
    grid = from_bounds(*frame.to_lonlat(corners).ravel(), width, height)
    item = scene(SCENES[drive])

    def read(asset, bands, method):
        data = np.zeros((bands, height, width), dtype="uint8")
        with rasterio.open(item["assets"][asset]["href"]) as src:
            reproject(
                rasterio.band(src, list(range(1, bands + 1))),
                data,
                dst_transform=grid,
                dst_crs="EPSG:4326",
                dst_nodata=0,
                resampling=method,
            )
        return data

    rgb = read("visual", 3, Resampling.bilinear)
    classes = read("scl", 1, Resampling.nearest)
    # Reject missing data, defective pixels, cloud shadows, clouds and cirrus.
    bad = np.isin(classes, [0, 1, 3, 8, 9, 10])
    print(f"{drive} {width}x{height}, {bad.sum()} rejected pixels", flush=True)
    if bad.any() or not rgb.any(axis=0).all():
        raise ValueError(f"Unusable coverage for {drive}")

    metadata = {
        "bounds": corners.ravel().round(3).tolist(),
        "source": item["assets"]["visual"]["href"],
        "date": item["properties"]["datetime"][:10],
        "credit": "Contains modified Copernicus Sentinel data (2020), via AWS Earth Search",
    }
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgb.transpose(1, 2, 0)).save(OUT / f"{drive}.webp", lossless=True)
    (OUT / f"{drive}.json").write_text(json.dumps(metadata, indent=2) + "\n")


if __name__ == "__main__":
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_USE_HEAD="NO"):
        for name in sys.argv[1:] or SCENES:
            build(name)
