"""Settings, from ``VISIONSR_*`` environment variables or a ``.env`` file."""

from __future__ import annotations

import sys
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


def _root() -> Path:
    """The repository, or where PyInstaller unpacks the same files."""
    if getattr(sys, "frozen", False):
        return Path(sys._MEIPASS)  # type: ignore[attr-defined]
    return Path(__file__).resolve().parents[3]


REPO_ROOT = _root()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="VISIONSR_", env_file=".env", extra="ignore")

    config_dir: Path = REPO_ROOT / "ai" / "configs"

    # Seoul Open Data (data.seoul.go.kr). "sample" is the city's own public test key: it
    # serves live link speeds, but caps every list at five rows. A free key lifts that.
    seoul_api_key: str = "sample"
    # Optional keys; empty means "not connected". See .env.example for where to get them.
    data_go_kr_key: str = ""  # KMA weather, traffic signals, Seoul buses
    its_api_key: str = ""  # ITS national traffic, events and CCTV
    nvidia_api_key: str = ""  # NVIDIA NIM
    vworld_api_key: str = ""


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
