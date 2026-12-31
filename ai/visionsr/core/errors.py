"""Typed errors, so the API can map each to a status code in one place."""

from __future__ import annotations


class VisionSRError(Exception):
    """Base class for every engine error."""


class DriveNotFoundError(VisionSRError):
    def __init__(self, drive_id: str, available: list[str]) -> None:
        super().__init__(f"No drive {drive_id!r}. Available: {', '.join(available)}")


class SlamUnavailableError(VisionSRError):
    def __init__(self, drive_id: str) -> None:
        super().__init__(f"No mapped buildings stand along {drive_id!r}, so there is nothing to scan")
