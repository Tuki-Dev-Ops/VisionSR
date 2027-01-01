"""Routes for the driving view."""

from __future__ import annotations

import asyncio
import base64
import math
from functools import lru_cache
from typing import Any
from urllib.parse import quote

import httpx
import numpy as np
from fastapi import APIRouter, HTTPException, Response

from visionsr.core.config import get_settings
from visionsr.driving.drives import drive_ids, load_replay, load_snapshot
from visionsr.driving.geo import LocalFrame
from visionsr.driving.slam import slam_for_drive

from .feeds import live_feeds, services

router = APIRouter(prefix="/api/v1/driving", tags=["driving"])


@router.get("/services")
async def list_services() -> list[dict[str, str | None]]:
    """The live data services and whether each has its key. Key values are never returned."""
    return services()


@router.get("/drives")
async def list_drives() -> list[dict[str, str]]:
    return [{"id": i, "title": load_snapshot(i)["title"]} for i in drive_ids()]


@router.get("/drives/{drive_id}")
async def get_drive(drive_id: str) -> dict[str, Any]:
    drive = await asyncio.to_thread(load_replay, drive_id)
    return {**drive, "imagery": list(tiles(drive_id).values()) if get_settings().vworld_api_key else []}


@lru_cache(maxsize=4)
def tiles(drive_id: str) -> dict[tuple[int, int], dict[str, Any]]:
    """Fixed zoom 16 XYZ tiles intersecting the replay corridor, in local metres."""
    drive = load_replay(drive_id)
    frame = LocalFrame(*drive["origin"])
    path = np.array(drive["path"])
    n = 2**16
    west, south = frame.to_lonlat(path.min(axis=0) - 350)
    east, north = frame.to_lonlat(path.max(axis=0) + 350)

    def row(lat: float) -> int:
        return int(n * (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2)

    def corner(x: int, y: int) -> list[float]:
        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
        return frame.to_xy(np.array([360 * x / n - 180, lat])).tolist()

    result = {}
    for x in range(int((west + 180) * n / 360), int((east + 180) * n / 360) + 1):
        for y in range(row(north), row(south) + 1):
            low, high = corner(x, y + 1), corner(x + 1, y)
            if np.min(np.linalg.norm(path - np.clip(path, low, high), axis=1)) <= 351:
                result[x, y] = {"x": x, "y": y, "bounds": low + high}
    return result


@router.get("/drives/{drive_id}/imagery/{x}/{y}")
async def imagery(drive_id: str, x: int, y: int) -> Response:
    key = get_settings().vworld_api_key
    if not key or (x, y) not in tiles(drive_id):
        raise HTTPException(404, "Tile unavailable")
    url = f"https://api.vworld.kr/req/wmts/1.0.0/{quote(key, safe='')}/Satellite/16/{y}/{x}.jpeg"
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            tile = await client.get(url)
    except httpx.HTTPError:
        raise HTTPException(502, "Imagery unavailable") from None
    if tile.status_code != 200 or not tile.content.startswith(b"\xff\xd8"):
        raise HTTPException(502, "Check VWorld WMTS access")
    return Response(tile.content, media_type="image/jpeg")


@router.get("/drives/{drive_id}/slam")
async def get_slam(drive_id: str) -> dict[str, Any]:
    """The 3D map and trajectories. The first call computes them, which takes seconds."""
    result = await asyncio.to_thread(slam_for_drive, drive_id)
    frames = np.arange(len(result.times))
    return {
        "times": np.round(result.times, 2).tolist(),
        "estimate": np.round(result.estimate, 3).tolist(),
        "odometry": np.round(result.odometry, 3).tolist(),
        "error_m": np.round(
            np.linalg.norm(result.estimate[:, :2] - result.truth[:, :2], axis=1), 2
        ).tolist(),
        "rmse_m": round(result.rmse(result.estimate), 2),
        "odometry_rmse_m": round(result.rmse(result.odometry), 2),
        # Little-endian float32 x, y, z. As JSON numbers this would be several times larger.
        "points": base64.b64encode(result.points[:, :3].astype("<f4").tobytes()).decode(),
        # Points are in capture order, so "what the car has seen by now" is a prefix.
        "point_counts": np.searchsorted(result.points[:, 3], frames, side="right").tolist(),
    }


@router.get("/drives/{drive_id}/feeds")
async def get_feeds(drive_id: str) -> dict[str, Any]:
    return await live_feeds(load_snapshot(drive_id))
