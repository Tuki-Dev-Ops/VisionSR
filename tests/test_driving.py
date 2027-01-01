"""The driving view: geometry, signal inference, SLAM accuracy, feeds and the API."""

from __future__ import annotations

import base64

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

from visionsr.driving import drives, slam
from visionsr.driving.geo import LocalFrame, project, tm_to_lonlat

DRIVES = drives.drive_ids()
#: Drives with a GPS trace. The others are placed from video.
TRACED = [d for d in DRIVES if drives.load_replay(d)["raw"]]
#: Drives with mapped buildings, which SLAM needs.
BUILT = [d for d in DRIVES if drives.load_replay(d)["buildings"]]


@pytest.mark.parametrize("drive_id", DRIVES)
def test_imagery_alignment(drive_id):
    from backend.app.driving import tiles

    drive = drives.load_replay(drive_id)
    path = np.array(drive["path"])
    covered = np.zeros(len(path), dtype=bool)
    for tile in tiles(drive_id).values():
        w, s, e, n = tile["bounds"]
        assert w < e and s < n
        covered |= ((path >= [w, s]) & (path <= [e, n])).all(axis=1)
    assert covered.all()


def test_satellite_credentials_stay_server_side(client, monkeypatch):
    from visionsr.core.config import get_settings

    base = f"/api/v1/driving/drives/{DRIVES[0]}"
    monkeypatch.setattr(get_settings(), "vworld_api_key", "")
    assert client.get(base).json()["imagery"] == []
    monkeypatch.setattr(get_settings(), "vworld_api_key", "test-secret")
    reply = client.get(base)
    assert reply.json()["imagery"] and "test-secret" not in reply.text
    assert client.get(base + "/imagery/0/0").status_code == 404


def test_local_frame_round_trips():
    frame = LocalFrame(127.05, 37.5)
    points = np.array([[127.06, 37.51], [127.04, 37.49]])
    assert np.allclose(frame.to_lonlat(frame.to_xy(points)), points)
    # A hundredth of a degree of latitude at Seoul is 1110 m.
    assert frame.to_xy(np.array([127.05, 37.51]))[1] == pytest.approx(1110, abs=1)


def test_tm_conversion_matches_the_projection_origin_and_a_seoul_point():
    assert tm_to_lonlat(200_000, 500_000) == pytest.approx((127.0, 38.0), abs=1e-6)
    # South end of Cheongdam bridge, where Seoul's link 1220003800 begins.
    assert tm_to_lonlat(205_578, 446_923) == pytest.approx((127.0631, 37.5218), abs=2e-4)


@pytest.mark.parametrize("drive_id", DRIVES)
def test_replay_is_a_physically_possible_drive(drive_id):
    replay = drives.load_replay(drive_id)
    progress, speed = np.array(replay["progress"]), np.array(replay["speed"])
    assert (np.diff(progress) >= 0).all(), "the car reverses"
    # Speed read off a video is only an estimate, so it gets more room.
    assert speed.max() < (80 if replay["raw"] else 100) / 3.6
    assert len(progress) == len(speed)


@pytest.mark.parametrize("drive_id", TRACED)
def test_the_gps_stays_near_the_matched_lane(drive_id):
    replay = drives.load_replay(drive_id)
    # The raw GPS stays within a carriageway's width of the matched lane.
    _, distance = project(np.array(replay["raw"]), np.array(replay["path"]))
    assert np.median(distance) < 15


@pytest.mark.parametrize("drive_id", TRACED)
def test_the_car_stays_on_the_road_that_is_drawn(drive_id):
    replay = drives.load_replay(drive_id)
    path = np.array(replay["path"])
    driven = [road for road in replay["roads"] if road["name"] == replay["road"]]
    beyond_kerb = np.min(
        [
            project(path, np.array(road["line"]))[1] - road["lanes"] * drives.LANE_WIDTH_M / 2
            for road in driven
        ],
        axis=0,
    )
    assert beyond_kerb.max() < 0


def test_a_stop_behind_a_signal_implies_red():
    replay = drives.load_replay("sapyeong-daero")
    (signal,) = replay["route_signals"]
    ((start, end),) = signal["red"]
    assert end - start > 30
    middle = int((start + end) / 2 * drives.HZ)
    assert replay["speed"][middle] < drives.STOPPED_MPS
    assert replay["progress"][middle] < signal["s"]


def test_signals_do_not_turn_red_without_a_stop():
    path = np.array([[0.0, 0.0], [500.0, 0.0]])
    progress = np.linspace(0, 400, 400)
    speed = np.full(400, 10.0)
    (signal,) = drives.infer_signals(np.array([[200.0, 3.0]]), path, progress, speed)
    assert signal["red"] == []


@pytest.mark.parametrize("drive_id", BUILT)
def test_slam_corrects_most_of_the_odometry_drift(drive_id):
    result = slam.slam_for_drive(drive_id)
    assert result.rmse(result.odometry) > 10
    assert result.rmse(result.estimate) < 3.5
    assert (np.diff(result.points[:, 3]) >= 0).all(), "points must be in capture order"


def test_slam_without_features_falls_back_to_odometry():
    truth = np.column_stack([np.arange(20) * 1.5, np.zeros(20), np.zeros(20)])
    result = slam.run(np.arange(20.0), truth, np.empty((0, 2, 2)), np.empty(0))
    assert np.allclose(result.estimate, result.odometry)


@pytest.fixture(scope="module")
def client():
    from backend.app.main import app

    with TestClient(app) as test_client:
        yield test_client


def test_api_serves_drive_and_slam(client):
    listed = client.get("/api/v1/driving/drives").json()
    assert [d["id"] for d in listed] == DRIVES

    drive = client.get(f"/api/v1/driving/drives/{DRIVES[0]}").json()
    assert "links" not in drive and "route" not in drive
    assert {"buildings", "parking", "bus_stops"} <= drive.keys()

    unmapped = next(d for d in DRIVES if d not in BUILT)
    assert client.get(f"/api/v1/driving/drives/{unmapped}/slam").status_code == 404

    body = client.get(f"/api/v1/driving/drives/{DRIVES[0]}/slam").json()
    points = np.frombuffer(base64.b64decode(body["points"]), "<f4").reshape(-1, 3)
    assert body["point_counts"][-1] == len(points)
    assert len(body["times"]) == len(body["estimate"]) == len(body["point_counts"])


@pytest.mark.parametrize("drive_id", ["nope", "..%2F..%2Fmodels"])
def test_unknown_drive_is_404(client, drive_id):
    assert client.get(f"/api/v1/driving/drives/{drive_id}").status_code == 404


def test_only_local_pages_may_call_the_api(client):
    def allowed(origin):
        reply = client.get("/api/v1/health", headers={"Origin": origin})
        return reply.headers.get("access-control-allow-origin")

    assert allowed("http://127.0.0.1:3100") == "http://127.0.0.1:3100"
    assert allowed("http://localhost.evil.example") is None


def _seoul_xml(rows: str) -> str:
    return f"<R><RESULT><CODE>INFO-000</CODE></RESULT>{rows}</R>"


async def test_feeds_parse_and_fail_independently(monkeypatch):
    from backend.app import feeds

    monkeypatch.setattr(feeds, "_cache", {})

    def answer(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "TrafficInfo" in url:
            speed = "20" if url.endswith("a") else "30"
            return httpx.Response(200, text=_seoul_xml(f"<row><prcs_spd>{speed}</prcs_spd></row>"))
        if "AccInfo" in url:
            return httpx.Response(
                200,
                text=_seoul_xml(
                    "<row><grs80tm_x>205578</grs80tm_x><grs80tm_y>446923</grs80tm_y>"
                    "<acc_info>line one&#13;line two</acc_info></row>"
                ),
            )
        return httpx.Response(503)

    drive = {"id": "teheran-ro", "origin": [127.0631, 37.5218], "links": ["a", "b"]}
    result = await feeds.live_feeds(drive, httpx.MockTransport(answer))
    assert result["traffic_speed_kmh"] == 25
    assert result["incidents"] == [{"text": "line one line two", "distance_km": 0}]
    assert result["weather"] is None


async def test_feed_failure_does_not_log_the_api_key(monkeypatch, caplog):
    from backend.app import feeds
    from visionsr.core.config import get_settings

    monkeypatch.setattr(feeds, "_cache", {})
    monkeypatch.setattr(get_settings(), "seoul_api_key", "s3cret")
    drive = {"id": "teheran-ro", "origin": [127.0, 37.5], "links": ["a"]}
    with caplog.at_level("INFO"):
        await feeds.live_feeds(drive, httpx.MockTransport(lambda _: httpx.Response(500)))
    assert "traffic feed unavailable" in caplog.text
    assert "s3cret" not in caplog.text
