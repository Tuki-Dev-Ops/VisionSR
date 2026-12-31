"""LiDAR SLAM over a replayed drive.

The estimator is real: scan-to-map point-to-line ICP seeded by wheel odometry, building
a 3D map as it goes, and never shown the true pose. The *sensor* is simulated, because
no Korean LiDAR dataset can be downloaded without a signed request form. Scans are ray
cast against the OpenStreetMap buildings along the recorded trace, with range noise, and
odometry carries the scale and yaw bias of a production wheel/IMU unit.

Poses are planar (x, y, yaw) and the map is 3D. There is no loop closure: these drives
do not revisit a place, so there would be nothing for one to close.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache

import cv2
import numpy as np

from visionsr.core.errors import SlamUnavailableError

from .drives import HZ, load_replay, load_snapshot
from .geo import arc_length

SENSOR_HEIGHT_M = 1.9
MAX_RANGE_M = 80.0
WALL_REACH_M = 110  # buildings further from the route are behind others
AZIMUTHS = np.radians(np.arange(0, 360, 1.5))
ELEVATIONS = np.radians([-14, -9, -6, -4, -2, 0, 2, 4, 7, 10, 14, 18])
RANGE_NOISE_M = 0.03

KEYFRAME_M = 1.5
ODOMETRY_SCALE = 1.015
ODOMETRY_YAW_BIAS = np.radians(0.005)  # per metre
MAP_VOXEL_M = 0.4
CLOUD_VOXEL_M = 0.8  # the map as displayed; matching uses the finer one
LOCAL_MAP_M = 90.0
MIN_MATCHES = 25


@dataclass(frozen=True, slots=True)
class SlamResult:
    times: np.ndarray  # (K,) seconds into the drive
    truth: np.ndarray  # (K, 3) x, y, yaw
    odometry: np.ndarray
    estimate: np.ndarray
    points: np.ndarray  # (N, 4) x, y, z, keyframe index

    def rmse(self, poses: np.ndarray) -> float:
        return float(np.sqrt(((poses[:, :2] - self.truth[:, :2]) ** 2).sum(1).mean()))


def keyframes(path: np.ndarray, progress: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Times and true poses at an even spacing along the drive."""
    s = np.arange(progress[0], progress[-1], KEYFRAME_M)
    # Progress is flat while stopped; interp needs it strictly increasing.
    strictly = progress + np.arange(len(progress)) * 1e-9
    times = np.interp(s, strictly, np.arange(len(progress)) / HZ)
    along = arc_length(path)
    xy = np.stack([np.interp(s, along, path[:, k]) for k in (0, 1)], axis=1)
    heading = np.gradient(xy, axis=0)
    yaw = np.unwrap(np.arctan2(heading[:, 1], heading[:, 0]))
    return times, np.column_stack([xy, yaw])


def wall_segments(buildings: list[dict[str, object]]) -> tuple[np.ndarray, np.ndarray]:
    """(S, 2, 2) wall end points and (S,) heights."""
    walls, heights = [], []
    for building in buildings:
        ring = np.array(building["ring"], float)
        walls.append(np.stack([ring[:-1], ring[1:]], axis=1))
        heights.append(np.full(len(ring) - 1, building["h"], float))
    return np.concatenate(walls), np.concatenate(heights)


def scan(
    pose: np.ndarray, walls: np.ndarray, heights: np.ndarray, rng: np.random.Generator
) -> tuple[np.ndarray, np.ndarray]:
    """One sweep in the sensor frame: (N, 3) points and (N, 2) wall normals."""
    centre = (walls[:, 0] + walls[:, 1]) / 2
    half = np.linalg.norm(walls[:, 1] - walls[:, 0], axis=1) / 2
    near = np.linalg.norm(centre - pose[:2], axis=1) - half < MAX_RANGE_M
    a, edge, height = walls[near, 0] - pose[:2], walls[near, 1] - walls[near, 0], heights[near]
    if len(a) == 0:
        return np.empty((0, 3)), np.empty((0, 2))

    bearing = AZIMUTHS + pose[2]
    ray = np.stack([np.cos(bearing), np.sin(bearing)], axis=1)
    cross = ray[:, None, 0] * edge[:, 1] - ray[:, None, 1] * edge[:, 0]
    with np.errstate(divide="ignore", invalid="ignore"):
        distance = (a[:, 0] * edge[:, 1] - a[:, 1] * edge[:, 0]) / cross
        along = (a[:, 0] * ray[:, None, 1] - a[:, 1] * ray[:, None, 0]) / cross
    hit = (distance > 1) & (distance < MAX_RANGE_M) & (along >= 0) & (along <= 1)
    distance = np.where(hit, distance, np.inf)

    points, normals = [], []
    for elevation in ELEVATIONS:
        # A beam clears a wall it passes above, and carries on to the taller one behind.
        with np.errstate(invalid="ignore"):
            z = SENSOR_HEIGHT_M + distance * np.tan(elevation)
            reachable = np.where((z > 0) & (z < height), distance, np.inf)
        wall = reachable.argmin(1)
        r = reachable[np.arange(len(ray)), wall]
        ok = np.isfinite(r)
        measured = r[ok] + rng.normal(0, RANGE_NOISE_M, ok.sum())
        local = np.stack([np.cos(AZIMUTHS[ok]), np.sin(AZIMUTHS[ok])], axis=1) * measured[:, None]
        points.append(np.column_stack([local, SENSOR_HEIGHT_M + measured * np.tan(elevation)]))
        normal = np.stack([edge[wall[ok], 1], -edge[wall[ok], 0]], axis=1)
        normal /= np.linalg.norm(normal, axis=1, keepdims=True)
        normals.append(normal @ rotation(pose[2]))
    return np.concatenate(points), np.concatenate(normals)


def rotation(yaw: float) -> np.ndarray:
    c, s = np.cos(yaw), np.sin(yaw)
    return np.array([[c, -s], [s, c]])


def align(
    guess: np.ndarray, points: np.ndarray, map_xy: np.ndarray, map_normals: np.ndarray
) -> np.ndarray:
    """Point-to-line ICP of a scan against the map. Falls back to the guess."""
    # A single exact KD-tree: OpenCV's default forest is randomised, and a pose
    # estimate that changes between identical runs cannot be tested.
    tree = cv2.flann.Index(map_xy.astype(np.float32), {"algorithm": 4, "leaf_max_size": 16})
    pose = guess.copy()
    for reach in (2.5, 1.5, 0.8, 0.8, 0.5, 0.5):
        world = points @ rotation(pose[2]).T + pose[:2]
        index, squared = tree.knnSearch(world.astype(np.float32), 1, params={"checks": -1})
        ok = squared[:, 0] < reach**2
        if ok.sum() < MIN_MATCHES:
            return guess
        target, normal = map_xy[index[ok, 0]], map_normals[index[ok, 0]]
        residual = ((target - world[ok]) * normal).sum(1)
        arm = world[ok] - pose[:2]
        jacobian = np.column_stack([normal, arm[:, 0] * normal[:, 1] - arm[:, 1] * normal[:, 0]])
        weight = 1 / np.maximum(1, np.abs(residual) / 0.1)
        # The prior keeps a street of parallel facades, which constrains nothing along
        # its length, from sliding: with no evidence the odometry stands.
        prior = np.diag([0.02, 0.02, 1.0])
        hessian = jacobian.T @ (jacobian * weight[:, None]) + prior
        gradient = jacobian.T @ (residual * weight) + prior @ (guess - pose)
        pose = pose + np.linalg.solve(hessian, gradient)
    return pose


def voxel_unique(points: np.ndarray, size: float) -> np.ndarray:
    """Indices of the first point in each occupied voxel, in order."""
    _, first = np.unique(np.floor(points / size).astype(np.int64), axis=0, return_index=True)
    return np.sort(first)


def compose(pose: np.ndarray, step: np.ndarray) -> np.ndarray:
    return np.concatenate([pose[:2] + rotation(pose[2]) @ step[:2], [pose[2] + step[2]]])


def run(
    times: np.ndarray, truth: np.ndarray, walls: np.ndarray, heights: np.ndarray, seed: int = 7
) -> SlamResult:
    rng = np.random.default_rng(seed)
    odometry, estimate = [truth[0]], [truth[0]]
    cloud: list[np.ndarray] = []
    map_xy, map_normals = np.empty((0, 2)), np.empty((0, 2))

    for k, pose in enumerate(truth):
        if k:
            previous = truth[k - 1]
            step = np.append(
                rotation(previous[2]).T @ (pose[:2] - previous[:2]), pose[2] - previous[2]
            )
            travelled = float(np.linalg.norm(step[:2]))
            step[:2] *= ODOMETRY_SCALE
            step[2] += ODOMETRY_YAW_BIAS * travelled + rng.normal(0, 0.0005)
            odometry.append(compose(odometry[-1], step))
            estimate.append(compose(estimate[-1], step))

        points, normals = scan(pose, walls, heights, rng)
        if len(points) == 0:
            continue
        flat = voxel_unique(points[:, :2], 0.5)
        if len(map_xy) >= MIN_MATCHES:
            estimate[-1] = align(estimate[-1], points[flat, :2], map_xy, map_normals)

        turn = rotation(estimate[-1][2])
        world = points[:, :2] @ turn.T + estimate[-1][:2]
        cloud.append(np.column_stack([world, points[:, 2], np.full(len(world), k)]))

        near = np.linalg.norm(map_xy - estimate[-1][:2], axis=1) < LOCAL_MAP_M
        map_xy = np.concatenate([map_xy[near], world[flat]])
        map_normals = np.concatenate([map_normals[near], normals[flat] @ turn.T])
        kept = voxel_unique(map_xy, MAP_VOXEL_M)
        map_xy, map_normals = map_xy[kept], map_normals[kept]

    points = np.concatenate(cloud) if cloud else np.empty((0, 4))
    return SlamResult(
        times=times,
        truth=truth,
        odometry=np.array(odometry),
        estimate=np.array(estimate),
        points=points[voxel_unique(points[:, :3], CLOUD_VOXEL_M)],
    )


@lru_cache(maxsize=4)
def slam_for_drive(drive_id: str) -> SlamResult:
    replay = load_replay(drive_id)
    near = [b for b in load_snapshot(drive_id)["buildings"] if b["d"] < WALL_REACH_M]
    if not near:
        raise SlamUnavailableError(drive_id)
    times, truth = keyframes(np.array(replay["path"]), np.array(replay["progress"]))
    return run(times, truth, *wall_segments(near))
