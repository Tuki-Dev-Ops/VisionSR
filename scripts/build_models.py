"""Finish the 3D assets of the driving view with Blender's geometry library (no GPU).

    uv venv --python 3.11 .blender && uv pip install --python .blender/bin/python bpy==5.0.1
    npm ci --prefix frontend
    node frontend/lib/driving/models/export.mjs /tmp/models.json
    .blender/bin/python scripts/build_models.py /tmp/models.json
    node scripts/test_models.mjs

Writes two kinds of file into ``frontend/public/driving/``, packed by ``npx gltfpack``
(meshopt compression):

* ``models.glb``: every vehicle and street prop. The sculpts are low-poly outlines; here each
  primitive is rebuilt with real curvature (rounded sheet metal, round wheel arches, spoked
  wheels). Nodes are ``<id>.<part>`` up close and ``<id>.far.<part>`` at a distance, part being
  ``paint`` (tinted per car), ``glass``, ``tail``, ``head`` or ``detail`` (all the rest).
* ``<drive>-city.glb``: the buildings along a recorded drive, raised from their OpenStreetMap
  outlines, with parapets and rooftop plant. UVs are metres, so windows keep one size.

``COLOR_0`` of a model holds linear colour times baked ambient occlusion in rgb, and the
surface in alpha: ``roughness / 2``, plus 0.5 where it is metal.

What repeats is stored once: wheels and the upper body of pedestrians are models of their own,
and ``parts`` in ``models.json`` says where they go on each model. The limits on triangles are
in ``BUDGETS``.

Name some model ids after the JSON path to build only those, next to the JSON file.
"""

from __future__ import annotations

import gzip
import json
import math
import random
import subprocess
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from itertools import pairwise
from multiprocessing import get_context
from pathlib import Path

import bpy  # noqa: F401  # isort: skip  # must come first: it makes the next three importable
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

REPO_ROOT = Path(__file__).resolve().parents[1]
DRIVES = REPO_ROOT / "ai" / "configs" / "driving"
OUT = REPO_ROOT / "frontend" / "public" / "driving"

#: The fixed colours of the sculpting kit (kit.ts): sRGB, then roughness and metalness.
SURFACES = {
    "glass": (0x12161C, 0.06, 0),
    "trim": (0x1C1F24, 0.55, 0),
    "chrome": (0xB9BEC7, 0.24, 1),
    "tyre": (0x0C0D0F, 0.92, 0),
    "head": (0xF4F7FF, 0.15, 0),
    "tail": (0xE0252B, 0.2, 0),
    "amber": (0xFF9D1F, 0.35, 0),
    "green": (0x2FAE5F, 0.45, 0),
    "white": (0xF1F3F5, 0.45, 0),
    "grey": (0x7C828C, 0.45, 1),
    "brown": (0x6B4A33, 0.85, 0),
    "leaf": (0x3F6B3C, 0.8, 0),
    "blue": (0x2D62C8, 0.35, 0),
    "skin": (0xD0A27F, 0.6, 0),
}
FLOOR_M = 3.4


def linear(color: int) -> np.ndarray:
    srgb = np.array([color >> 16, color >> 8 & 255, color & 255]) / 255
    return np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)


PALETTE = {name: linear(color) for name, (color, _, _) in SURFACES.items()}


@dataclass
class Shape:
    """One primitive: its own vertices, and triangles that share them."""

    surface: str
    points: np.ndarray
    faces: np.ndarray
    kind: str = "mesh"
    #: What the primitive was made from, for the ones that are rebuilt.
    info: dict = field(default_factory=dict)
    #: Colour variation per vertex, for foliage.
    tint: np.ndarray | None = None
    normals: np.ndarray | None = None


# ── Reading the sculpts ──────────────────────────────────────────────────────────────────
# The export is a list of triangles, in the order the kit wrote them. The kit has only five
# primitives, each with a fixed triangle order, so they can be read back exactly.


def same(a, b) -> bool:
    return bool(np.abs(a - b).max() < 1e-4)


def weld(corners: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Triangle corners (n, 3, 3) to shared vertices and faces, without collapsed triangles."""
    flat = corners.reshape(-1, 3)
    _, first, index = np.unique(
        np.round(flat, 5), axis=0, return_index=True, return_inverse=True
    )
    faces = index.reshape(-1, 3)
    a, b, c = faces.T
    return flat[first], faces[(a != b) & (b != c) & (a != c)]


def read_cylinder(t: np.ndarray) -> tuple[int, dict] | None:
    for n in range(3, min(len(t) // 4, 48) + 1):
        if not same(t[2 * n - 1][2], t[0][0]):
            continue
        caps = t[2 * n : 4 * n]
        top, bottom = caps[0][2], caps[n][2]
        if np.abs(caps[:n, 2] - top).max() > 1e-4 or np.abs(caps[n:, 2] - bottom).max() > 1e-4:
            return None
        radii = [
            float(np.linalg.norm(t[0][0] - top)),
            float(np.linalg.norm(t[0][1] - bottom)),
        ]
        return 4 * n, {"top": top, "bottom": bottom, "radii": radii, "sides": n}
    return None


def read_loft(t: np.ndarray) -> tuple[int, dict] | None:
    quads = 0
    while 2 * quads + 1 < len(t):
        p, q = t[2 * quads], t[2 * quads + 1]
        if not (same(p[0], q[0]) and same(p[2], q[1])):
            break
        quads += 1
    for count in range(4, quads + 1, 2):
        if not same(t[2 * count - 1][2], t[0][0]):
            continue
        strips = 1
        while (strips + 1) * count <= quads and all(
            same(t[2 * (strips * count + k)][0], t[2 * ((strips - 1) * count + k)][1])
            for k in range(count)
        ):
            strips += 1
        end = 2 * strips * count
        caps = t[end : end + 2 * (count - 2)]
        first = t[0][0]
        last = t[2 * (strips - 1) * count][1]
        if (
            len(caps) < 2 * (count - 2)
            or np.abs(caps[: count - 2, 0] - first).max() > 1e-4
            or np.abs(caps[count - 2 :, 0] - last).max() > 1e-4
        ):
            continue
        rings = [t[2 * s * count : 2 * (s + 1) * count : 2, 0] for s in range(strips)]
        rings.append(t[2 * (strips - 1) * count : 2 * strips * count : 2, 1])
        return end + len(caps), {"rings": np.array(rings)}
    return None


def read_panel(t: np.ndarray) -> int:
    size = 1
    while size < len(t) and same(t[size][0], t[0][0]) and same(t[size][1], t[size - 1][2]):
        size += 1
    return size


def read_shapes(positions: list[float], surfaces: list[str]) -> list[Shape]:
    soup = np.array(positions, dtype=np.float64).reshape(-1, 3, 3)
    shapes, at = [], 0
    while at < len(soup):
        end = at
        while end < len(soup) and surfaces[end] == surfaces[at]:
            end += 1
        t = soup[at:end]
        size, kind, info = 0, "mesh", {}
        if len(t) >= 12:
            low, high = t[:12].min((0, 1)), t[:12].max((0, 1))
            corner = np.minimum(np.abs(t[:12] - low), np.abs(t[:12] - high)).max() < 1e-4
            if corner and len(np.unique(np.round(t[:12].reshape(-1, 3), 4), axis=0)) == 8:
                size, kind, info = 12, "box", {"low": low, "high": high}
        for count in (180, 80):
            if not size and len(t) >= count:
                ball = t[:count].reshape(-1, 3)
                middle = (ball.min(0) + ball.max(0)) / 2
                reach = np.linalg.norm(ball - middle, axis=1)
                if np.ptp(reach) < 5e-4:
                    size, kind = count, "sphere"
                    info = {"at": middle, "radius": float(reach.mean())}
        for name, reader in (("cylinder", read_cylinder), ("loft", read_loft)):
            found = None if size else reader(t)
            if found:
                size, info = found
                kind = name
        if not size:
            size, kind = read_panel(t), "panel"
        points, faces = weld(t[:size])
        if len(faces):
            shapes.append(Shape(surfaces[at], points, faces, kind, info))
        at += size
    return shapes


def read_model(model: dict) -> list[Shape]:
    colors = np.array(model["color"]).reshape(-1, 9)[:, :3]
    names = list(PALETTE)
    table = np.array([PALETTE[name] for name in names])
    nearest = [names[i] for i in ((colors[:, None] - table[None]) ** 2).sum(2).argmin(1)]
    paint = read_shapes(model["paint"], ["paint"] * (len(model["paint"]) // 9))
    return paint + read_shapes(model["detail"], nearest)


# ── Curvature ────────────────────────────────────────────────────────────────────────────


def grid_faces(rows: int, columns: int, closed: bool) -> np.ndarray:
    """Two triangles per cell of a rows x columns grid; `closed` joins the last column."""
    r, c = np.meshgrid(
        np.arange(rows - 1), np.arange(columns if closed else columns - 1), indexing="ij"
    )
    n = (c + 1) % columns
    a, b = r * columns + c, (r + 1) * columns + c
    d, e = r * columns + n, (r + 1) * columns + n
    return np.stack([a, b, e, a, e, d], -1).reshape(-1, 3)


def lathe(
    surface: str, profile: list[tuple[float, float]], at, axis: str, n: int, turn: float = 1.0
) -> Shape:
    """Revolve (radius, distance along the axis) pairs. `turn` = -1 points the axis backwards."""
    angle = np.arange(n) / n * 2 * math.pi
    radius, along = np.array(profile, dtype=float).T
    u = radius[:, None] * np.cos(angle)
    v = radius[:, None] * np.sin(angle)
    w = np.repeat(along[:, None] * turn, n, axis=1)
    order = {"z": (u, v, w), "x": (w, u, v), "y": (v, w, u)}[axis]
    points = np.stack(order, -1).reshape(-1, 3) + np.asarray(at)
    faces = grid_faces(len(profile), n, True)
    faces = faces if turn > 0 else faces[:, ::-1]
    return Shape(surface, *weld(points[faces]))


def soften(knots: np.ndarray, values: np.ndarray, cap: float, at: np.ndarray) -> np.ndarray:
    """Straight lines through `values`, with every corner rounded within `cap` of its knot."""
    values = values.reshape(len(knots), -1)
    out = np.stack([np.interp(at, knots, column) for column in values.T], 1)
    slopes = np.diff(values, axis=0) / np.diff(knots)[:, None]
    for i in range(1, len(knots) - 1):
        h = min(cap, 0.48 * (knots[i] - knots[i - 1]), 0.48 * (knots[i + 1] - knots[i]))
        near = np.abs(at - knots[i]) < h
        u = (at[near] - knots[i])[:, None]
        before, after = slopes[i - 1], slopes[i]
        out[near] = (
            values[i] + (before + after) / 2 * u + (after - before) * (u * u + h * h) / (4 * h)
        )
    return out


@dataclass
class Axle:
    x: float
    radius: float
    #: Radius of the wheel arch cut into the body.
    arch: float


def open_arches(x: np.ndarray, half: np.ndarray, axles: list[Axle]) -> list[Axle]:
    """Some sculpts open wheel arches by lifting the sill in steps, some not at all. Straighten
    the sill (in place) and say where a round arch has to be cut."""
    found = []
    sill = half[:, 0, 1].copy()
    for axle in axles:
        inside = np.abs(x - axle.x) < axle.radius * 1.5
        lifted = float(np.interp(axle.x, x, sill))
        flanks = np.flatnonzero(sill < axle.radius * 1.35)
        if not x[0] < axle.x < x[-1] or len(flanks) == 0 or lifted > axle.radius * 3:
            continue
        raised = [i for i in np.flatnonzero(inside) if sill[i] >= axle.radius * 1.35]
        for i in raised:
            for k in range(half.shape[1]):
                y, z = (np.interp(x[i], x[flanks], half[flanks, k, c]) for c in (0, 1))
                if half[i, k, 1] > z + 0.03 and z < axle.radius * 2.3:
                    half[i, k] = max(y, half[i, k, 0]), z
        reach = np.clip(lifted - axle.radius, axle.radius * 1.1, axle.radius * 1.2)
        found.append(Axle(axle.x, axle.radius, float(reach)))
    return found


def round_ring(rings: np.ndarray, cap: float, fine: bool, coarse: float) -> np.ndarray:
    """Round the corners of closed outlines, giving every outline the same number of points."""
    before, after = np.roll(rings, 1, 1) - rings, np.roll(rings, -1, 1) - rings
    long_before = np.linalg.norm(before, axis=2, keepdims=True)
    long_after = np.linalg.norm(after, axis=2, keepdims=True)
    cosine = -(before * after).sum(2) / np.maximum(long_before * long_after, 1e-9)[..., 0]
    bend = np.degrees(np.arccos(np.clip(cosine, -1, 1))).max(0)
    p = rings + before * np.minimum(0.48, cap / np.maximum(long_before, 1e-6))
    q = rings + after * np.minimum(0.48, cap / np.maximum(long_after, 1e-6))
    columns = []
    count = rings.shape[1]
    for k in range(count):
        steps = max(1, round((4 if bend[k] > 40 else 2 if bend[k] > 12 else 1) / coarse)) if fine else 1
        flat = not fine and bend[k] < 25
        for t in [0.5] if flat else np.linspace(0, 1, steps + 1):
            columns.append((1 - t) ** 2 * p[:, k] + 2 * t * (1 - t) * rings[:, k] + t * t * q[:, k])
        n = (k + 1) % count
        gap = np.linalg.norm(p[:, n] - q[:, k], axis=1).max()
        for t in np.linspace(0, 1, int(gap / coarse / (0.24 if fine else 0.6)) + 2)[1:-1]:
            columns.append((1 - t) * q[:, k] + t * p[:, n])
    return np.stack(columns, 1)


def smooth_loft(
    shape: Shape, axles: list[Axle], fine: bool, cap: float, coarse: float
) -> list[Shape]:
    rings = shape.info["rings"]
    if rings[-1, 0, 0] < rings[0, 0, 0]:
        rings = rings[::-1]
    x = rings[:, 0, 0].copy()
    if np.any(np.diff(x) < -1e-6):
        return [shape]
    for i in range(1, len(x)):
        x[i] = max(x[i], x[i - 1] + 2e-3)
    count = rings.shape[1] // 2
    # The kit writes the right-hand side (y < 0) first, bottom to top.
    half = np.stack([-rings[:, :count, 1], rings[:, :count, 2]], -1)
    arches = open_arches(x, half, axles) if shape.surface == "paint" else []

    full = np.concatenate([half * [-1, 1], half[:, ::-1]], 1)
    outline = round_ring(full, cap, fine, coarse)
    if fine:
        steps = np.linspace(-1, 1, 5 if coarse < 1.5 else 3)
    else:
        steps = np.array([-1, 1]) if len(x) < 9 and coarse < 1.5 else np.array([0])
    stations = [x]
    for i in range(1, len(x) - 1):
        h = min(2.2 * cap, 0.48 * (x[i] - x[i - 1]), 0.48 * (x[i + 1] - x[i]))
        stations.append(x[i] + h * steps)
    # Round the rim of both flat ends.
    height = np.ptp(half[..., 1], axis=1)
    edge = [
        min(0.055, 0.4 * (x[1] - x[0]), 0.3 * height[0]),
        min(0.055, 0.4 * (x[-1] - x[-2]), 0.3 * height[-1]),
    ]
    rim = np.radians([15, 35, 60, 90] if fine else [45, 90])
    ends = [
        x[0] + edge[0] * (1 - np.sin(rim[::-1])),
        x[-1] - edge[1] * (1 - np.sin(rim)),
    ]
    stations = np.unique(np.concatenate([*stations, *ends]))
    gaps = [
        np.linspace(a, b, int((b - a) / coarse / (0.3 if fine else 0.9)) + 2)[1:-1]
        for a, b in pairwise(stations)
    ]
    stations = np.unique(np.concatenate([stations, *gaps]))
    keep = np.concatenate([[True], np.diff(stations) > (0.016 if fine else 0.05) * coarse])
    keep[-1] = True
    for end in ends:
        keep |= np.isin(stations, end)
    for arch in arches:
        turn = np.linspace(-math.pi / 2, math.pi / 2, 19 if fine else 7)
        cut = arch.x + arch.arch * np.sin(turn)
        lip = arch.arch + (np.array([0.002, 0.03, 0.06]) if fine else np.array([0.002]))
        cut = np.concatenate([cut, arch.x - lip, arch.x + lip])
        keep &= np.abs(stations - arch.x) > lip[-1] + 0.01
        stations = np.concatenate([stations, cut])
        keep = np.concatenate([keep, np.ones(len(cut), bool)])
    stations = np.unique(stations[keep])

    body = soften(x, outline, 2.2 * cap, stations).reshape(len(stations), -1, 2)
    for i, at in enumerate(stations):
        for arch in arches:
            dx = abs(at - arch.x)
            ring = body[i]
            if dx <= arch.arch + 1e-6:
                lift_ring(ring, arch.radius + math.sqrt(max(arch.arch**2 - dx**2, 0)))
            if fine:  # a pressed lip round the arch
                away = np.hypot(dx, ring[:, 1] - arch.radius) - arch.arch
                side = np.abs(ring[:, 0]) > 0.8 * np.abs(ring[:, 0]).max()
                lip = 0.014 * np.exp(-((away / 0.035) ** 2)) * side * (ring[:, 1] > arch.radius)
                ring[:, 0] += np.sign(ring[:, 0]) * lip
        for depth, size in ((at - x[0], edge[0]), (x[-1] - at, edge[1])):
            if depth < size:
                pull = size * (1 - math.sqrt(max(1 - (1 - depth / size) ** 2, 0)))
                body[i] = shrink(body[i], pull)

    rows, columns = body.shape[:2]
    points = np.concatenate([np.repeat(stations, columns)[:, None], body.reshape(-1, 2)], 1)
    faces = [grid_faces(rows, columns, True)]
    # Close the ends across, side to side: the outline is symmetric, so strips stay even.
    for row, front in ((0, False), (rows - 1, True)):
        k = np.arange(columns // 2 - 1)
        a, b = row * columns + k, row * columns + k + 1
        d, c = row * columns + columns - 1 - k, row * columns + columns - 2 - k
        cap_faces = np.stack([a, b, c, a, c, d], -1).reshape(-1, 3)
        faces.append(cap_faces if front else cap_faces[:, ::-1])
    points, faces = weld(points[np.concatenate(faces)])
    # The ceiling of each arch is a dark wheel well, not paint.
    corner = points[faces]
    middle = corner.mean(1)
    normal = np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0])
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-12)
    well = np.zeros(len(faces), bool)
    for arch in arches:
        off = middle[:, [0, 2]] - [arch.x, arch.radius]
        far = np.linalg.norm(off, axis=1)
        facing = (normal[:, [0, 2]] * off).sum(1) / np.maximum(far, 1e-9)
        well |= (far < arch.arch * 1.06) & (facing < -0.75)
    return [
        Shape(surface, *weld(points[faces[mask]]), "loft")
        for surface, mask in ((shape.surface, ~well), ("trim", well))
        if mask.any()
    ]


def lift_ring(ring: np.ndarray, floor: float) -> None:
    """Raise the lower edge of an outline to `floor`, sliding points along the bodywork."""
    low, high = ring[:, 1].min(), ring[:, 1].max()
    if floor <= low:
        return
    floor = min(floor, high - 0.05)
    top = min(floor + 0.25, high - 0.02)
    for side in (-1, 1):
        mine = np.flatnonzero(ring[:, 0] * side > 0)
        order = mine[np.argsort(ring[mine, 1], kind="stable")]
        z, y = ring[order, 1].copy(), np.abs(ring[order, 0])
        moved = np.where(z < top, floor + (z - low) * (top - floor) / (top - low), z)
        # Points on the underside keep their distance from the middle.
        slide = (z < top) & (y > 0.8 * y.max())
        ring[order, 1] = moved
        ring[order, 0] = side * np.where(slide, np.interp(moved, z[slide], y[slide]), y)


def shrink(ring: np.ndarray, distance: float) -> np.ndarray:
    """Move a closed, counter-clockwise outline inwards."""
    along = np.roll(ring, -1, 0) - np.roll(ring, 1, 0)
    normal = np.stack([along[:, 1], -along[:, 0]], 1)
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
    turning = np.roll(ring, -1, 0)
    if (ring[:, 0] * turning[:, 1] - turning[:, 0] * ring[:, 1]).sum() < 0:
        normal = -normal
    return ring - normal * distance


def smooth_box(shape: Shape, bevel: float, steps: tuple[float, float, float]) -> Shape:
    """A box with rounded edges, cut every so many metres so that it can follow a curve."""
    low, high = shape.info["low"], shape.info["high"]
    half, middle = (high - low) / 2, (high + low) / 2
    r = min(bevel, 0.6 * half.min())
    if r < 0.003:
        r = 0.0
    lines = []
    for h, step in zip(half, steps, strict=True):
        inner = h - r
        cuts = np.linspace(-inner, inner, int(2 * inner / step) + 2)
        lines.append(np.concatenate([[-h], cuts, [h]]) if r else cuts)
    corners = []
    for axis in range(3):
        u, v = (axis + 1) % 3, (axis + 2) % 3
        gu, gv = np.meshgrid(lines[u], lines[v], indexing="ij")
        for side in (-1, 1):
            p = np.zeros((gu.size, 3))
            p[:, u], p[:, v], p[:, axis] = gu.ravel(), gv.ravel(), side * half[axis]
            faces = grid_faces(len(lines[u]), len(lines[v]), False)
            corners.append(p[faces if side > 0 else faces[:, ::-1]])
    points, faces = weld(np.concatenate(corners))
    if r:
        core = np.clip(points, -(half - r), half - r)
        out = points - core
        points = core + r * out / np.linalg.norm(out, axis=1, keepdims=True)
    return Shape(shape.surface, points + middle, faces, "box")


def smooth_cylinder(shape: Shape, fine: bool) -> Shape:
    info = shape.info
    top, bottom = info["top"], info["bottom"]
    if info["sides"] < 6 and shape.surface != "brown":
        return shape  # a square post
    axis = int(np.abs(top - bottom).argmax())
    length = float(top[axis] - bottom[axis])
    r1, r0 = info["radii"]
    size = max(r0, r1)
    n = (32 if size > 0.15 else 20 if size > 0.05 else 12) if fine else (10 if size > 0.1 else 6)
    turn, length = math.copysign(1, length), abs(length)
    edge = min(0.012, 0.25 * size, 0.2 * length) if fine else 0
    profile = [(0, 0), (max(r0 - edge, 0), 0), (r0, edge), (r1, length - edge)]
    profile += [(max(r1 - edge, 0), length), (0, length)]
    return lathe(shape.surface, profile, bottom, "xyz"[axis], n, turn)


def ball(surface: str, at, radius: float, rows: int, stretch=(1, 1, 1)) -> Shape:
    turn = np.linspace(0, math.pi, rows + 1)
    made = lathe(surface, [(math.sin(a), -math.cos(a)) for a in turn], (0, 0, 0), "z", 2 * rows)
    made.points = made.points * radius * np.array(stretch) + np.asarray(at)
    return made


def cut_panel(shape: Shape, step: float) -> Shape:
    """Split a flat panel until no edge is longer than `step`, so that it can bend."""
    corners = [tuple(shape.points[i] for i in face) for face in shape.faces]
    done = []
    while corners:
        a, b, c = corners.pop()
        sides = [np.linalg.norm(b - a), np.linalg.norm(c - b), np.linalg.norm(a - c)]
        longest = int(np.argmax(sides))
        if sides[longest] <= step:
            done.append((a, b, c))
            continue
        a, b, c = [(a, b, c), (b, c, a), (c, a, b)][longest]
        # Midpoints come out identical from both neighbours: the sum does not care for order.
        middle = (a + b) / 2
        corners += [(a, middle, c), (middle, b, c)]
    return Shape(shape.surface, *weld(np.array(done)), "panel")


def follow(panel: Shape, before: BVHTree, after: BVHTree, end: bool) -> None:
    """Move a panel by as much as the bodywork under it moved when it got its curves.

    The bodywork is read as a height field along one axis, so that a lamp and the housing
    behind it move by the same amount and stay in order."""
    corner = panel.points[panel.faces]
    facing = np.abs(np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0]).sum(0))
    axis = 0 if end else 1 + int(facing[2] > facing[1])
    side = -1.0 if axis < 2 and panel.points[:, axis].mean() < 0 else 1.0
    out = Vector([side if i == axis else 0 for i in range(3)])
    shift = np.full(len(panel.points), np.nan)
    depth = np.full(len(panel.points), np.nan)
    for i, p in enumerate(panel.points):
        start = Vector(p) + out * 0.3
        old, new = (tree.ray_cast(start, -out, 0.7)[0] for tree in (before, after))
        if old is not None and new is not None:
            shift[i] = (new - old)[axis]
            depth[i] = abs(p[axis] - old[axis])
    if np.isnan(shift).all() or np.nanmedian(depth) > 0.05:
        return  # not lying on the body
    missed = np.isnan(shift)
    if missed.any():  # past the silhouette: move with the nearest vertex that is not
        gap = np.linalg.norm(panel.points[missed, None] - panel.points[None, ~missed], axis=2)
        shift[missed] = shift[~missed][gap.argmin(1)]
    # The extra few millimetres cover the difference between two coarse curves.
    panel.points[:, axis] += np.clip(shift, -0.08, 0.08) + side * (0 if end else 0.005)


# ── Wheels ───────────────────────────────────────────────────────────────────────────────


#: Wheel meshes, shared by all vehicles and scaled to each tyre: radius, half width, spokes.
WHEELS = {
    "wheel-5": (0.34, 0.115, 5),
    "wheel-7": (0.34, 0.115, 7),
    "wheel-10": (0.34, 0.115, 10),
    "wheel-12": (0.34, 0.115, 12),
    "wheel-heavy": (0.48, 0.15, 0),
    "wheel-scooter": (0.28, 0.055, 10),
}


def pick_wheel(model_id: str, radius: float, y: float) -> str:
    if abs(y) < 0.05:
        return "wheel-scooter"
    if radius > 0.4:
        return "wheel-heavy"
    return list(WHEELS)[sum(map(ord, model_id)) % 4]


def wheel(name: str, fine: bool) -> list[Shape]:
    """A wheel round the origin, its face towards +y (the scooter's has two faces)."""
    r, half, spokes = WHEELS[name]
    at = np.zeros(3)
    sides = [1, -1] if name == "wheel-scooter" else [1]
    rim = 0.7 * r
    made = []
    if not fine:
        for side in sides:
            tyre = [(r * 0.94, -half), (r, -half * 0.6), (r, half * 0.7), (r * 0.94, half)]
            if len(sides) == 2:
                tyre = [(r, 0), *tyre[2:]]
            made.append(lathe("tyre", [*tyre, (rim, half)], at, "y", 14, side))
            made.append(lathe("chrome", [(rim, half), (0, half * 0.7)], at, "y", 14, side))
        return made
    for side in sides:
        inner = -half if len(sides) == 1 else 0
        tread = [
            (rim, inner), (r * 0.93, inner), (r * 0.985, inner + half * 0.12),
            (r, inner + half * 0.3), (r, half * 0.62), (r * 0.985, half * 0.84),
            (r * 0.945, half * 0.97), (r * 0.87, half * 1.03), (r * 0.78, half * 1.0),
            (rim, half * 0.9),
        ]
        if len(sides) == 2:
            # The two shoulders meet at the centre of the scooter tyre.
            tread = [(r, 0), *tread[4:]]
        made.append(lathe("tyre", tread, at, "y", 36, side))
        if name == "wheel-heavy":
            dish = [
                (rim * 1.01, half * 0.92), (rim * 0.96, half * 0.95), (rim * 0.9, half * 0.6),
                (rim * 0.62, half * 0.35), (rim * 0.5, half * 0.8), (rim * 0.42, half * 0.86),
            ]
            made.append(lathe("chrome", dish, at, "y", 32, side))
            hub = [(rim * 0.42, half * 0.8), (rim * 0.3, half * 1.1), (0, half * 1.14)]
            made.append(lathe("trim", hub, at, "y", 20, side))
            for k in range(10):
                a = k / 10 * 2 * math.pi
                bolt = (math.sin(a) * rim * 0.52, half * 0.78, math.cos(a) * rim * 0.52)
                nut = [(0.018, 0), (0.014, 0.03), (0, 0.032)]
                made.append(lathe("chrome", nut, bolt, "y", 6, side))
            continue
        back = 0 if len(sides) == 2 else -half * 0.3
        barrel = [
            (rim * 1.01, half * 0.9), (rim * 0.985, half * 0.97), (rim * 0.94, half * 0.93),
            (rim * 0.91, half * 0.5), (rim * 0.9, back),
        ]
        made.append(lathe("chrome", barrel, at, "y", 36, side))
        well = [(rim * 0.9, back), (0, back)]
        if side > 0:
            made.append(lathe("trim", well, at, "y", 24, side))
        disc = [(rim * 0.66, -half * 0.25), (rim * 0.66, -half * 0.08), (0, -half * 0.05)]
        if len(sides) == 2:
            disc = [(radius, -depth) for radius, depth in disc]
        made.append(lathe("grey", disc, at, "y", 28, side))
        hub = [(rim * 0.24, half * 0.3), (rim * 0.23, half * 0.72), (rim * 0.17, half * 0.8)]
        made.append(lathe("chrome", hub, at, "y", 20, side))
        cap = [(rim * 0.17, half * 0.78), (rim * 0.14, half * 0.86), (0, half * 0.88)]
        made.append(lathe("trim", cap, at, "y", 16, side))
        if len(sides) == 1:
            # Recessed lug nuts in the ring between the centre cap and spokes.
            for a in np.arange(5) * (2 * math.pi / 5):
                lug = (math.cos(a) * rim * 0.2, half * 0.74, math.sin(a) * rim * 0.2)
                made.append(lathe("grey", [(0.009, 0), (0.008, 0.012), (0, 0.012)], lug, "y", 6))
        for k in range(spokes):
            made.append(spoke(at, k / spokes * 2 * math.pi, rim, half, side, spokes))
    return made


def spoke(at, angle: float, rim: float, half: float, side: float, count: int) -> Shape:
    """A tapered bar with sloping flanks, from the hub to the rim."""
    wide = rim * (1.15 / count + 0.03)
    rows = []
    for t in (0, 0.5, 1):
        r = rim * (0.2 + 0.75 * t)
        w = wide * (1 - 0.35 * t) * (1.25 if t == 0 else 1)
        face = half * (0.7 + 0.2 * t * t)
        rows.append([(r, -w, face - 0.035), (r, -w * 0.55, face), (r, w * 0.55, face), (r, w, face - 0.035)])
    p = np.array(rows).reshape(-1, 3)
    out = np.array([math.sin(angle), 0, math.cos(angle)])
    across = np.array([math.cos(angle), 0, -math.sin(angle)])
    points = p[:, :1] * out + p[:, 1:2] * across + p[:, 2:] * np.array([0, side, 0]) + at
    faces = grid_faces(3, 4, False)
    return Shape("chrome", points, faces if side < 0 else faces[:, ::-1])


# ── Foliage and people ───────────────────────────────────────────────────────────────────


def crown(blobs: list[Shape], fine: bool) -> list[Shape]:
    """Leaves scattered over a dark core, lit as if the crown were one soft volume."""
    rng = np.random.default_rng(7)
    made = []
    for blob in blobs:
        core = ball("leaf", blob.info["at"], blob.info["radius"] * (0.8 if fine else 1), 7)
        bump = rng.uniform(0.86, 1.1, (len(core.points), 1))
        core.points = blob.info["at"] + (core.points - blob.info["at"]) * bump
        core.tint = np.full(len(core.points), 0.45 if fine else 0.9)
        made.append(core)
    if not fine:
        return made
    centre = np.mean([blob.info["at"] for blob in blobs], axis=0)
    share = 2100 // len(blobs)
    for blob in blobs:
        out = rng.normal(size=(share, 3))
        out /= np.linalg.norm(out, axis=1, keepdims=True)
        at = blob.info["at"] + out * blob.info["radius"] * rng.uniform(0.76, 1.06, (share, 1))
        tilt = out + rng.normal(scale=0.55, size=(share, 3))
        tilt /= np.linalg.norm(tilt, axis=1, keepdims=True)
        u = np.cross(tilt, rng.normal(size=(share, 3)))
        u /= np.linalg.norm(u, axis=1, keepdims=True)
        v = np.cross(tilt, u)
        size = rng.uniform(0.11, 0.2, (share, 1))
        points = np.stack([at - u * size, at - v * size * 0.7, at + u * size, at + v * size * 0.7], 1)
        k = np.arange(share)[:, None] * 4
        faces = np.concatenate([k + np.array([0, 1, 2]), k + np.array([0, 2, 3])])
        soft = at - centre
        soft = soft / np.linalg.norm(soft, axis=1, keepdims=True) + out
        soft /= np.linalg.norm(soft, axis=1, keepdims=True)
        leaves = Shape("leaf", points.reshape(-1, 3), faces, "leaves")
        leaves.normals = np.repeat(soft, 4, axis=0)
        leaves.tint = np.repeat(rng.uniform(0.75, 1.5, share), 4)
        made.append(leaves)
    return made


def limb(surface: str, joints: list[tuple], radii: list[float], n: int) -> Shape:
    """A tube through the joints with rounded ends: sleeves, trouser legs, necks."""
    joints = np.array(joints, dtype=float)
    along = np.gradient(joints, axis=0)
    along /= np.linalg.norm(along, axis=1, keepdims=True)
    rows = [(joints[0] - along[0] * radii[0] * 0.6, along[0], radii[0] * 0.55)]
    rows += zip(joints, along, radii, strict=True)
    rows.append((joints[-1] + along[-1] * radii[-1] * 0.6, along[-1], radii[-1] * 0.55))
    rows = [(rows[0][0], rows[0][1], 0.0), *rows, (rows[-1][0], rows[-1][1], 0.0)]
    turn = np.arange(n) / n * 2 * math.pi
    grid = []
    for at, way, radius in rows:
        u = np.cross([0, 1, 0], way)
        u /= np.linalg.norm(u)
        v = np.cross(way, u)
        grid.append(at + radius * (np.cos(turn)[:, None] * u + np.sin(turn)[:, None] * v))
    return Shape(surface, *weld(np.concatenate(grid)[grid_faces(len(grid), n, True)][:, ::-1]))


#: How far each foot is from under the hips, as in props/pedestrian.ts.
BODY = "pedestrian-body"
STRIDES = {"pedestrian-0": 0.02, "pedestrian-1": 0.27, "pedestrian-2": -0.27}


def person_body(fine: bool) -> list[Shape]:
    """Coat, neck and head: the same in every pose."""
    n = 20 if fine else 8
    # Outlines of the coat (half depth, half width) at each height.
    turn = np.arange(n) / n * 2 * math.pi
    coat = [(0.02, 0.02, 0.8), (0.125, 0.175, 0.8), (0.13, 0.18, 0.86), (0.115, 0.165, 1.05),
            (0.125, 0.185, 1.25), (0.115, 0.2, 1.36), (0.095, 0.17, 1.43), (0.065, 0.085, 1.48),
            (0.06, 0.065, 1.51), (0.03, 0.03, 1.51)]  # fmt: skip
    ring = [np.stack([a * np.cos(turn), b * np.sin(turn), np.full(n, z)], 1) for a, b, z in coat]
    skin = np.concatenate(ring)[grid_faces(len(coat), n, True)][:, ::-1]
    neck = [(0, 0, 1.45), (0.005, 0, 1.53), (0.01, 0, 1.58)]
    body = [
        Shape("paint", *weld(skin)),
        limb("skin", neck, [0.055, 0.05, 0.05], 12 if fine else 5),
        ball("skin", (0.015, 0, 1.665), 1, 12 if fine else 5, (0.095, 0.075, 0.12)),
        ball("trim", (-0.012, 0, 1.69), 1, 12 if fine else 5, (0.098, 0.088, 0.12)),
    ]
    if fine:
        for side in (-1, 1):
            body.append(ball("skin", (0.03, side * 0.073, 1.66), 1, 4, (0.016, 0.012, 0.024)))
        body.append(ball("skin", (0.104, 0, 1.66), 1, 4, (0.02, 0.015, 0.023)))
    return body


def person_limbs(stride: float, fine: bool) -> list[Shape]:
    """Arms and legs in the pose of props/pedestrian.ts, but round."""
    made, n = [], 14 if fine else 6
    for side in (-1, 1):
        foot, y = side * stride, side * 0.095
        lift = 0.05 if foot < -0.1 else 0
        leg = [(0, y, 0.9), (foot * 0.25 + 0.02, y, 0.7), (foot * 0.5 + 0.05, y, 0.49),
               (foot * 0.75 + 0.01, y, 0.28), (foot, y, 0.1 + lift)]  # fmt: skip
        made.append(limb("trim", leg, [0.095, 0.085, 0.066, 0.06, 0.055], n))
        shoe = (foot + 0.05, y, 0.045 + lift)
        made.append(ball("tyre", shoe, 1, n // 2, (0.145, 0.052, 0.045)))
        hand, w = -foot * 0.8, side * 0.235
        arm = [(0, side * 0.15, 1.41), (hand * 0.06, side * 0.2, 1.36), (hand * 0.2, w, 1.24),
               (hand * 0.45 - 0.03, side * 0.25, 1.09), (hand, w, 0.88)]  # fmt: skip
        made.append(limb("paint", arm, [0.05, 0.066, 0.06, 0.052, 0.042], n))
        made.append(ball("skin", (hand + 0.01, w, 0.82), 1, n // 2, (0.035, 0.025, 0.055)))
    return made


# ── Assembling a model ───────────────────────────────────────────────────────────────────


class Curve:
    """Bends a whole vehicle at once: bumpers bow in plan view, bonnet and roof are crowned.
    Every primitive goes through it, so lamps and grilles stay where they sit on the body."""

    def __init__(self, body: Shape, axles: list[Axle], kind: str) -> None:
        rings = body.info["rings"]
        x, width = rings[:, 0, 0], np.abs(rings[..., 1]).max(1)
        self.half = float(width.max())
        self.ends = (float(x.min()), float(x.max()))
        self.crown = 0.016
        wanted = {"truck": 0.05, "bus": 0.07, "van": 0.08, "emergency": 0.08}.get(kind, 0.1)
        broad = x[width > 0.75 * self.half]
        # Some sculpts are already rounded in plan view: add only what is missing.
        already = (broad.min() - self.ends[0], self.ends[1] - broad.max())
        self.bow = [max(0.0, wanted - float(a)) / 0.75**3 for a in already]
        mid = (self.ends[0] + self.ends[1]) / 2
        tail = min((a.x for a in axles), default=mid) - 0.25
        nose = max((a.x for a in axles), default=mid) + 0.25
        self.start = (max(tail, self.ends[0] + 0.3), min(nose, self.ends[1] - 0.3))

    def __call__(self, points: np.ndarray) -> np.ndarray:
        x, y, z = points.T.copy()
        off = np.minimum(np.abs(y) / self.half, 1.1)
        back = np.clip((self.start[0] - x) / (self.start[0] - self.ends[0]), 0, 1.05)
        front = np.clip((x - self.start[1]) / (self.ends[1] - self.start[1]), 0, 1.05)
        x += self.bow[0] * back**2 * off**3 - self.bow[1] * front**2 * off**3
        rise = np.clip((z - 0.55) / 0.3, 0, 1)
        return np.stack([x, y, z - self.crown * off**2 * rise], 1)


def tree_of(shapes: list[Shape]) -> BVHTree:
    points = np.concatenate([s.points for s in shapes])
    offsets = np.cumsum([0] + [len(s.points) for s in shapes])
    faces = np.concatenate([s.faces + o for s, o in zip(shapes, offsets, strict=False)])
    return BVHTree.FromPolygons(points.tolist(), faces.tolist())


def build(model: dict, fine: bool, coarse: float) -> tuple[list[Shape], list[list]]:
    """The model's own shapes, and where shared meshes go on it: id, x, y, z, turn about z,
    then the scale along x, y and z."""
    meta = model["meta"]
    vehicle, size = meta["folder"] == "vehicles", max(meta["size"])
    if meta["id"] in WHEELS:
        return wheel(meta["id"], fine), []
    if meta["id"] == BODY:
        return person_body(fine), []
    if meta["id"] in STRIDES:
        return person_limbs(STRIDES[meta["id"]], fine), [[BODY, 0, 0, 0, 0, 1, 1, 1]]
    landmark = size > 30
    shapes = read_model(model)
    tyres = [
        s for s in shapes
        if s.kind == "cylinder" and s.surface == "tyre" and s.info["radii"][0] > 0.15
    ]
    axles = []
    for tyre in tyres:
        x, r = float(tyre.info["top"][0]), tyre.info["radii"][0]
        if all(abs(a.x - x) > 0.05 for a in axles):
            axles.append(Axle(x, r, 0))
    lofts = [s for s in shapes if s.kind == "loft" and s.surface == "paint"]
    body = max(lofts, key=lambda s: np.prod(np.ptp(s.points, axis=0))) if lofts else None
    curve = Curve(body, axles, meta["kind"]) if vehicle and body else None

    def on_wheel(shape: Shape) -> bool:
        """Rims and hubs, which `wheel` replaces."""
        if shape.kind != "cylinder":
            return False
        middle = (shape.info["top"] + shape.info["bottom"]) / 2
        return any(
            np.abs(middle - (t.info["top"] + t.info["bottom"]) / 2)[[0, 2]].max() < 0.02
            and abs(middle[1] - t.info["top"][1]) < 0.2
            and shape.info["radii"][0] < t.info["radii"][0]
            for t in tyres
        )

    places = []
    for tyre in tyres:
        middle = (tyre.info["top"] + tyre.info["bottom"]) / 2
        radius, half = tyre.info["radii"][0], abs(np.ptp([tyre.info["top"][1], tyre.info["bottom"][1]])) / 2
        name = pick_wheel(meta["id"], radius, middle[1])
        wide, deep = radius / WHEELS[name][0], half / WHEELS[name][1]
        turn = math.pi if middle[1] < -0.05 else 0
        spot = curve(middle[None])[0] if curve else middle
        places.append([name, *(round(float(v), 4) for v in (*spot, turn, wide, deep, wide))])

    blobs = [s for s in shapes if s.kind == "sphere" and s.surface == "leaf"]
    made, panels, skins = crown(blobs, fine) if blobs else [], [], []
    for shape in shapes:
        if not fine and np.sort(np.ptp(shape.points, axis=0))[2] < size * 0.015:
            continue  # less than a pixel or two
        if on_wheel(shape) or any(shape is s for s in (*tyres, *blobs)):
            continue
        elif shape.kind == "loft" and not landmark:
            smooth = smooth_loft(shape, axles, fine, 0.12 if vehicle else 0.06, coarse)
            made += smooth
            if vehicle:
                skins.append((shape, smooth[0]))
        elif shape.kind == "box" and not landmark:
            across = np.sort(shape.info["high"] - shape.info["low"])
            if across[1] < 0.06 or not fine:
                bevel = 0.0
            elif shape.surface == "paint" and across[2] < 0.4:
                bevel = 0.35 * across[0]  # mirror housings
            else:
                bevel = 0.02 if vehicle else 0.012
            steps = (0.6 * coarse, 0.24 * coarse, 9.0) if fine else (2.0, 0.6 * coarse, 9.0)
            made.append(smooth_box(shape, bevel, steps if curve else (99.0,) * 3))
        elif shape.kind == "cylinder" and not landmark:
            made.append(smooth_cylinder(shape, fine))
        elif shape.kind == "sphere":
            made.append(ball(shape.surface, shape.info["at"], shape.info["radius"], 10 if fine else 5))
        elif shape.kind == "panel" and curve:
            # Bumpers curve tightly, flanks hardly.
            flank = curve.start[0] < shape.points[:, 0].mean() < curve.start[1]
            step = (0.06 * size if flank else 0.09) if fine else 0.17 * size
            panels.append((cut_panel(shape, step * coarse), not flank))
        else:
            made.append(shape)
    if panels and skins:
        before, after = tree_of([a for a, _ in skins]), tree_of([b for _, b in skins])
        for panel, end in panels:
            follow(panel, before, after, end)
    made += [panel for panel, _ in panels]
    if curve:
        for shape in made:
            shape.points = curve(shape.points)
    return made, places


#: Most triangles a model may have, near and far; vehicles count without their four wheels.
BUDGETS = {
    "vehicles": (14000, 1500), "props": (6000, 800), "landmarks": (2500, 2500),
    "parts": (1700, 200),
}  # fmt: skip


def limit_triangles(meshes: dict[str, Mesh], budget: int, name: str) -> None:
    ordered = sorted(meshes.values(), key=lambda m: len(m["index"]))
    if sum(len(m["index"]) for m in ordered) <= budget * 3:
        return
    parts = [
        {
            "indices": m["index"].tolist(),
            "positions": m["POSITION"].ravel().tolist(),
            "attributes": np.column_stack((m["NORMAL"], m["COLOR_0"])).ravel().tolist(),
        }
        for m in ordered
    ]
    result = subprocess.check_output(
        ["node", Path(__file__).with_name("simplify_models.mjs")],
        input=json.dumps({"budget": budget, "parts": parts}).encode(),
    )
    for mesh, indices in zip(ordered, json.loads(result), strict=True):
        if not indices:
            raise ValueError(f"{name}: simplification removed an entire material")
        used, back = np.unique(indices, return_inverse=True)
        for key in ("POSITION", "NORMAL", "COLOR_0"):
            mesh[key] = mesh[key][used]
        mesh["index"] = back.astype(np.uint32)
    count = sum(len(m["index"]) for m in ordered) // 3
    if count > budget:
        raise ValueError(f"{name}: {count} triangles, budget {budget}")


# ── Shading ──────────────────────────────────────────────────────────────────────────────

#: Rays per vertex for ambient occlusion, spread over the hemisphere (Fibonacci).
RAYS = [
    Vector((math.cos(a) * r, math.sin(a) * r, z))
    for i in range(28)
    for z in [1 - (i + 0.5) / 28]
    for r, a in [(math.sqrt(1 - z * z), i * 2.399963)]
]


def occlusion(
    tree: BVHTree, point: Vector, normal: Vector, reach: float, floor: float = 0.0
) -> float:
    """1 in the open, towards 0 in a crevice. The ground at z = `floor` occludes too."""
    turn = Vector((0, 0, 1)).rotation_difference(normal)
    start = point + normal * 0.004
    open_sky = 0.0
    for ray in RAYS:
        direction = turn @ ray
        distance = tree.ray_cast(start, direction, reach)[3]
        if direction.z < -1e-3:
            ground = max(start.z - floor, 0) / -direction.z
            if ground < reach and (distance is None or ground < distance):
                distance = ground
        open_sky += 1.0 if distance is None else distance / reach
    return 0.35 + 0.65 * open_sky / len(RAYS)


def corner_normals(points: np.ndarray, faces: np.ndarray, limit: float) -> np.ndarray:
    """Normals per corner, weighted by face area, smooth across edges flatter than `limit`."""
    p = points[faces]
    cross = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    area = np.linalg.norm(cross, axis=1)
    unit = cross / np.maximum(area, 1e-12)[:, None]
    vertex, owner = faces.ravel(), np.repeat(np.arange(len(faces)), 3)
    order = np.argsort(vertex, kind="stable")
    starts = np.searchsorted(vertex[order], np.arange(len(points) + 1))
    count = np.diff(starts)[vertex]
    mine = np.repeat(np.arange(len(vertex)), count)
    step = np.arange(len(mine)) - np.repeat(np.cumsum(count) - count, count)
    other = owner[order[starts[vertex[mine]] + step]]
    close = (unit[owner[mine]] * unit[other]).sum(1) > math.cos(limit)
    total = np.zeros((len(vertex), 3))
    np.add.at(total, mine[close], cross[other[close]])
    length = np.linalg.norm(total, axis=1, keepdims=True)
    return np.where(length > 1e-12, total / np.maximum(length, 1e-12), [0, 0, 1])


def part_of(shape: Shape, meta: dict) -> str:
    if shape.surface in ("paint", "glass", "head"):
        return shape.surface
    if shape.surface == "tail" and meta["folder"] == "vehicles":
        # Only lamps at the back: the ambulance also wears red stripes and beacons.
        low, high = shape.points.min(0), shape.points.max(0)
        length, _, height = meta["size"]
        if high[0] < -0.28 * length and high[1] - low[1] < 1.7 and high[2] < 0.93 * height:
            return "tail"
    return "detail"


Mesh = dict[str, np.ndarray]


def finish(job: tuple[dict, bool]) -> tuple[str, dict[str, Mesh], list[list]]:
    model, fine = job
    meta = model["meta"]
    vehicle, size = meta["folder"] != "props", max(meta["size"])
    shapes, places = build(model, fine, 1 if fine else 1.7)
    blockers = [s for s in shapes if s.kind != "leaves"]
    for name, x, y, z, turn, *scale in places:
        if name in WHEELS:
            for shape in wheel(name, False):
                flip = np.array([math.cos(turn), math.cos(turn), 1])
                blockers.append(Shape("tyre", shape.points * scale * flip + [x, y, z], shape.faces))
    if meta["id"] in WHEELS:
        # A wheel is shaded as if it stood in its arch, on the ground.
        radius = WHEELS[meta["id"]][0]
        roof = {"low": np.array([-2, -1, 1.15]) * radius, "high": np.array([2, 0.3, 1.6]) * radius}
        blockers.append(smooth_box(Shape("trim", None, None, "box", roof), 0, (9.0,) * 3))
        ground = -radius
    else:
        ground = 0.0
    tree = tree_of(blockers)
    reach = 1.2 if vehicle else min(size / 4, 6)

    parts: dict[str, list[np.ndarray]] = defaultdict(list)
    for shape in shapes:
        part = part_of(shape, meta)
        color, rough, metal = (0xFFFFFF, 0.4, 0) if part == "paint" else SURFACES[shape.surface]
        if shape.kind == "panel":
            # Sheets have no inside: face them to the more open side.
            face = shape.faces[len(shape.faces) // 2]
            a, b, c = (Vector(shape.points[i]) for i in face)
            normal = (b - a).cross(c - a).normalized()
            middle = (a + b + c) / 3
            if occlusion(tree, middle, -normal, reach) > occlusion(tree, middle, normal, reach):
                shape.faces = shape.faces[:, ::-1]
        if shape.normals is None:
            normals = corner_normals(shape.points, shape.faces, math.radians(38))
        else:
            normals = shape.normals[shape.faces.ravel()]
        corners = shape.points[shape.faces.ravel()]
        rows = np.concatenate([corners, normals], 1).astype(np.float32)
        _, first, back = np.unique(
            np.round(rows, 3), axis=0, return_index=True, return_inverse=True
        )
        light = np.ones(len(first))
        if part not in ("tail", "head"):
            light = np.array([
                occlusion(tree, Vector(corners[i]), Vector(normals[i]), reach, ground) for i in first
            ])
        if shape.tint is not None:
            light = light * shape.tint[shape.faces.ravel()[first]]
        light = np.minimum(light[back], 1.6)
        rgb = np.minimum(linear(color)[None] * light[:, None], 1)
        alpha = np.full((len(rows), 1), rough / 2 + (0.5 if metal else 0))
        parts[part].append(np.concatenate([rows, rgb, alpha], 1).astype(np.float32))

    out = {}
    for part, blocks in parts.items():
        rows, index = np.unique(np.concatenate(blocks), axis=0, return_inverse=True)
        out[part] = {
            "POSITION": rows[:, :3], "NORMAL": rows[:, 3:6], "COLOR_0": rows[:, 6:],
            "index": index.reshape(-1).astype(np.uint32),
        }
    kind = "landmarks" if size > 30 else meta["folder"]
    limit_triangles(out, BUDGETS[kind][0 if fine else 1], meta["id"])
    return meta["id"] if fine else f"{meta['id']}.far", out, places


# ── Buildings ────────────────────────────────────────────────────────────────────────────


class Walls:
    """Faces of one facade style across the whole city, as a single mesh."""

    def __init__(self) -> None:
        self.points: list[tuple[float, float, float]] = []
        self.uvs: list[tuple[float, float]] = []
        self.shade: list[float] = []

    def quad(self, a, b, z0: float, z1: float, u0: float, tint: float, foot: float) -> None:
        u1 = u0 + math.hypot(b[0] - a[0], b[1] - a[1])
        corners = [(a, z0, u0), (b, z0, u1), (b, z1, u1), (a, z0, u0), (b, z1, u1), (a, z1, u0)]
        for (x, y), z, u in corners:
            self.points.append((x, y, z))
            self.uvs.append((u, z))
            self.shade.append(tint * (foot if z == z0 else 1.0))

    def cap(self, ring, z: float, tint: float) -> None:
        body = bmesh.new()
        face = body.faces.new([body.verts.new((x, y, z)) for x, y in ring])
        for triangle in bmesh.ops.triangulate(body, faces=[face])["faces"]:
            corners = [v.co[:] for v in triangle.verts]
            if triangle.normal.z < 0:
                corners.reverse()
            for x, y, _ in corners:
                self.points.append((x, y, z))
                self.uvs.append((x, y))
                self.shade.append(tint)
        body.free()

    def mesh(self) -> Mesh:
        points = np.array(self.points, dtype=np.float32)
        faces = np.arange(len(points)).reshape(-1, 3)
        normals = corner_normals(points.astype(np.float64), faces, 0.1)
        shade = np.repeat(np.array(self.shade)[:, None], 3, axis=1)
        rows = np.concatenate([points, normals, shade, np.array(self.uvs)], 1).astype(np.float32)
        rows, index = np.unique(rows, axis=0, return_inverse=True)
        return {
            "POSITION": rows[:, :3], "NORMAL": rows[:, 3:6],
            "COLOR_0": np.concatenate([rows[:, 6:9], np.ones((len(rows), 1), np.float32)], 1),
            "TEXCOORD_0": rows[:, 9:], "index": index.reshape(-1).astype(np.uint32),
        }


def inset(ring: list, distance: float) -> list | None:
    """The outline moved inwards, or None where the building is too thin for it."""
    out = []
    for i, (x, y) in enumerate(ring):
        (px, py), (nx, ny) = ring[i - 1], ring[(i + 1) % len(ring)]
        a, b = Vector((x - px, y - py)), Vector((nx - x, ny - y))
        if a.length < 1e-3 or b.length < 1e-3:
            return None
        a.normalize()
        b.normalize()
        left = Vector((-a.y - b.y, a.x + b.x))
        scale = left.length_squared / 2
        if scale < 0.15:
            return None
        out.append((x + left.x * distance / scale, y + left.y * distance / scale))
    return out if area(out) > area(ring) * 0.3 else None


def area(ring: list) -> float:
    return 0.5 * sum(
        ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1] for i in range(len(ring))
    )


def finish_city(snapshot: dict, landmarks: set[int]) -> dict[str, Mesh]:
    styles = {name: Walls() for name in ("tower", "office", "shop", "roof")}
    for index, building in enumerate(snapshot["buildings"]):
        if index in landmarks:
            continue
        ring = [tuple(p) for p in building["ring"]]
        if ring[0] == ring[-1]:
            ring.pop()
        if area(ring) < 0:
            ring.reverse()
        if len(ring) < 3 or area(ring) < 12:
            continue
        rng = random.Random(index)
        tint, height = rng.uniform(0.78, 1.0), building["h"]
        style = styles["tower" if height > 45 else "office" if height > 13 else "shop"]
        podium = 5.0 if height > 20 else 0.0

        along = 0.0
        for a, b in zip(ring, ring[1:] + ring[:1], strict=True):
            if podium:
                styles["shop"].quad(a, b, 0, podium, along, tint, 0.6)
            style.quad(a, b, podium, height, along, tint, 0.9 if podium else 0.6)
            along += math.hypot(b[0] - a[0], b[1] - a[1])

        roof = styles["roof"]
        inner = inset(ring, 0.5)
        if not inner:
            roof.cap(ring, height, tint * 0.8)
            continue
        # Parapet: a rim round a sunken roof, with a plant room on the larger ones.
        deck = height - 1.1
        for i in range(len(ring)):
            j = (i + 1) % len(ring)
            roof.quad(inner[j], inner[i], deck, height, 0, tint, 0.7)
            for x, y in (ring[i], ring[j], inner[j], ring[i], inner[j], inner[i]):
                roof.points.append((x, y, height))
                roof.uvs.append((x, y))
                roof.shade.append(tint)
        roof.cap(inner, deck, tint * 0.72)
        core = inset(ring, min(0.28 * math.sqrt(area(ring)), 14))
        if core and area(core) > 25 and height > 13:
            top = deck + rng.uniform(3, 5)
            for a, b in zip(core, core[1:] + core[:1], strict=True):
                roof.quad(a, b, deck, top, 0, tint * 0.95, 0.75)
            roof.cap(core, top, tint * 0.85)
    return {name: walls.mesh() for name, walls in styles.items() if walls.points}


# ── Writing ──────────────────────────────────────────────────────────────────────────────


def export(path: Path, meshes: dict[str, Mesh]) -> None:
    """A plain GLB of named meshes, then the same file packed by gltfpack."""
    blob, views, accessors, primitives, nodes = bytearray(), [], [], [], []
    known: dict[bytes, int] = {}
    for label, mesh in meshes.items():
        # Identical meshes are stored once, and named by several nodes.
        content = b"".join(data.tobytes() for data in mesh.values())
        nodes.append({"name": label, "mesh": known.setdefault(content, len(primitives))})
        if nodes[-1]["mesh"] < len(primitives):
            continue
        slots = {}
        for name, data in mesh.items():
            is_index = name == "index"
            views.append({
                "buffer": 0, "byteOffset": len(blob), "byteLength": data.nbytes,
                "target": 34963 if is_index else 34962,
            })
            accessor = {
                "bufferView": len(views) - 1, "componentType": 5125 if is_index else 5126,
                "count": len(data), "type": "SCALAR" if is_index else f"VEC{data.shape[1]}",
            }
            if name == "POSITION":
                accessor |= {"min": data.min(0).tolist(), "max": data.max(0).tolist()}
            slots[name] = len(accessors)
            accessors.append(accessor)
            blob += data.tobytes()
        index = slots.pop("index")
        primitives.append({"attributes": slots, "indices": index})
    document = json.dumps({
        "asset": {"version": "2.0"}, "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes, "meshes": [{"primitives": [p]} for p in primitives],
        "buffers": [{"byteLength": len(blob)}], "bufferViews": views, "accessors": accessors,
    }).encode()
    document += b" " * (-len(document) % 4)
    raw = path.with_suffix(".raw.glb")
    raw.write_bytes(
        b"".join([
            b"glTF", (2).to_bytes(4, "little"),
            (28 + len(document) + len(blob)).to_bytes(4, "little"),
            len(document).to_bytes(4, "little"), b"JSON", document,
            len(blob).to_bytes(4, "little"), b"BIN\0", blob,
        ])
    )
    # Float positions stay in metres; colours get 12 bits because black trim is dark.
    subprocess.run(
        ["npx", "--yes", "gltfpack@1.3", "-i", raw, "-o", path, "-cc", "-kn", "-kv",
         "-vpf", "-vp", "15", "-vn", "10", "-vc", "12", "-vtf"],
        check=True, stdout=subprocess.DEVNULL,
    )  # fmt: skip
    raw.unlink()
    count = sum(accessors[p["indices"]]["count"] for p in primitives) // 3
    size = path.stat().st_size // 1024
    print(f"{path.name}: {len(primitives)} meshes, {count} triangles, {size} KB")


def main() -> None:
    source, wanted = Path(sys.argv[1]), set(sys.argv[2:])
    models = json.loads(source.read_text())
    if wanted:
        models = [m for m in models if m["meta"]["id"] in wanted]
    shared = [(name, [2 * r, 2 * half, 2 * r]) for name, (r, half, _) in WHEELS.items()]
    shared.append((BODY, [0.26, 0.4, 1.81]))
    models += [{"meta": {"id": n, "folder": "parts", "size": size}} for n, size in shared]
    out = source.parent if wanted else OUT
    out.mkdir(parents=True, exist_ok=True)

    meshes: dict[str, Mesh] = {}
    with get_context("fork").Pool(8) as pool:
        jobs = [(model, fine) for model in models for fine in (True, False)]
        for (model, _), (name, parts, places) in zip(jobs, pool.imap(finish, jobs), strict=True):
            if places:
                model["meta"]["parts"] = places
            count = sum(len(p["index"]) for p in parts.values()) // 3
            print(f"{name}: {count}", flush=True)
            meshes |= {f"{name}.{part}": mesh for part, mesh in parts.items()}
    export(out / "models.glb", meshes)
    meta = json.dumps([m["meta"] for m in models], ensure_ascii=False, separators=(",", ":"))
    (out / "models.json").write_text(meta)
    if wanted:
        return

    for path in sorted(DRIVES.glob("*.json.gz")):
        snapshot = json.loads(gzip.decompress(path.read_bytes()))
        if not snapshot["buildings"]:
            continue
        landmarks = {i for mark in snapshot["landmarks"] for i in mark["buildings"]}
        export(OUT / f"{snapshot['id']}-city.glb", finish_city(snapshot, landmarks))


if __name__ == "__main__":
    main()
