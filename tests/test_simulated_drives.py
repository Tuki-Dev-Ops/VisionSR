"""Offline simulation assets must agree with the replay and its local coordinate frame."""

import gzip
import json
from pathlib import Path

import numpy as np
import pytest

from visionsr.driving.drives import load_replay, load_snapshot
from visionsr.driving.geo import project

ROOT = Path(__file__).resolve().parents[1]
DRIVING = ROOT / "ai/configs/driving"


@pytest.mark.parametrize("drive_id", ["busan", "daegu"])
def test_simulated_assets(drive_id):
    replay = load_replay(drive_id)
    assert replay["simulated"] and "simulated" in replay["title"]
    assert not replay["recorded_at"] and not replay["raw"] and replay["footage"] is None
    assert replay["roads"] and replay["buildings"]
    city = Path("city") / f"{drive_id}.json.gz"
    payload = (DRIVING / city).read_bytes()
    assert payload == (ROOT / "frontend/public/driving" / city).read_bytes()
    rings = {tuple(map(tuple, b["ring"])) for b in json.loads(gzip.decompress(payload))}
    for building in replay["buildings"]:
        assert tuple(map(tuple, building["ring"][:-1])) in rings

    route = np.array(load_snapshot(drive_id)["route"])
    _, distance = project(np.array(replay["path"]), route)
    assert distance.max() < replay["lanes"] * replay["lane_width"] / 2


def test_daegu_barrier_ways():
    barriers = json.loads((DRIVING / "barriers/daegu.json").read_text())
    assert barriers
    route = np.array(load_snapshot("daegu")["route"])
    for barrier in barriers:
        assert barrier["kind"] and isinstance(barrier["id"], int)
        assert barrier["height"] > 0 and barrier["width"] > 0
        assert len(barrier["line"]) >= 2
        _, distance = project(np.array(barrier["line"]), route)
        assert distance.min() <= 350
