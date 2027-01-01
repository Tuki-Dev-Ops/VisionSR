"""Korean live data feeds: parsers, errors and missing keys. No network."""

from __future__ import annotations

from datetime import datetime

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import feeds
from visionsr.core.config import get_settings

DRIVE = {"id": "teheran-ro", "origin": [127.0596, 37.5079], "links": [], "route": [[0, 0], [50, 0]]}


@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    """No cached answers, and no keys from a developer's .env."""
    monkeypatch.setattr(feeds, "_cache", {})
    monkeypatch.setattr(feeds, "_daily", {})
    for name in ("data_go_kr_key", "its_api_key", "nvidia_api_key"):
        monkeypatch.setattr(get_settings(), name, "")
    monkeypatch.setattr(get_settings(), "seoul_api_key", "sample")


def use_keys(monkeypatch, data_go="", its=""):
    monkeypatch.setattr(get_settings(), "data_go_kr_key", data_go)
    monkeypatch.setattr(get_settings(), "its_api_key", its)


async def run(answer):
    return await feeds.live_feeds(DRIVE, httpx.MockTransport(answer))


def data_go(items, total=1):
    body = {"totalCount": str(total), "items": {"item": items}}
    return httpx.Response(200, json={"response": {"header": {"resultCode": "00"}, "body": body}})


OPEN_METEO = {"current": {"temperature_2m": -3, "precipitation": 0.2, "weather_code": 71}}


@pytest.mark.parametrize(
    ("lat", "lon", "cell"),
    [
        (37.5665, 126.9780, (60, 127)),  # Seoul
        (35.1796, 129.0756, (98, 76)),  # Busan
        (33.4890, 126.4983, (52, 38)),  # Jeju provincial office
        (37.488201, 126.929810, (59, 125)),  # example in the KMA guide
    ],
)
def test_kma_grid_matches_published_cells(lat, lon, cell):
    assert feeds.kma_grid(lat, lon) == cell


@pytest.mark.parametrize(
    ("now", "forecast", "base"),
    [
        ("2027-01-01T14:10+09:00", False, ("20270101", "1400")),
        ("2027-01-01T14:09+09:00", False, ("20270101", "1300")),
        ("2027-01-01T00:05+09:00", False, ("20261231", "2300")),
        ("2027-01-01T14:45+09:00", True, ("20270101", "1430")),
        ("2027-01-01T00:44+09:00", True, ("20261231", "2330")),
        ("2026-12-31T15:20+00:00", False, ("20270101", "0000")),  # UTC clock
    ],
)
def test_kma_base_time(now, forecast, base):
    assert feeds.kma_base(datetime.fromisoformat(now), forecast) == base


@pytest.mark.parametrize(
    ("text", "mm"),
    [("강수없음", 0), ("0", 0), ("1.0mm", 1), ("1mm 미만", 1), ("30.0~50.0mm", 30), ("2.5", 2.5)],
)
def test_kma_rain_strings(text, mm):
    assert feeds.kma_rain_mm(text) == mm


def test_kma_missing_rain_is_an_error_not_a_number():
    with pytest.raises(ValueError):
        feeds.kma_rain_mm("-999")


def kma_answer(request: httpx.Request) -> httpx.Response:
    values = {"T1H": "2.5", "RN1": "강수없음", "PTY": "0", "WSD": "3.1", "VEC": "270", "REH": "40"}
    if request.url.path.endswith("getUltraSrtNcst"):
        return data_go([{"category": k, "obsrValue": v} for k, v in values.items()])
    hour = {"fcstDate": "20270101", "fcstTime": "0100"}
    return data_go([hour | {"category": k, "fcstValue": v} for k, v in values.items()])


async def test_kma_weather_with_forecast_and_encoded_key(monkeypatch):
    use_keys(monkeypatch, data_go="a%2Bb%3D%3D")
    sent = []

    def answer(request):
        if "VilageFcst" in request.url.path:
            sent.append(request.url)
            return kma_answer(request)
        return httpx.Response(503)

    weather = (await run(answer))["weather"]
    assert weather["source"] == "KMA"
    assert weather["temperature_c"] == 2.5
    assert weather["precipitation_type"] == "none"
    assert weather["visibility_m"] is None
    assert weather["forecast"][0]["time"] == "2027-01-01T01:00:00+09:00"
    assert sent[0].params["serviceKey"] == "a+b=="
    assert "%25" not in str(sent[0])


@pytest.mark.parametrize("key", ["", "s3cret"])
async def test_weather_falls_back_to_open_meteo(monkeypatch, caplog, key):
    use_keys(monkeypatch, data_go=key)

    def answer(request):
        if request.url.host == "api.open-meteo.com":
            return httpx.Response(200, json=OPEN_METEO)
        # data.go.kr reports a bad key as XML with status 200.
        return httpx.Response(200, text="<OpenAPI_ServiceResponse/>")

    with caplog.at_level("INFO"):
        result = await run(answer)
    assert result["weather"]["source"] == "Open-Meteo"
    assert result["weather"]["precipitation_type"] == "snow"
    assert result["signals"] is None and result["buses"] is None
    assert "s3cret" not in caplog.text


async def test_without_keys_no_keyed_service_is_called():
    hosts = set()

    def answer(request):
        hosts.add(request.url.host)
        return httpx.Response(500)

    result = await run(answer)
    assert hosts == {"openapi.seoul.go.kr", "api.open-meteo.com"}
    assert all(result[k] is None for k in ("signals", "buses", "cctv", "parking", "air_quality"))


async def test_seoul_parking_and_air():
    ok = "<RESULT><CODE>INFO-000</CODE></RESULT>"

    def answer(request):
        path = request.url.path
        if "GetParkingInfo" in path:
            lot = "<PKLT_NM>{}</PKLT_NM><ADDR>a</ADDR><TPKCT>10.0</TPKCT>"
            lot += "<NOW_PRK_VHCL_CNT>4.0</NOW_PRK_VHCL_CNT><PRK_STTS_YN>{}</PRK_STTS_YN>"
            lot += "<NOW_PRK_VHCL_UPDT_TM>t</NOW_PRK_VHCL_UPDT_TM>"
            rows = "".join(f"<row>{lot.format(n, s)}</row>" for n, s in (("live", 1), ("off", 0)))
            return httpx.Response(200, text=f"<R>{ok}{rows}</R>")
        if "RealtimeCityAir" in path:
            row = "<MSRSTN_NM>강남구</MSRSTN_NM><PM>38</PM><FPM>27</FPM><MSRMT_DT>t</MSRMT_DT>"
            return httpx.Response(200, text=f"<R>{ok}<row>{row}</row></R>")
        return httpx.Response(500)

    result = await run(answer)
    assert result["parking"] == [
        {"name": "live", "address": "a", "capacity": 10, "free": 6, "updated_at": "t"}
    ]
    assert result["air_quality"]["pm2_5"] == 27


async def test_signals_and_buses(monkeypatch):
    use_keys(monkeypatch, data_go="k")

    def bus(*rows):
        items = "".join(
            "<itemList>" + "".join(f"<{k}>{v}</{k}>" for k, v in row.items()) + "</itemList>"
            for row in rows
        )
        return httpx.Response(
            200, text=f"<ServiceResult><headerCd>0</headerCd>{items}</ServiceResult>"
        )

    def answer(request):
        path = request.url.path
        if path.endswith("crsrd_map_info"):
            near = {"crsrdId": "1", "mapCtptIntLot": "127.0596", "mapCtptIntLat": "37.5079"}
            far = {"crsrdId": "2", "mapCtptIntLot": "127.2", "mapCtptIntLat": "37.5"}
            return data_go([near, far])
        if path.endswith("tl_drct_info"):
            row = {
                "crsrdId": "1",
                "totDt": "2027-01-01 00:00:00",
                "ntStsgSttsNm": "stop-And-Remain",
                "ntStsgRmndCs": "352",
                "etLtsgSttsNm": "dark",
                "etLtsgRmndCs": "36001",
            }
            return data_go([row, row | {"crsrdId": "2"}])
        if path.endswith("getStationByPos"):
            return bus({"arsId": "23285"})
        if path.endswith("getRouteByStation"):
            return bus({"busRouteId": "100", "busRouteNm": "146"})
        if path.endswith("getBusPosByRtid"):
            return bus({"gpsX": "127.0596", "gpsY": "37.5079", "plainNo": "p"})
        return httpx.Response(500)

    result = await run(answer)
    [signal] = result["signals"]
    assert signal["id"] == "1"
    assert signal["approaches"]["north"]["straight"] == {
        "state": "stop-And-Remain",
        "remaining_s": 35.2,
    }
    assert signal["approaches"]["east"]["left"]["remaining_s"] is None
    assert result["buses"] == [{"route": "146", "plate": "p", "x": 0.0, "y": 0.0}]


async def test_its_traffic_events_and_cctv(monkeypatch):
    use_keys(monkeypatch, its="k")
    at = {"coordx": "127.0596", "coordy": "37.5079"}

    def answer(request):
        path = request.url.path
        if path == "/trafficInfo":
            return httpx.Response(200, json={"body": {"items": [{"speed": "20"}, {"speed": "31"}]}})
        if path == "/eventInfo":
            event = {
                "eventType": "공사",
                "message": "a\nb",
                "coordX": "127.0596",
                "coordY": "37.5079",
            }
            return httpx.Response(200, json={"body": {"items": [event]}})
        if path == "/cctvInfo":
            camera = at | {"cctvname": "c", "cctvurl": "https://example.test/live"}
            data = [camera] if request.url.params["type"] == "its" else []
            return httpx.Response(200, json={"response": {"data": data}})
        return httpx.Response(500)

    result = await run(answer)
    assert result["its_traffic"] == {"speed_kmh": 25.5, "links": 2}
    assert result["road_events"] == [{"type": "공사", "text": "a b", "distance_km": 0.0}]
    assert result["cctv"] == [{"name": "c", "url": "https://example.test/live", "distance_km": 0.0}]


async def test_one_broken_feed_leaves_the_others(monkeypatch, caplog):
    use_keys(monkeypatch, data_go="s3cret", its="s3cret2")
    result = await run(lambda _: httpx.Response(200, json={"header": {}, "body": ""}))
    assert result["signals"] is None and result["its_traffic"] is None
    assert "s3cret" not in caplog.text


def test_services_route_reports_status_without_key_values(monkeypatch):
    from backend.app.main import app

    use_keys(monkeypatch, data_go="s3cret")
    response = TestClient(app).get("/api/v1/driving/services")
    status = {s["id"]: s["status"] for s in response.json()}
    assert status["kma"] == status["signals"] == status["bus"] == "connected"
    assert status["its"] == status["nvidia"] == "needs_key"
    assert status["seoul"] == "sample"
    assert "s3cret" not in response.text


async def test_invalid_weather_values_do_not_reach_ui():
    def answer(request):
        return httpx.Response(200, json={"current": {"temperature_2m": "bad", "precipitation": 0}})

    assert (await run(answer))["weather"] is None
