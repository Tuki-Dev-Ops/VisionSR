<h1 align="center">VisionSR</h1>

<p align="center">
  <b>한국어</b> ·
  <a href="README.en.md">English</a> ·
  <a href="README.zh.md">中文</a> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  한국 도로에서 기록한 실제 주행을 3D로 재생하고, 자율주행 알고리즘의 판단을 함께 보여 주는 프로젝트
</p>

<p align="center">
  <a href="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/ci.yml"><img src="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/security.yml"><img src="https://github.com/Tuki-Dev-Ops/VisionSR/actions/workflows/security.yml/badge.svg" alt="Security"></a>
  <img src="https://img.shields.io/badge/license-Apache--2.0-green" alt="License: Apache-2.0">
</p>

> 개발 중입니다. 데이터, API, 알고리즘은 동작하지만 3D 화면은 새 구조로 옮기는 중이라
> 지금은 메인 화면 자리에 안내 문구가 나옵니다.

## 주행 구간

| 구간 | 기록 | 길이 |
|---|---|---|
| 서울 테헤란로 | 10Hz GPS | 914m, 137초 |
| 서울 사평대로 | 10Hz GPS | 665m, 178초 |
| 원주 북원로 | 블랙박스 영상 | 839m, 97초 |

## 무엇이 실측이고 무엇이 계산인가

| 항목 | 출처 |
|---|---|
| 서울 구간의 경로와 속도 | 실측. OpenStreetMap에 공개된 GPS 기록 |
| 원주 구간의 속도 | 추정. 영상 속 움직임을 교차로 위치에 맞춰 환산 |
| 원주 구간의 주변 차량 | 검출. 영상에서 YOLOX로 찾고 차종은 눈으로 확인 |
| 건물, 도로, 횡단보도, 신호등 위치 | OpenStreetMap |
| 차로 수 | OpenStreetMap 태그. 없으면 구간별 기본값 |
| 신호 색 | 추정. 기록 차량이 멈춰 있던 시간으로 계산 |
| 서울 구간의 주변 차량, 주차 차량 | 시뮬레이션 |
| LiDAR | 시뮬레이션. 물체 인식과 SLAM은 이 스캔만 보고 계산 |
| 날씨, 교통, 돌발 상황, 주차장, 대기질 | 실시간 공공데이터 |

## 알고리즘

- **SLAM**: 건물 벽에 반사된 LiDAR로 위치를 보정합니다. 위치 오차(RMSE)는 테헤란로 2.0m,
  사평대로 2.6m이고, 오도메트리만 쓰면 17.0m와 12.3m입니다.
- **인식과 추적**: LiDAR 점을 묶어 차량과 보행자를 찾고 칼만 필터로 따라갑니다. 시험용
  거리에서 정밀도는 0.99, 재현율은 0.87입니다. 놓친 것은 대부분 앞차에 가려진 차입니다.
- **경로와 충돌 예측**: 조향각으로 앞으로 지나갈 길을 그리고, 부딪힐 지점과 남은 시간을
  계산합니다.
- **차로 변경 판단**: 옆 차로의 앞뒤 간격과 접근 속도를 봅니다.
- **주차 자리 인식**: 빈자리를 찾고 Reeds-Shepp 곡선으로 진입 경로를 만듭니다.

## 실행

```bash
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -e ".[api,dev]"
uvicorn backend.app.main:app --port 8000          # API, http://127.0.0.1:8000/docs
cd frontend && npm install && npm run dev         # UI, http://localhost:3000
```

API 키가 없어도 돌아갑니다. 기상청, 신호등, 버스, ITS, NVIDIA를 연결하려면
`.env.example`을 `.env`로 복사해 키를 넣으세요. 발급 주소도 그 파일에 있습니다.

테스트:

```bash
pytest && ruff check . && mypy ai/visionsr backend
cd frontend && npm test && npm run lint && npm run build
```

데스크톱 앱은 `cd desktop && npm install && npm start`로 켭니다.

## 구조

```
ai/visionsr/driving/    주행 재생, SLAM, NVIDIA 호출
ai/configs/driving/     주행 기록
backend/app/            FastAPI: 주행, 실시간 데이터, NVIDIA
frontend/lib/driving/   3D 장면, LiDAR, 인식, 경로, 주차
desktop/                Electron 셸
scripts/                주행 기록, 영상, 3D 모델, 텍스처 생성
```

## 출처와 라이선스

코드는 Apache-2.0입니다. 지도와 GPS 데이터는 © OpenStreetMap 기여자,
[ODbL](https://www.openstreetmap.org/copyright). 원주 주행 영상은 최광모,
[Wikimedia Commons](https://commons.wikimedia.org/wiki/File:2020-04-16_원주시_도로주행.webm)
(CC0). 텍스처와 하늘은 [Poly Haven](https://polyhaven.com) (CC0). 차량 검출은
[YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) (Apache-2.0).
