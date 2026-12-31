"""Textures and HDRIs for the road scene, written to frontend/public/driving/textures.

    .venv/bin/python scripts/build_textures.py

Ground surfaces and skies are downloaded from Poly Haven (https://polyhaven.com). Each
asset page was checked and is CC0 (public domain, credit not required):

    asphalt_04          Jenelle van Heerden (processing), Sergej Majboroda (photography)
    concrete_pavers     Amal Kumar
    concrete_wall_008   Dario Barresi (processing), Charlotte Baglioni (photography)
    grass_ground        Charlotte Baglioni
    hansaplatz          Greg Zaal          (night.hdr)
    urban_street_04     Andreas Mischok    (day.hdr)

The three facades are drawn here from random rectangles: no photographs, brands or text.
materials.ts holds the matching tile sizes in metres.
"""

from __future__ import annotations

import tempfile
import urllib.request
from pathlib import Path

import cv2
import numpy as np

OUT = Path(__file__).resolve().parent.parent / "frontend/public/driving/textures"
CACHE = Path(tempfile.gettempdir()) / "visionsr-textures"  # downloads, safe to delete
AGENT = {"User-Agent": "asset-fetch/1.0"}

SURFACES = {
    "asphalt": "asphalt_04",
    "pavement": "concrete_pavers",
    "concrete": "concrete_wall_008",
    "ground": "grass_ground",
}
SKIES = {"night": "hansaplatz", "day": "urban_street_04"}

# Light colours of lit rooms and shops, RGB.
LIGHTS = [(255, 190, 115), (255, 214, 160), (255, 236, 205), (225, 238, 255), (185, 212, 255)]


def fetch(url: str) -> bytes:
    cached = CACHE / url.rsplit("/", 1)[1]
    if not cached.exists():
        with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as r:
            cached.write_bytes(r.read())
    return cached.read_bytes()


def save(name: str, rgb: np.ndarray, quality: int = 80) -> None:
    bgr = cv2.cvtColor(np.clip(rgb, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR)
    assert cv2.imwrite(str(OUT / f"{name}.webp"), bgr, [cv2.IMWRITE_WEBP_QUALITY, quality])


def surfaces() -> None:
    base = "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k"
    for name, asset in SURFACES.items():
        for kind, source, quality in (("color", "diff", 78), ("normal", "nor_gl", 75), ("orm", "arm", 72)):
            data = np.frombuffer(fetch(f"{base}/{asset}/{asset}_{source}_1k.jpg"), np.uint8)
            image = cv2.imdecode(data, cv2.IMREAD_COLOR_RGB)
            assert image is not None
            save(f"{name}_{kind}", image, quality)
    for name, asset in SKIES.items():
        url = f"https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/{asset}_1k.hdr"
        (OUT / f"{name}.hdr").write_bytes(fetch(url))


class Facade:
    """One tiling piece of wall: colour, height (for the normal map), ORM and night light."""

    def __init__(self, width: float, height: float, px: int, py: int, wall, rough: float, seed: int):
        self.rng = np.random.default_rng(seed)
        self.sx, self.sy = px / width, py / height
        self.color = np.zeros((py, px, 3), np.float32) + wall
        self.color += cv2.resize(self.rng.normal(0, 4, (py // 4, px // 4)).astype(np.float32), (px, py))[..., None]
        self.height = np.zeros((py, px), np.float32)
        self.orm = np.zeros((py, px, 3), np.float32) + np.array([255, rough * 255, 0], np.float32)
        self.light = np.zeros((py, px, 3), np.float32)

    def area(self, x0: float, y0: float, x1: float, y1: float) -> tuple[slice, slice]:
        """Pixels of a rectangle given in metres, y measured up from the foot of the tile."""
        rows = self.color.shape[0]
        return (
            slice(rows - round(y1 * self.sy), rows - round(y0 * self.sy)),
            slice(round(x0 * self.sx), round(x1 * self.sx)),
        )

    def rect(self, box, color, depth: float, rough: float, metal: float = 0.0, ao: float = 1.0):
        at = self.area(*box)
        self.color[at] = color
        self.height[at] = depth
        self.orm[at] = (ao * 255, rough * 255, metal * 255)

    def lamp(self, box, color, level: float) -> None:
        """A lit room: brightest under the ceiling, with a little furniture-like shadow."""
        at = self.area(*box)
        rows, cols = self.light[at].shape[:2]
        fade = np.linspace(1.0, 0.55, rows)[:, None, None]
        blocks = cv2.resize(self.rng.uniform(0.7, 1.0, (3, 4)).astype(np.float32), (cols, rows))
        self.light[at] = np.array(color) * level * fade * blocks[..., None]

    def room(self, box, chance: float) -> None:
        if self.rng.random() < chance:
            self.lamp(box, LIGHTS[self.rng.integers(len(LIGHTS))], self.rng.uniform(0.45, 1.0))

    def write(self, name: str, relief: float) -> None:
        h = cv2.GaussianBlur(self.height, (3, 3), 0) * relief
        # OpenGL convention: green points to the top of the image (rows grow downwards).
        dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * self.sx / 2
        down = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * self.sy / 2
        normal = np.dstack((-dx, down, np.ones_like(h)))
        normal /= np.linalg.norm(normal, axis=2, keepdims=True)
        save(f"{name}_color", self.color, 85)
        save(f"{name}_normal", normal * 127.5 + 127.5, 85)
        save(f"{name}_orm", self.orm, 85)
        save(f"{name}_emissive", self.light, 85)


def tower() -> None:
    """Curtain wall, 12 x 13.6 m: 8 bays of 1.5 m by 4 floors of 3.4 m."""
    f = Facade(12, 13.6, 512, 576, (84, 98, 112), 0.35, 1)
    for floor in range(4):
        y = floor * 3.4
        f.rect((0, y, 12, y + 0.8), (52, 60, 70), 0.02, 0.25, 0.5)  # spandrel
        for bay in range(8):
            x = bay * 1.5
            shade = f.rng.uniform(-8, 8)
            glass = (x + 0.04, y + 0.86, x + 1.46, y + 3.34)
            f.rect(glass, np.array((96, 122, 146)) + shade, -0.02, 0.07, 0.6)
            f.room(glass, 0.4)
            f.rect((x, y, x + 0.06, y + 3.4), (150, 156, 162), 0.05, 0.35, 0.9)  # mullion
        f.rect((0, y + 0.8, 12, y + 0.86), (150, 156, 162), 0.05, 0.35, 0.9)  # transom
    f.write("tower", 1.0)


def office() -> None:
    """Punched windows, 12 x 13.6 m: 4 bays of 3 m by 4 floors of 3.4 m."""
    f = Facade(12, 13.6, 512, 576, (178, 170, 156), 0.85, 2)
    for floor in range(4):
        y = floor * 3.4
        f.rect((0, y, 12, y + 0.14), (148, 142, 132), 0.04, 0.8)  # floor line
        for bay in range(4):
            x = bay * 3.0
            f.rect((x + 0.3, y + 0.9, x + 2.7, y + 2.8), (70, 72, 76), -0.1, 0.5, 0.6, 0.6)  # frame
            chance = f.rng.uniform(0.2, 0.6)
            for pane in (0, 1):
                glass = (x + 0.38 + pane * 1.14, y + 0.98, x + 1.48 + pane * 1.14, y + 2.72)
                f.rect(glass, (58, 70, 84), -0.14, 0.1, 0.55)
                f.room(glass, chance)
            f.rect((x + 0.2, y + 0.78, x + 2.8, y + 0.9), (196, 190, 178), 0.08, 0.7)  # sill
    f.write("office", 1.0)


def shop() -> None:
    """Ground floor, 12 x 5 m: 4 shops of 3 m, each with a door, display glass and a sign band."""
    f = Facade(12, 5, 768, 320, (116, 110, 102), 0.8, 3)
    signs = [(235, 235, 228), (38, 92, 160), (188, 58, 46), (34, 120, 84), (226, 170, 40), (50, 50, 56)]
    for unit in range(4):
        x = unit * 3.0
        sign = signs[f.rng.integers(len(signs))]
        f.rect((x + 0.14, 3.2, x + 2.86, 4.0), sign, 0.12, 0.45)
        f.lamp((x + 0.14, 3.2, x + 2.86, 4.0), sign, 0.75)
        cursor = x + 0.55  # plain blocks where lettering would be: deliberately unreadable
        for _ in range(f.rng.integers(3, 7)):
            wide = f.rng.uniform(0.12, 0.3)
            ink = (40, 40, 44) if sum(sign) > 450 else (240, 240, 232)
            f.rect((cursor, 3.42, cursor + wide, 3.78), ink, 0.13, 0.45)
            f.lamp((cursor, 3.42, cursor + wide, 3.78), ink, 0.8)
            cursor += wide + 0.09
        f.rect((x + 0.14, 2.95, x + 2.86, 3.12), (60, 60, 64), 0.3, 0.6, 0.4)  # canopy
        f.rect((x + 0.18, 0.15, x + 2.82, 2.9), (52, 54, 58), -0.1, 0.4, 0.8, 0.7)  # frame
        warmth = LIGHTS[f.rng.integers(len(LIGHTS))]
        level = f.rng.uniform(0.55, 0.9) if f.rng.random() < 0.8 else 0.0
        door = f.rng.integers(3)
        for pane in range(3):
            left = x + 0.26 + pane * 0.85
            glass = (left, 0.22 if pane == door else 0.55, left + 0.78, 2.82)
            f.rect(glass, (64, 76, 88), -0.14, 0.08, 0.5, 0.85)
            f.lamp(glass, warmth, level)
        f.rect((x, 0, x + 0.12, 5), (158, 150, 138), 0.16, 0.8)  # pier between shops
    f.rect((0, 4.45, 12, 5), (150, 144, 134), 0.08, 0.8)  # cornice
    for unit in range(8):
        f.rect((unit * 1.5 + 0.25, 4.1, unit * 1.5 + 1.25, 4.38), (60, 70, 82), -0.05, 0.15, 0.5)
    f.write("shop", 1.0)


CREDITS = """All downloaded assets are CC0 1.0, from https://polyhaven.com
asphalt_*    asphalt_04          Jenelle van Heerden, Sergej Majboroda
pavement_*   concrete_pavers     Amal Kumar
concrete_*   concrete_wall_008   Dario Barresi, Charlotte Baglioni
ground_*     grass_ground        Charlotte Baglioni
night.hdr    hansaplatz          Greg Zaal
day.hdr      urban_street_04     Andreas Mischok
tower_*, office_*, shop_*: generated by scripts/build_textures.py
"""


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    surfaces()
    tower()
    office()
    shop()
    (OUT / "CREDITS.txt").write_text(CREDITS)
    files = list(OUT.iterdir())
    total = sum(p.stat().st_size for p in files)
    print(f"{len(files)} files, {total / 1e6:.2f} MB in {OUT}")
    assert len(files) == len(SURFACES) * 3 + len(SKIES) + 3 * 4 + 1
    assert total < 7e6, "texture budget exceeded"


if __name__ == "__main__":
    main()
