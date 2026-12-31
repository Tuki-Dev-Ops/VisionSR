<h1 align="center">VisionSR</h1>

<p align="center">
  <a href="README.md">한국어</a> ·
  <a href="README.en.md">English</a> ·
  <b>中文</b> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  以 3D 回放韩国道路上的真实行车记录，并展示自动驾驶算法的判断
</p>

<p align="center">
  <a href="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/ci.yml"><img src="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/security.yml"><img src="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/security.yml/badge.svg" alt="Security"></a>
  <img src="https://img.shields.io/badge/license-Apache--2.0-green" alt="License: Apache-2.0">
</p>

> 开发中。数据、API 与算法均可运行；3D 画面正在迁移到新结构，主画面目前只显示占位文字。

真实记录：首尔德黑兰路与砂平大路（10 Hz GPS）、原州北原路（行车视频）。信号灯颜色为推断，
首尔路段的周围车辆与 LiDAR 为模拟。各项数据的来源、算法与精度见
[英文 README](README.en.md#what-is-measured-and-what-is-computed)。

## 运行

```bash
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -e ".[api,dev]"
uvicorn backend.app.main:app --port 8000          # API, http://127.0.0.1:8000/docs
cd frontend && npm install && npm run dev         # UI, http://localhost:3000
```

无需 API 密钥。如需接入气象厅、信号灯、公交、ITS 与 NVIDIA，请将 `.env.example` 复制为
`.env` 并填写密钥，申请地址见该文件。

## 许可

代码采用 Apache-2.0。地图与 GPS 数据 © OpenStreetMap 贡献者，
[ODbL](https://www.openstreetmap.org/copyright)。其他来源见
[英文 README](README.en.md#credits-and-licence)。
