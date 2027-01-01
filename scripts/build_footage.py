"""Turn a dashcam video into road users on the map.

    python scripts/build_footage.py clip.webm yolox_s.onnx

* clip.webm: https://commons.wikimedia.org/wiki/File:2020-04-16_원주시_도로주행.webm
  by Choi Kwang-mo, CC0. A drive down Bugwon-ro in Wonju, published at five times speed.
* ffmpeg on the path (or named by $FFMPEG), with libvpx-vp9.
* yolox_s.onnx: from the YOLOX 0.1.1rc0 release, Apache-2.0.

Three things come out of the picture: who is around the car (YOLOX boxes, put on the ground
plane and followed from frame to frame), how fast the car goes relative to itself (how
quickly the scene expands), and a small copy of the clip with number plates blurred.
Neither step knows where the road is; ``build_drives.py`` pins the result to the map.

Distances come from one camera with a calibration read off lane markings, so they are
good to about a metre nearby and to a car's length at 40 m.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import onnxruntime as ort

REPO_ROOT = Path(__file__).resolve().parents[1]
NAME = "wonju-bugwon-ro"
OUT = REPO_ROOT / "ai" / "configs" / "driving" / "footage" / f"{NAME}.json"
#: Track number to nearest sculpted model and paint, judged by eye from the picture. Tracks
#: left out are not road users (awnings, sheds). Look again if the detections change.
MODELS = OUT.with_suffix(".models.json")
VIDEO = REPO_ROOT / "frontend" / "public" / "driving" / f"{NAME}.webm"
CACHE = REPO_ROOT / "outputs" / f"{NAME}-boxes.json"

FIRST, LAST = 2482, 2950  # frames of the published clip
HZ = 24 / 5  # frames per real second

#: Pinhole-ish calibration at 1920 px: vanishing point, focal length across, and focal
#: length down times camera height, from lane widths and the 8 m dash period.
VX, VY, FX, DROP = 966, 642, 690, 700
CAMERA_AHEAD_M = 0.6  # of the car's centre

MIDDLE = (480, 420, 1440, 900)  # the part of the picture searched twice, at full resolution

CLASSES = {0: "person", 1: "bicycle", 2: "car", 3: "scooter", 5: "bus", 7: "truck"}
WIDTH = {"car": 1.85, "truck": 2.0, "bus": 2.5}
LENGTH = {"car": 4.7, "truck": 5.4, "bus": 11.0, "person": 0.5, "bicycle": 1.8, "scooter": 1.9}

Box = tuple[float, float, float, float, float, int]


class Detector:
    def __init__(self, weights: str) -> None:
        options = ort.SessionOptions()
        options.intra_op_num_threads = 4
        self.session = ort.InferenceSession(weights, options, providers=["CPUExecutionProvider"])
        cells, strides = [], []
        for stride in (8, 16, 32):
            n = 640 // stride
            y, x = np.mgrid[:n, :n]
            cells.append(np.stack([x, y], 2).reshape(-1, 2))
            strides.append(np.full((n * n, 1), stride))
        self.cells, self.strides = np.concatenate(cells), np.concatenate(strides)

    def __call__(self, frame: np.ndarray) -> list[Box]:
        # The whole road, then the middle again at full resolution for distant cars.
        found = self._crop(frame, 0, 60, 1920, 960) + self._crop(frame, *MIDDLE)
        kept: list[Box] = []
        for box in sorted(found, key=lambda b: -b[4]):
            if all(overlap(box, other) < 0.5 for other in kept):
                kept.append(box)
        return kept

    def _crop(self, frame: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> list[Box]:
        image = frame[y0:y1, x0:x1]
        scale = 640 / max(image.shape[:2])
        image = cv2.resize(image, None, fx=scale, fy=scale)
        canvas = np.full((640, 640, 3), 114, np.float32)
        canvas[: image.shape[0], : image.shape[1]] = image
        name = self.session.get_inputs()[0].name
        out = self.session.run(None, {name: canvas.transpose(2, 0, 1)[None]})[0][0]
        centre = (out[:, :2] + self.cells) * self.strides
        size = np.exp(out[:, 2:4]) * self.strides
        score = out[:, 5:] * out[:, 4:5]
        boxes: list[Box] = []
        for kind in CLASSES:
            for i in np.flatnonzero(score[:, kind] > 0.3):
                (cx, cy), (w, h) = centre[i] / scale, size[i] / scale
                left, top = float(cx - w / 2 + x0), float(cy - h / 2 + y0)
                right, bottom = float(cx + w / 2 + x0), float(cy + h / 2 + y0)
                boxes.append((left, top, right, bottom, float(score[i, kind]), kind))
        return boxes


def overlap(a: Box, b: Box) -> float:
    """Intersection over union, or 1 when one box sits inside the other."""
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    area = [(x[2] - x[0]) * (x[3] - x[1]) for x in (a, b)]
    return 1.0 if w * h > 0.85 * min(area) else w * h / (sum(area) - w * h)


def on_ground(box: Box) -> tuple[float, float] | None:
    """(metres ahead of the car's centre, metres to its right) of a road user's centre."""
    x0, _, x1, y1, _, code = box
    kind = CLASSES[code]
    drop = y1 - VY
    if drop > 30:
        z = DROP / drop
    elif kind in WIDTH and x1 - x0 > 12:
        z = FX * WIDTH[kind] / (x1 - x0)
    else:
        return None
    if z > 75:
        return None
    half = WIDTH.get(kind, 0.6) / 2
    if x0 < 12:  # cut by the edge of the picture: only the inner side is known
        right = (x1 - VX) / FX * z - half
    elif x1 > 1908:
        right = (x0 - VX) / FX * z + half
    else:
        right = ((x0 + x1) / 2 - VX) / FX * z
    return z + CAMERA_AHEAD_M + LENGTH[kind] / 2, right


@dataclass
class Track:
    frames: list[int]
    ahead: list[float]
    right: list[float]
    kinds: Counter[str]

    def guess(self, frame: int) -> tuple[float, float]:
        if len(self.frames) < 2:
            return self.ahead[-1], self.right[-1]
        n = min(len(self.frames), 4)
        span = self.frames[-1] - self.frames[-n]
        step = frame - self.frames[-1]
        return (
            self.ahead[-1] + (self.ahead[-1] - self.ahead[-n]) / span * step,
            self.right[-1] + (self.right[-1] - self.right[-n]) / span * step,
        )


def follow(boxes: dict[int, list[Box]]) -> list[Track]:
    done: list[Track] = []
    live: list[Track] = []
    for frame, found in boxes.items():
        seen = [(b, p) for b in found if (p := on_ground(b)) and abs(p[1]) < 22]
        pairs = []
        for i, track in enumerate(live):
            ahead, right = track.guess(frame)
            for k, (_, (a, r)) in enumerate(seen):
                # Depth is the uncertain axis, and more so with distance.
                cost = abs(a - ahead) / (2.5 + 0.12 * a) + abs(r - right) / 1.6
                if cost < 1.6:
                    pairs.append((cost, i, k))
        used_tracks: set[int] = set()
        used_boxes: set[int] = set()
        for _, i, k in sorted(pairs):
            if i in used_tracks or k in used_boxes:
                continue
            used_tracks.add(i)
            used_boxes.add(k)
            extend(live[i], frame, *seen[k])
        for k, (box, place) in enumerate(seen):
            if k not in used_boxes:
                track = Track([], [], [], Counter())
                extend(track, frame, box, place)
                live.append(track)
        done += [t for t in live if frame - t.frames[-1] >= 5]
        live = [t for t in live if frame - t.frames[-1] < 5]
    return [t for t in done + live if len(t.frames) >= 5]


def extend(track: Track, frame: int, box: Box, place: tuple[float, float]) -> None:
    track.frames.append(frame)
    track.ahead.append(place[0])
    track.right.append(place[1])
    track.kinds[CLASSES[box[5]]] += 1


def smooth(values: np.ndarray, reach: int = 3) -> np.ndarray:
    kernel = np.hanning(2 * reach + 3)[1:-1]
    padded = np.pad(values, reach, mode="edge")
    return np.convolve(padded, kernel / kernel.sum(), mode="valid")


def expansion(before: np.ndarray, after: np.ndarray, boxes: list[Box]) -> float:
    """How fast the still world grows out of the vanishing point: proportional to speed."""
    mask = np.zeros_like(before)
    mask[430:800] = 255
    mask[VY - 25 : VY + 25, VX - 60 : VX + 60] = 0
    for x0, y0, x1, y1, *_ in boxes:
        mask[int(max(y0 - 8, 0)) : int(y1 + 8), int(max(x0 - 8, 0)) : int(x1 + 8)] = 0
    corners = cv2.goodFeaturesToTrack(before, 400, 0.01, 12, mask=mask)
    if corners is None:
        return 0.0
    moved, ok, _ = cv2.calcOpticalFlowPyrLK(
        before, after, corners, None, winSize=(31, 31), maxLevel=4
    )
    a, b = corners[ok[:, 0] == 1][:, 0], moved[ok[:, 0] == 1][:, 0]
    if len(a) < 20:
        return 0.0
    arm = a - (VX, VY)
    reach = np.linalg.norm(arm, axis=1)
    radial = ((b - a) * arm).sum(1) / np.maximum(reach, 1)
    return max(float(np.median(radial / np.maximum(reach, 40))), 0.0)


def posts(frame: np.ndarray, boxes: list[Box]) -> list[tuple[float, float]]:
    """Orange delineator posts and cones: (metres ahead, metres right)."""
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    mask = cv2.inRange(hsv, (0, 95, 95), (11, 255, 255))
    mask[:690] = 0
    mask[860:] = 0
    for x0, y0, x1, y1, *_ in boxes:
        mask[int(max(y0 - 4, 0)) : int(y1 + 4), int(max(x0 - 4, 0)) : int(x1 + 4)] = 0
    count, _, stats, _ = cv2.connectedComponentsWithStats(mask)
    found = []
    for x, y, w, h, size in stats[1:count]:
        if h > 14 and 1.6 < h / w < 12 and size > 0.4 * w * h:
            z = DROP / (y + h - VY)
            tall = h * z / (DROP / 1.2)  # in metres, for a camera 1.2 m up
            if 0.35 < tall < 1.3:
                found.append((z + CAMERA_AHEAD_M, (x + w / 2 - VX) / FX * z))
    return found


def redact(frame: np.ndarray, boxes: list[Box]) -> np.ndarray:
    """Blur what could identify someone: plates, faces and the sticker on the windscreen.

    A plate can sit anywhere across the lower part of a vehicle seen at an angle, so all of
    that part goes. `boxes` should include the neighbouring frames, for when one is missed.
    """
    frame = frame.copy()
    regions: list[tuple[float, float, float, float]] = [(1690, 820, 1860, 1000)]
    for x0, y0, x1, y1, _, kind in boxes:
        w, h = x1 - x0, y1 - y0
        # Cut off by the edge of the second search: the vehicle goes on, by an unknown amount.
        if abs(x0 - MIDDLE[0]) < 6:
            x0 -= max(w, h * 1.5)
        if abs(x1 - MIDDLE[2]) < 6:
            x1 += max(w, h * 1.5)
        if abs(y1 - MIDDLE[3]) < 6:
            y1 += h * 0.5
        if kind == 0:
            regions.append((x0 - w * 0.1, y0 - h * 0.05, x1 + w * 0.1, y0 + h * 0.35))
        elif w > 25:
            regions.append((x0 - w * 0.08, y0 + h * 0.38, x1 + w * 0.08, y1 + h * 0.03))
    for region in regions:
        x0, y0, x1, y1 = (int(max(v, 0)) for v in region)
        patch = frame[y0:y1, x0:x1]
        if min(patch.shape[:2]) > 2:
            across, down = patch.shape[1], patch.shape[0]
            small = cv2.resize(
                patch, (max(across // 22, 1), max(down // 22, 1)), interpolation=cv2.INTER_AREA
            )
            frame[y0:y1, x0:x1] = cv2.resize(small, (across, down))
    return frame


def frames_of(clip: str) -> Iterator[tuple[int, np.ndarray]]:
    capture = cv2.VideoCapture(clip)
    capture.set(cv2.CAP_PROP_POS_FRAMES, FIRST)
    for index in range(FIRST, LAST):
        ok, frame = capture.read()
        if not ok:
            raise SystemExit(f"the clip ends at frame {index}")
        yield index, frame


def main() -> None:
    clip, weights = sys.argv[1:3]
    if CACHE.exists():
        cached = json.loads(CACHE.read_text())
        boxes = {int(k): [tuple(b) for b in v] for k, v in cached.items()}
    else:
        detector = Detector(weights)
        boxes = {index: detector(frame) for index, frame in frames_of(clip)}
        CACHE.parent.mkdir(exist_ok=True)
        CACHE.write_text(json.dumps(boxes))
    followed = follow(boxes)
    models = json.loads(MODELS.read_text())

    VIDEO.parent.mkdir(parents=True, exist_ok=True)
    encoder = subprocess.Popen(
        [
            *(os.environ.get("FFMPEG", "ffmpeg"), "-y", "-loglevel", "error"),
            *("-f", "image2pipe", "-c:v", "mjpeg", "-r", str(HZ), "-i", "pipe:0"),
            *(
                "-c:v",
                "libvpx-vp9",
                "-b:v",
                "300k",
                "-g",
                "24",
                "-deadline",
                "realtime",
                "-cpu-used",
                "6",
                str(VIDEO),
            ),
        ],
        stdin=subprocess.PIPE,
    )
    assert encoder.stdin is not None
    growth: list[float] = []
    orange: list[dict[str, float]] = []
    previous = None
    for index, frame in frames_of(clip):
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        if previous is not None:
            growth.append(expansion(previous, gray, boxes[index - 1]))
        previous = gray
        orange += [
            {"t": round((index - FIRST) / HZ, 2), "ahead": round(z, 1), "right": round(x, 1)}
            for z, x in posts(frame, boxes[index])
        ]
        near = [box for i in range(index - 2, index + 3) for box in boxes.get(i, [])]
        small = cv2.resize(redact(frame, near), (854, 480), interpolation=cv2.INTER_AREA)
        encoder.stdin.write(cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 92])[1])
    encoder.stdin.close()
    if encoder.wait():
        raise SystemExit("the video could not be encoded")

    # Sudden cuts and mismatches give single wild values; a car cannot do that.
    speed = np.array([*growth, growth[-1]])
    speed = np.array([np.median(speed[max(i - 2, 0) : i + 3]) for i in range(len(speed))])
    speed[speed < 0.004] = 0

    tracks: list[dict[str, Any]] = []
    for i, track in enumerate(followed):
        if str(i) not in models:
            continue
        frames = np.arange(track.frames[0], track.frames[-1] + 1)
        tracks.append(
            {
                "kind": track.kinds.most_common(1)[0][0],
                "model": models[str(i)][0],
                "color": models[str(i)][1],
                "start": int(frames[0] - FIRST),
                "ahead": np.round(smooth(np.interp(frames, track.frames, track.ahead)), 1).tolist(),
                "right": np.round(
                    smooth(np.interp(frames, track.frames, track.right), 4), 1
                ).tolist(),
            }
        )

    OUT.parent.mkdir(exist_ok=True)
    result = {
        "source": "https://commons.wikimedia.org/wiki/File:2020-04-16_원주시_도로주행.webm",
        "recorded_at": "2020-04-16T18:24:27+09:00",
        "video": f"/driving/{NAME}.webm",
        "hz": HZ,
        "relative_speed": np.round(speed, 4).tolist(),
        "tracks": tracks,
        "fixed": orange,
    }
    OUT.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(
        f"{len(tracks)} road users, {len(orange)} post sightings, "
        f"{VIDEO.stat().st_size // 1024} KB of video"
    )


if __name__ == "__main__":
    main()
