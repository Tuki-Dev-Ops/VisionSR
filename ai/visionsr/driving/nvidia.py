"""Client for two NVIDIA hosted endpoints: open-vocabulary detection and scene reasoning.

Both run on NVIDIA's servers, so no GPU is needed here. They are trial services (prototype use,
not production) and receive the frame they are asked about. Checked on 2026-12-31:

* NV-Grounding-DINO: https://docs.api.nvidia.com/nim/reference/nvidia-nv-grounding-dino-infer
  NVIDIA's catalogue data carries a deprecation date of 2026-04-15, but the address still answers.
* Nemotron 3 Nano Omni: https://build.nvidia.com/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning
  Used instead of Cosmos Reason, whose hosted endpoints were deprecated on 2026-12-13.

No call has been made with a real key: the formats follow the published specifications.
"""

from __future__ import annotations

import asyncio
import base64
import json
import uuid
from typing import Any, Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from visionsr.core.errors import VisionSRError

DETECT_URL = "https://ai.api.nvidia.com/v1/cv/nvidia/nv-grounding-dino"
CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
STATUS_URL = "https://ai.api.nvidia.com/v1/status/"
REASON_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"
DETECT_MODEL = "nvidia/nv-grounding-dino"

#: Things on a Korean road that a COCO-trained detector does not know.
LABELS = ("traffic cone", "barrier", "construction sign", "delivery motorcycle", "debris")

MAX_IMAGE_BYTES = 4_000_000
MAX_REPLY_BYTES = 1_000_000
DEADLINE_S = 60.0
POLL_S = 1.0

PROMPT = """This is one frame from a forward dashcam on a Korean road (traffic keeps right).
List what the driver must watch out for and the one action you advise.
Reply with JSON only, no other text, in exactly this shape:
{"summary": "<one sentence>",
 "action": "keep_speed" | "slow_down" | "stop" | "change_lane_left" | "change_lane_right",
 "hazards": [{"kind": "<what>", "position": "left" | "ahead" | "right",
              "severity": "low" | "medium" | "high", "note": "<short reason>"}]}
At most 8 hazards. Use an empty list if there are none."""


class NvidiaError(VisionSRError):
    """A call to NVIDIA failed. `status_code` is what our API should answer with."""

    status_code = 502


class NvidiaKeyMissingError(NvidiaError):
    status_code = 503

    def __init__(self) -> None:
        super().__init__(
            "NVIDIA is not connected. Set VISIONSR_NVIDIA_API_KEY to a key from build.nvidia.com."
        )


class NvidiaRateLimitError(NvidiaError):
    status_code = 429


class NvidiaTimeoutError(NvidiaError):
    status_code = 504


class NvidiaReplyError(NvidiaError):
    """The answer was too large or did not have the expected shape."""


class Hazard(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: str = Field(max_length=60)
    position: Literal["left", "ahead", "right"]
    severity: Literal["low", "medium", "high"]
    note: str = Field(max_length=200)


class Assessment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    summary: str = Field(max_length=300)
    action: Literal["keep_speed", "slow_down", "stop", "change_lane_left", "change_lane_right"]
    hazards: list[Hazard] = Field(max_length=8)


class Detection(BaseModel):
    label: str
    confidence: float
    #: Left, top, width, height as fractions of the frame.
    box: tuple[float, float, float, float]


class _Phrase(BaseModel):
    phrase: str
    bboxes: list[list[float]]
    confidence: list[float]


class _Frame(BaseModel):
    frameWidth: int = Field(ge=16)
    frameHeight: int = Field(ge=16)
    boundingBoxes: list[_Phrase]


def _detections(reply: Any) -> list[Detection]:
    try:
        frame = _Frame.model_validate(reply["choices"][0]["message"]["content"])
    except (KeyError, IndexError, TypeError, ValidationError):
        raise NvidiaReplyError("NVIDIA returned detections in an unexpected shape") from None
    found: list[Detection] = []
    for group in frame.boundingBoxes:
        phrase = group.phrase.strip().lower()
        # The model may answer with part of a phrase ("cone"). Anything else is dropped.
        label = next((known for known in LABELS if phrase and phrase in known), None)
        if label is None:
            continue
        for box, confidence in zip(group.bboxes, group.confidence, strict=False):
            if len(box) != 4 or not 0 < confidence <= 1:
                continue
            # x, y, width, height in pixels: inferred from the example in NVIDIA's spec.
            x, y, w, h = box
            left, top = max(x, 0) / frame.frameWidth, max(y, 0) / frame.frameHeight
            width = min(x + w, frame.frameWidth) / frame.frameWidth - left
            height = min(y + h, frame.frameHeight) / frame.frameHeight - top
            if width > 0 and height > 0:
                found.append(
                    Detection(label=label, confidence=confidence, box=(left, top, width, height))
                )
    return sorted(found, key=lambda d: -d.confidence)[:100]


def _assessment(reply: Any) -> Assessment:
    try:
        text = reply["choices"][0]["message"]["content"].strip()
        # Models often fence JSON despite being told not to; nothing else is forgiven.
        text = text.removeprefix("```json").removeprefix("```").removesuffix("```")
        return Assessment.model_validate_json(text)
    except (KeyError, IndexError, TypeError, AttributeError, ValidationError):
        raise NvidiaReplyError("NVIDIA returned an assessment in an unexpected shape") from None


class NvidiaClient:
    def __init__(self, api_key: str, transport: httpx.AsyncBaseTransport | None = None) -> None:
        api_key = api_key.strip()
        if not api_key:
            raise NvidiaKeyMissingError
        self._headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
        self._transport = transport

    async def detect(self, jpeg: bytes) -> list[Detection]:
        content = [
            {"type": "text", "text": ", ".join(LABELS)},
            {"type": "media_url", "media_url": {"url": _data_url(jpeg)}},
        ]
        body = {
            "model": "Grounding-Dino",
            "messages": [{"role": "user", "content": content}],
            "threshold": 0.3,
        }
        return _detections(await self._call(DETECT_URL, body))

    async def reason(self, jpeg: bytes) -> Assessment:
        content = [
            {"type": "text", "text": PROMPT},
            {"type": "image_url", "image_url": {"url": _data_url(jpeg)}},
        ]
        body = {
            "model": REASON_MODEL,
            "messages": [{"role": "user", "content": content}],
            "max_tokens": 1024,
            "temperature": 0.2,
            "stream": False,
            "chat_template_kwargs": {"enable_thinking": False},
        }
        return _assessment(await self._call(CHAT_URL, body))

    async def _call(self, url: str, body: dict[str, Any]) -> Any:
        try:
            async with (
                asyncio.timeout(DEADLINE_S),
                httpx.AsyncClient(
                    headers=self._headers, timeout=30.0, transport=self._transport
                ) as http,
            ):
                status, headers, data = await _send(http, "POST", url, json=body)
                # 202: still working. Ask for the result until the deadline.
                if status == 202:
                    try:
                        request_id = uuid.UUID(headers.get("NVCF-REQID", ""))
                    except ValueError:
                        raise NvidiaReplyError("NVIDIA sent no usable request id") from None
                    while status == 202:
                        await asyncio.sleep(POLL_S)
                        status, headers, data = await _send(
                            http, "GET", f"{STATUS_URL}{request_id}"
                        )
        except (TimeoutError, httpx.TimeoutException):
            raise NvidiaTimeoutError("NVIDIA did not answer in time") from None
        except httpx.HTTPError:
            raise NvidiaError("Could not reach NVIDIA") from None
        # Only the status goes into messages: an error body could repeat what we sent.
        if status == 429:
            raise NvidiaRateLimitError("NVIDIA's call limit is reached. Try again later.")
        if status in (401, 403):
            raise NvidiaError("NVIDIA rejected the API key")
        if status == 402:
            raise NvidiaError("The NVIDIA account has no credits left")
        if status in (404, 410):
            raise NvidiaError("This NVIDIA endpoint is no longer available")
        if status != 200:
            raise NvidiaError(f"NVIDIA answered with HTTP {status}")
        try:
            return json.loads(data)
        except ValueError:
            raise NvidiaReplyError("NVIDIA did not answer with JSON") from None


async def _send(
    http: httpx.AsyncClient, method: str, url: str, **kwargs: Any
) -> tuple[int, httpx.Headers, bytes]:
    async with http.stream(method, url, **kwargs) as response:
        data = bytearray()
        async for chunk in response.aiter_bytes():
            data += chunk
            if len(data) > MAX_REPLY_BYTES:
                raise NvidiaReplyError("NVIDIA's answer is too large")
        return response.status_code, response.headers, bytes(data)


def _data_url(jpeg: bytes) -> str:
    if len(jpeg) > MAX_IMAGE_BYTES:
        raise NvidiaError("The frame is too large to send")
    return f"data:image/jpeg;base64,{base64.b64encode(jpeg).decode()}"
