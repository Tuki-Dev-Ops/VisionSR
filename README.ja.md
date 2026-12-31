<h1 align="center">VisionSR</h1>

<p align="center">
  <a href="README.md">한국어</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.zh.md">中文</a> ·
  <b>日本語</b>
</p>

<p align="center">
  韓国の道路で記録された実際の走行を 3D で再生し、自動運転アルゴリズムの判断を重ねて表示します
</p>

<p align="center">
  <a href="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/ci.yml"><img src="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/security.yml"><img src="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/security.yml/badge.svg" alt="Security"></a>
  <img src="https://img.shields.io/badge/license-Apache--2.0-green" alt="License: Apache-2.0">
</p>

> 開発中です。データ、API、アルゴリズムは動作しますが、3D 画面は新しい構造へ移行中のため、
> メイン画面には仮の文言だけが表示されます。

実際の記録は、ソウルのテヘラン路と砂平大路（10 Hz GPS）、原州の北原路（ドライブレコーダー映像）
です。信号の色は推定、ソウル区間の周囲の車両と LiDAR はシミュレーションです。データの出典、
アルゴリズム、精度は[英語版 README](README.en.md#what-is-measured-and-what-is-computed) を
参照してください。

## 実行方法

```bash
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -e ".[api,dev]"
uvicorn backend.app.main:app --port 8000          # API, http://127.0.0.1:8000/docs
cd frontend && npm install && npm run dev         # UI, http://localhost:3000
```

API キーは不要です。気象庁、信号、バス、ITS、NVIDIA に接続する場合は `.env.example` を `.env` に
コピーしてキーを入力してください。取得先も同じファイルにあります。

## ライセンス

コードは Apache-2.0 です。地図と GPS データ © OpenStreetMap 貢献者、
[ODbL](https://www.openstreetmap.org/copyright)。その他の出典は
[英語版 README](README.en.md#credits-and-licence) にあります。
