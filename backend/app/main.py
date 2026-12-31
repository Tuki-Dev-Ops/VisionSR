"""FastAPI application.

    uvicorn backend.app.main:app --reload

Serves drives, SLAM and live road data to the web frontend and the Electron shell.
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from visionsr import __version__
from visionsr.core.errors import VisionSRError

from .driving import router as driving_router
from .nvidia import router as nvidia_router

log = logging.getLogger(__name__)

app = FastAPI(
    title="VisionSR",
    description="Real Korean drives, replayed in 3D with the algorithms that explain them.",
    version=__version__,
)

app.add_middleware(
    CORSMiddleware,
    # The page is served from another local port, which moves. Other sites stay out: a page
    # someone merely visits could otherwise spend their NVIDIA quota.
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

app.include_router(driving_router)
app.include_router(nvidia_router)


@app.exception_handler(VisionSRError)
async def engine_error_handler(request: Request, exc: VisionSRError) -> JSONResponse:
    # Every engine error today means "this drive has no such thing".
    log.warning("%s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=status.HTTP_404_NOT_FOUND,
        content={"detail": str(exc), "code": type(exc).__name__},
    )


@app.get("/api/v1/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "version": __version__}
