"""Load a drive snapshot and derive what the view needs from it.

Snapshots are built by ``scripts/build_drives.py``; nothing here touches the network.
"""

from __future__ import annotations

import gzip
import json
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np

from visionsr.core.config import get_settings
from visionsr.core.errors import DriveNotFoundError

from .geo import arc_length, project

HZ = 10
LANE_WIDTH_M = 3.3
PATH_STEP_M = 1.0

#: Signals this close to the route control it; those within CLUSTER_M are one junction.
SIGNAL_REACH_M = 22.0
CLUSTER_M = 60.0
#: A stop further than this behind a signal is not evidence about that signal.
QUEUE_M = 250.0
STOPPED_MPS = 0.6
#: Where a road divides, its centre line jumps sideways by about this much.
JOIN_M = 12.0
MIN_STOP_S = 3.0
#: Sightings of one roadside post fall within this distance of each other.
POST_CELL_M = 2.5


def drive_ids() -> list[str]:
    return sorted(p.name.removesuffix(".json.gz") for p in _directory().glob("*.json.gz"))


def _directory() -> Path:
    return get_settings().config_dir / "driving"


@lru_cache(maxsize=4)
def load_snapshot(drive_id: str) -> dict[str, Any]:
    # Membership first: the id arrives from a URL and must never become a path.
    if drive_id not in drive_ids():
        raise DriveNotFoundError(drive_id, drive_ids())
    with gzip.open(_directory() / f"{drive_id}.json.gz") as file:
        snapshot: dict[str, Any] = json.load(file)
    return snapshot


@lru_cache(maxsize=4)
def load_replay(drive_id: str) -> dict[str, Any]:
    """The snapshot plus the ego lane path, speeds and inferred signal phases."""
    snapshot = load_snapshot(drive_id)
    lanes = int(snapshot["route_lanes"])
    # Second lane from the right: GPS cannot resolve the lane, so this is a convention.
    lane_index = max(lanes - 2, 0)
    path = ego_path(snapshot, lane_index)

    # Lane offset and corner smoothing change the length slightly; carry progress over.
    route_length = arc_length(np.array(snapshot["route"]))[-1]
    progress = np.array(snapshot["progress"]) * (arc_length(path)[-1] / route_length)
    speed = np.gradient(progress) * HZ
    tree_file = _directory() / "trees" / f"{drive_id}.json"
    trees = json.loads(tree_file.read_text()) if tree_file.exists() else []
    barrier_file = _directory() / "barriers" / f"{drive_id}.json"
    furniture_file = _directory() / "furniture" / f"{drive_id}.json"

    return {
        **{k: v for k, v in snapshot.items() if k not in ("route", "links", "footage")},
        "hz": HZ,
        "trees": trees,
        "furniture": json.loads(furniture_file.read_text()) if furniture_file.exists() else [],
        "barriers": json.loads(barrier_file.read_text()) if barrier_file.exists() else [],
        "path": np.round(path, 2).tolist(),
        "progress": np.round(progress, 2).tolist(),
        "speed": np.round(np.maximum(speed, 0), 2).tolist(),
        "lanes": lanes,
        "lane_index": lane_index,
        "lane_width": LANE_WIDTH_M,
        "route_signals": infer_signals(np.array(snapshot["signals"]), path, progress, speed),
        "oncoming": oncoming_paths(snapshot),
        "footage": footage_on_path(snapshot["footage"], path, progress),
    }


def footage_on_path(
    footage: dict[str, Any] | None, path: np.ndarray, progress: np.ndarray
) -> dict[str, Any] | None:
    """What a video saw. Moving things stay relative to the car; posts go onto the map."""
    if footage is None:
        return None
    cells: dict[tuple[int, int], list[tuple[float, float]]] = {}
    for seen in footage["fixed"]:
        s = float(np.interp(seen["t"] * HZ, np.arange(len(progress)), progress)) + seen["ahead"]
        cell = (round(s / POST_CELL_M), round(seen["right"] / POST_CELL_M))
        cells.setdefault(cell, []).append((s, seen["right"]))
    along = arc_length(path)
    posts = []
    for found in cells.values():
        # One frame of orange is a brake light or a sign; a post is there again next frame.
        if len(found) < 2:
            continue
        s, right = np.mean(found, axis=0)
        here = np.array([np.interp(s, along, path[:, k]) for k in (0, 1)])
        ahead = np.array([np.interp(s + 1, along, path[:, k]) for k in (0, 1)]) - here
        side = np.array([ahead[1], -ahead[0]]) / max(float(np.linalg.norm(ahead)), 1e-6)
        posts.append(np.round(here + side * right, 2).tolist())
    return {**{k: footage[k] for k in ("video", "hz", "tracks")}, "posts": posts}


def ego_path(snapshot: dict[str, Any], lane_index: int) -> np.ndarray:
    """Centre of the ego lane, resampled to an even step with corners rounded."""
    route = np.array(snapshot["route"])
    s = arc_length(route)
    grid = np.arange(0, s[-1], PATH_STEP_M)
    even = np.stack([np.interp(grid, s, route[:, k]) for k in (0, 1)], axis=1)

    window = 21
    padded = np.pad(even, ((window // 2, window // 2), (0, 0)), mode="edge")
    kernel = np.ones(window) / window
    even = np.stack([np.convolve(padded[:, k], kernel, mode="valid") for k in (0, 1)], axis=1)

    driven = [road for road in snapshot["roads"] if road["name"] == snapshot["road"]]
    nearest = np.argmin([project(even, np.array(road["line"]))[1] for road in driven], axis=0)
    oneway = np.array([road["oneway"] for road in driven])[nearest]
    # A one-way line runs down the middle of its lanes; a two-way line runs between them.
    middle = np.where(oneway, (snapshot["route_lanes"] - 1) / 2, -0.5)
    middle = np.convolve(np.pad(middle, window // 2, mode="edge"), kernel, mode="valid")
    return offset_right(even, (lane_index - middle) * LANE_WIDTH_M)


def offset_right(line: np.ndarray, distance: float | np.ndarray) -> np.ndarray:
    tangent = np.gradient(line, axis=0)
    tangent /= np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-9)
    right = np.stack([tangent[:, 1], -tangent[:, 0]], axis=1)
    return line + np.reshape(distance, (-1, 1)) * right


def infer_signals(
    signals: np.ndarray, path: np.ndarray, progress: np.ndarray, speed: np.ndarray
) -> list[dict[str, Any]]:
    """Signals on the route, with the red intervals the car's own stops imply.

    No open source records the phase a light had on a past date. But a car that stood
    still behind a signal and then left tells us when it was red, so that is what is
    reported, and the API calls it inferred.
    """
    if len(signals) == 0:
        return []
    s, distance = project(signals, path)
    on_route = np.sort(s[(distance < SIGNAL_REACH_M) & (s > progress[0])])
    clusters: list[list[float]] = []
    for value in on_route.tolist():
        if clusters and value - clusters[-1][0] < CLUSTER_M:
            clusters[-1].append(value)
        else:
            clusters.append([value])

    # The first head of the cluster is the near side; the stop line sits just before it.
    stop_lines = [cluster[0] - 4 for cluster in clusters]
    red: list[list[list[float]]] = [[] for _ in stop_lines]
    for start, end in _stops(speed):
        ahead = [i for i, line in enumerate(stop_lines) if 0 <= line - progress[start] < QUEUE_M]
        if ahead:
            red[ahead[0]].append([round(max(start / HZ - 3, 0), 1), round(end / HZ - 1, 1)])
    return [{"s": round(line, 1), "red": r} for line, r in zip(stop_lines, red, strict=True)]


def _stops(speed: np.ndarray) -> list[tuple[int, int]]:
    still = np.concatenate([[False], speed < STOPPED_MPS, [False]])
    edges = np.flatnonzero(np.diff(still.astype(int)))
    return [
        (int(a), int(b))
        for a, b in zip(edges[::2], edges[1::2], strict=True)
        if b - a >= MIN_STOP_S * HZ
    ]


def oncoming_paths(snapshot: dict[str, Any]) -> list[list[list[float]]]:
    """Lane centres running against the ego on the same road, joined end to end."""
    route = np.array(snapshot["route"])
    travel = route[-1] - route[0]
    pieces = []
    for road in snapshot["roads"]:
        if road["name"] != snapshot["road"]:
            continue
        line = np.array(road["line"])
        against = float((line[-1] - line[0]) @ travel) < 0
        if road["oneway"] and against:
            pieces.append(line)
        elif not road["oneway"]:
            pieces.append(offset_right(line if against else line[::-1], LANE_WIDTH_M * 1.5))
    pieces.sort(key=lambda p: -float(p[0] @ travel))

    joined: list[np.ndarray] = []
    for piece in pieces:
        if joined and np.linalg.norm(joined[-1][-1] - piece[0]) < JOIN_M:
            joined[-1] = np.vstack([joined[-1], piece[1:]])
        else:
            joined.append(piece)
    return [np.round(p, 2).tolist() for p in joined if arc_length(p)[-1] > 60]
