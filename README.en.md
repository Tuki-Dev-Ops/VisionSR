<h1 align="center">VisionSR</h1>

<p align="center">
  <a href="README.md">한국어</a> ·
  <b>English</b> ·
  <a href="README.zh.md">中文</a> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  Real drives on Korean roads, replayed in 3D with what a self-driving system makes of them
</p>

<p align="center">
  <a href="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/ci.yml"><img src="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/security.yml"><img src="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/security.yml/badge.svg" alt="Security"></a>
  <img src="https://img.shields.io/badge/license-Apache--2.0-green" alt="License: Apache-2.0">
</p>

> In development. The data, API and algorithms work. The 3D view is moving to a new
> structure, so the main view shows a placeholder for now.

## Drives

| Drive | Recorded by | Length |
|---|---|---|
| Teheran-ro, Seoul | 10 Hz GPS | 914 m, 137 s |
| Sapyeong-daero, Seoul | 10 Hz GPS | 665 m, 178 s |
| Bugwon-ro, Wonju | Dashcam video | 839 m, 97 s |

## What is measured and what is computed

| | Where it comes from |
|---|---|
| Route and speed, Seoul | Recorded: public GPS traces on OpenStreetMap |
| Speed, Wonju | Estimated from motion in the video, fitted to known junctions |
| Other cars, Wonju | Detected in the video with YOLOX; models identified by eye |
| Buildings, roads, crossings, signal positions | OpenStreetMap |
| Lane count | OpenStreetMap tags, or a default per drive |
| Signal colour | Inferred from when the recorded car stood still |
| Other cars and parked cars, Seoul | Simulated |
| LiDAR | Simulated; recognition and SLAM see nothing but those scans |
| Weather, traffic, incidents, car parks, air quality | Live public data |

## Algorithms

- **SLAM** corrects the position from LiDAR returns off building walls. Position error
  (RMSE) is 2.0 m on Teheran-ro and 2.6 m on Sapyeong-daero, against 17.0 m and 12.3 m for
  odometry alone.
- **Recognition and tracking** clusters LiDAR points into vehicles and people and follows
  them with a Kalman filter. On a test street, precision is 0.99 and recall 0.87; most
  misses are cars hidden behind another.
- **Path and collision prediction** draws where the current steering leads, the point of
  impact and the time to it.
- **Lane change assessment** checks the gaps and closing speeds in the next lane.
- **Parking** finds free spaces and plans the way in with Reeds-Shepp curves.

## Run

```bash
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -e ".[api,dev]"
uvicorn backend.app.main:app --port 8000          # API, http://127.0.0.1:8000/docs
cd frontend && npm install && npm run dev         # UI, http://localhost:3000
```

No API key is needed. To connect KMA weather, traffic signals, buses, ITS and NVIDIA, copy
`.env.example` to `.env` and add keys; the file says where to get each.

Tests:

```bash
pytest && ruff check . && mypy ai/visionsr backend
cd frontend && npm test && npm run lint && npm run build
```

The desktop app starts with `cd desktop && npm install && npm start`.

## Layout

```
ai/visionsr/driving/    replay, SLAM, NVIDIA calls
ai/configs/driving/     recorded drives
backend/app/            FastAPI: drives, live data, NVIDIA
frontend/lib/driving/   3D scene, LiDAR, recognition, planning, parking
desktop/                Electron shell
scripts/                build drives, footage, 3D models and textures
```

## Credits and licence

The code is Apache-2.0. Map and GPS data © OpenStreetMap contributors,
[ODbL](https://www.openstreetmap.org/copyright). Wonju video by Choi Kwang-mo,
[Wikimedia Commons](https://commons.wikimedia.org/wiki/File:2020-04-16_원주시_도로주행.webm)
(CC0). Textures and skies from [Poly Haven](https://polyhaven.com) (CC0). Vehicle detection
by [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) (Apache-2.0).
