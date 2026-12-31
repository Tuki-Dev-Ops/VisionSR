"""Coordinate frames for the driving view.

Everything metric happens in a local east/north plane centred on the drive. Over the
one to three kilometres a drive covers, the flat approximation is off by centimetres,
which is far below the GPS noise it is applied to.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

_A = 6378137.0
_F = 1 / 298.257222101
_E2 = _F * (2 - _F)


@dataclass(frozen=True, slots=True)
class LocalFrame:
    """East/north metres around an origin."""

    lon0: float
    lat0: float

    @property
    def _scale(self) -> tuple[float, float]:
        lat = math.radians(self.lat0)
        w = math.sqrt(1 - _E2 * math.sin(lat) ** 2)
        east = math.radians(1) * _A * math.cos(lat) / w
        north = math.radians(1) * _A * (1 - _E2) / w**3
        return east, north

    def to_xy(self, lonlat: np.ndarray) -> np.ndarray:
        return (np.asarray(lonlat, float) - (self.lon0, self.lat0)) * self._scale

    def to_lonlat(self, xy: np.ndarray) -> np.ndarray:
        return np.asarray(xy, float) / self._scale + (self.lon0, self.lat0)


def arc_length(line: np.ndarray) -> np.ndarray:
    """Distance travelled along a polyline at each of its vertices."""
    return np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])


def project(points: np.ndarray, line: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Arc length and distance of each point's nearest position on a polyline."""
    start, step = line[:-1], np.diff(line, axis=0)
    length2 = np.maximum((step**2).sum(1), 1e-9)
    u = np.clip(((points[:, None] - start) * step).sum(2) / length2, 0, 1)
    distance = np.linalg.norm(points[:, None] - (start + u[..., None] * step), axis=2)
    k = distance.argmin(1)
    rows = np.arange(len(points))
    return arc_length(line)[k] + u[rows, k] * np.sqrt(length2[k]), distance[rows, k]


def tm_to_lonlat(x: float, y: float) -> tuple[float, float]:
    """Korean central-belt TM (EPSG:5181), as the Seoul traffic API reports it."""
    ep2 = _E2 / (1 - _E2)
    rectifying = _A * (1 - _E2 / 4 - 3 * _E2**2 / 64)
    lat0 = math.radians(38.0)
    meridian0 = (
        rectifying * lat0
        - _A * (3 * _E2 / 8 + 3 * _E2**2 / 32) * math.sin(2 * lat0)
        + _A * (15 * _E2**2 / 256) * math.sin(4 * lat0)
    )

    mu = (meridian0 + y - 500_000) / rectifying
    e1 = (1 - math.sqrt(1 - _E2)) / (1 + math.sqrt(1 - _E2))
    foot = (
        mu
        + (3 * e1 / 2 - 27 * e1**3 / 32) * math.sin(2 * mu)
        + (21 * e1**2 / 16) * math.sin(4 * mu)
        + (151 * e1**3 / 96) * math.sin(6 * mu)
    )
    w2 = 1 - _E2 * math.sin(foot) ** 2
    n = _A / math.sqrt(w2)
    r = _A * (1 - _E2) / w2**1.5
    t = math.tan(foot) ** 2
    c = ep2 * math.cos(foot) ** 2
    d = (x - 200_000) / n

    lat = foot - (n * math.tan(foot) / r) * (d**2 / 2 - (5 + 3 * t + 10 * c) * d**4 / 24)
    lon = (d - (1 + 2 * t + c) * d**3 / 6) / math.cos(foot)
    return 127.0 + math.degrees(lon), math.degrees(lat)
