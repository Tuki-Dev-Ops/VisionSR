"""NVIDIA client and routes. No network: every reply comes from httpx.MockTransport."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path

import cv2
import httpx
import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app import nvidia as routes
from visionsr.driving import nvidia

KEY = "nvapi-test-secret"
DRIVE = "with-video"

DETECTIONS = {
    "choices": [
        {
            "message": {
                "content": {
                    "frameWidth": 854,
                    "frameHeight": 480,
                    "boundingBoxes": [
                        {"phrase": "cone", "bboxes": [[427, 240, 85, 48]], "confidence": [0.9]},
                        {"phrase": "spaceship", "bboxes": [[1, 1, 9, 9]], "confidence": [0.9]},
                        {
                            "phrase": "barrier",
                            "bboxes": [[900, 1, 9, 9], [1]],
                            "confidence": [1, 1],
                        },
                    ],
                }
            }
        }
    ]
}

ASSESSMENT = {
    "summary": "A truck is close ahead.",
    "action": "slow_down",
    "hazards": [{"kind": "truck", "position": "ahead", "severity": "medium", "note": "close"}],
}


def chat(text: str) -> dict:
    return {"choices": [{"message": {"content": text}}]}


Handler = Callable[[httpx.Request], httpx.Response]


def client(handler: Handler) -> nvidia.NvidiaClient:
    return nvidia.NvidiaClient(KEY, transport=httpx.MockTransport(handler))


async def test_detect_sends_published_format_and_cleans_boxes() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == nvidia.DETECT_URL
        assert request.headers["Authorization"] == f"Bearer {KEY}"
        body = json.loads(request.content)
        text, image = body["messages"][0]["content"]
        assert body["model"] == "Grounding-Dino" and "traffic cone" in text["text"]
        assert image["media_url"]["url"].startswith("data:image/jpeg;base64,")
        return httpx.Response(200, json=DETECTIONS)

    found = await client(handler).detect(b"jpeg")
    assert [(d.label, d.box) for d in found] == [
        ("traffic cone", pytest.approx((0.5, 0.5, 85 / 854, 0.1)))
    ]


async def test_pending_result_is_polled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(nvidia, "POLL_S", 0)
    request_id = "3fa85f64-5717-4562-b3fc-2c963f66afa6"
    replies = [
        httpx.Response(202, headers={"NVCF-REQID": request_id}),
        httpx.Response(202),
        httpx.Response(200, json=chat("```json\n" + json.dumps(ASSESSMENT) + "\n```")),
    ]
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return replies.pop(0)

    assert (await client(handler).reason(b"jpeg")).action == "slow_down"
    assert seen == [nvidia.CHAT_URL, *[nvidia.STATUS_URL + request_id] * 2]


@pytest.mark.parametrize(
    ("reply", "error"),
    [
        (httpx.Response(429), nvidia.NvidiaRateLimitError),
        (httpx.Response(401, text=KEY), nvidia.NvidiaError),
        (httpx.Response(302, headers={"Location": "https://example.com"}), nvidia.NvidiaError),
        (httpx.Response(202, headers={"NVCF-REQID": "../x"}), nvidia.NvidiaReplyError),
        (httpx.Response(200, text="not json"), nvidia.NvidiaReplyError),
        (httpx.Response(200, content=b"x" * 1_000_001), nvidia.NvidiaReplyError),
        (httpx.Response(200, json=chat("slow down!")), nvidia.NvidiaReplyError),
        (
            httpx.Response(200, json=chat(json.dumps(ASSESSMENT | {"action": "fly"}))),
            nvidia.NvidiaReplyError,
        ),
        (
            httpx.Response(200, json=chat(json.dumps(ASSESSMENT | {"html": "<x>"}))),
            nvidia.NvidiaReplyError,
        ),
    ],
)
async def test_bad_replies_become_typed_errors_without_the_key(
    reply: httpx.Response, error: type[Exception]
) -> None:
    with pytest.raises(error) as raised:
        await client(lambda _: reply).reason(b"jpeg")
    assert KEY not in str(raised.value)


async def test_timeout_is_typed() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(nvidia.NvidiaTimeoutError):
        await client(handler).detect(b"jpeg")


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> TestClient:
    """One drive with a three second video of blank frames, and one without footage."""
    video = cv2.VideoWriter(
        str(tmp_path / "clip.avi"), cv2.VideoWriter.fourcc(*"MJPG"), 5, (64, 48)
    )
    for _ in range(15):
        video.write(np.zeros((48, 64, 3), np.uint8))
    video.release()
    drives = {DRIVE: {"footage": {"video": "/driving/clip.avi", "hz": 5}}, "no-video": {}}
    monkeypatch.setattr(routes, "load_snapshot", drives.__getitem__)
    monkeypatch.setattr(routes, "FOOTAGE_DIR", tmp_path)
    routes._cache.clear()
    app = FastAPI()
    app.include_router(routes.router)
    return TestClient(app)


def ask(api: TestClient, path: str, drive: str = DRIVE, time: float = 1.0) -> httpx.Response:
    return api.post(f"/api/v1/driving/nvidia/{path}", json={"drive": drive, "time": time})


def test_route_reads_the_frame_and_caches(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[bytes] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.content)
        return httpx.Response(200, json=DETECTIONS)

    monkeypatch.setattr(routes, "_client", lambda: client(handler))
    first, second = ask(api, "detect"), ask(api, "detect", time=1.01)
    assert first.status_code == 200, first.text
    assert first.json() == second.json() and len(calls) == 1
    assert first.json()["objects"][0]["label"] == "traffic cone"
    assert KEY not in first.text
    assert ask(api, "detect", time=2.99).json()["time"] == 2.8
    assert ask(api, "detect", time=80_000).status_code == 404


def test_route_without_key_or_footage(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(routes, "_client", lambda: nvidia.NvidiaClient(""))
    reply = ask(api, "reason")
    assert reply.status_code == 503 and "VISIONSR_NVIDIA_API_KEY" in reply.json()["detail"]
    assert ask(api, "reason", drive="no-video").status_code == 404
    assert ask(api, "reason", time=-1).status_code == 422
