"""Routes for the driving view."""

from __future__ import annotations

import asyncio
import base64
from typing import Any

import numpy as np
from fastapi import APIRouter

from visionsr.driving.drives import drive_ids, load_replay, load_snapshot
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
    return await asyncio.to_thread(load_replay, drive_id)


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
