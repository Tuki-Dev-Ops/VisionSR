import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessRisk,
  frameAt,
  safeGap,
  sampleAt,
  signalState,
  stoppingDistance,
  Track,
  type Drive,
} from "./world.ts";

const drive: Drive = {
  id: "t",
  title: "t",
  road: "t",
  recorded_at: "",
  source: "",
  origin: [127, 37.5],
  speed_limit_kmh: 50,
  hz: 1,
  path: [
    [0, 0],
    [1000, 0],
  ],
  // Ten metres a second for 30 s, then stopped.
  progress: Array.from({ length: 60 }, (_, t) => Math.min(t, 30) * 10),
  speed: Array.from({ length: 60 }, (_, t) => (t < 30 ? 10 : 0)),
  raw: [],
  lanes: 4,
  lane_index: 2,
  lane_width: 3.3,
  route_signals: [{ s: 320, red: [[28, 50]] }],
  oncoming: [],
  roads: [],
  junctions: [],
  signals: [],
  crossings: [],
  buildings: [],
  landmarks: [],
  bus_stops: [],
  subway: [],
  parking: [],
  footage: null,
};

test("sampleAt interpolates and clamps", () => {
  assert.equal(sampleAt([0, 10], 0.5), 5);
  assert.equal(sampleAt([0, 10], -3), 0);
  assert.equal(sampleAt([0, 10], 9), 10);
});

test("Track offsets to the right of travel and extends past its end", () => {
  const north = new Track([
    [0, 0],
    [0, 100],
  ]);
  const pose = north.at(50, 3);
  assert.deepEqual([pose.x, pose.y], [3, 50]);
  assert.equal(north.at(120).y, 120);
});

test("stopping distance grows faster than speed", () => {
  assert.ok(stoppingDistance(20) > 2 * stoppingDistance(10));
  assert.equal(safeGap(0, 20), 0);
});

test("risk rises as the gap closes, and a standing queue is not a risk", () => {
  assert.equal(assessRisk(60, 14, 14).level, "clear");
  assert.equal(assessRisk(12, 14, 14).level, "caution");
  assert.equal(assessRisk(10, 14, 5).level, "danger");
  assert.equal(assessRisk(3, 0, 0).level, "clear");
  assert.equal(assessRisk(20, 10, 12).ttc, null);
});

test("signals go yellow before red, and green after", () => {
  const [signal] = drive.route_signals;
  assert.equal(signalState(signal, 20), "green");
  assert.equal(signalState(signal, 26), "yellow");
  assert.equal(signalState(signal, 40), "red");
  assert.equal(signalState(signal, 50), "green");
});

test("a frame never places two cars in the same lane on top of each other", () => {
  const path = new Track(drive.path);
  for (let t = 0; t < 59; t += 0.5) {
    const frame = frameAt(drive, path, t);
    const lane = [frame.s, ...frame.actors.filter((a) => a.lane === 0).map((a) => a.pose.x)];
    lane.sort((a, b) => a - b);
    for (let i = 1; i < lane.length; i++) assert.ok(lane[i] - lane[i - 1] > 4.6);
    assert.ok(frame.actors.every((a) => a.lane + drive.lane_index < drive.lanes));
  }
});
