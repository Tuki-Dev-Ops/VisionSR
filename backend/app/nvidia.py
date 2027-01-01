"""Routes that ask NVIDIA about one frame of a drive's own video.

Only our own footage is sent, chosen by drive and time: callers cannot upload anything.
Number plates are already blurred in that video. Faces are not checked.
"""

from __future__ import annotations

import asyncio
import math
from pathlib import Path
from typing import Any

import cv2
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from visionsr.core.config import REPO_ROOT, get_settings
from visionsr.core.errors import DriveNotFoundError
from visionsr.driving.drives import load_snapshot
from visionsr.driving.nvidia import (
    DETECT_MODEL,
    REASON_MODEL,
    NvidiaClient,
    NvidiaError,
)

router = APIRouter(prefix="/api/v1/driving/nvidia", tags=["driving"])

FOOTAGE_DIR = REPO_ROOT / "frontend" / "public" / "driving"

# One call at a time, to stay inside the trial limits. Frames are finite, so the cache is too.
_busy = asyncio.Lock()
_cache: dict[tuple[str, str, int], dict[str, Any]] = {}


class FrameRequest(BaseModel):
    drive: str = Field(max_length=64)
    time: float = Field(ge=0, le=86_400, allow_inf_nan=False)


@router.post("/detect")
async def detect(request: FrameRequest) -> dict[str, Any]:
    return await _ask("detect", request)


@router.post("/reason")
async def reason(request: FrameRequest) -> dict[str, Any]:
    return await _ask("reason", request)


def _client() -> NvidiaClient:
    return NvidiaClient(get_settings().nvidia_api_key)


def _frame(video: Path, index: int) -> bytes | None:
    """Frame `index` as JPEG, or None past the end.

    shortcut: decodes from the start, because WebM seeking is inexact; fine for clips of a few
    minutes, index the keyframes if the footage grows.
    """
    capture = cv2.VideoCapture(str(video))
    try:
        for _ in range(index + 1):
            if not capture.grab():
                return None
        ok, image = capture.retrieve()
        if not ok:
            return None
        ok, jpeg = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 85])
        return jpeg.tobytes() if ok else None
    finally:
        capture.release()


async def _ask(kind: str, request: FrameRequest) -> dict[str, Any]:
    try:
        snapshot = await asyncio.to_thread(load_snapshot, request.drive)
    except DriveNotFoundError:
        raise HTTPException(404, "Unknown drive") from None
    footage = snapshot.get("footage") or {}
    video = FOOTAGE_DIR / Path(footage.get("video") or "").name
    if not footage.get("video") or not video.is_file():
        raise HTTPException(404, f"Drive {request.drive!r} has no video to look at")
    hz = float(footage["hz"])
    index = math.floor(request.time * hz)
    key = (kind, request.drive, index)
    if key in _cache:
        return _cache[key]
    try:
        client = _client()
        if _busy.locked():
            raise HTTPException(429, "Another NVIDIA request is running. Try again shortly.")
        async with _busy:
            jpeg = await asyncio.to_thread(_frame, video, index)
            if jpeg is None:
                raise HTTPException(404, "The video has no frame at that time")
            answer: dict[str, Any] = {"drive": request.drive, "time": round(index / hz, 3)}
            if kind == "detect":
                answer["model"] = DETECT_MODEL
                answer["objects"] = [d.model_dump() for d in await client.detect(jpeg)]
            else:
                answer["model"] = REASON_MODEL
                answer["assessment"] = (await client.reason(jpeg)).model_dump()
    except NvidiaError as exc:
        raise HTTPException(exc.status_code, str(exc)) from None
    _cache[key] = answer
    return answer
