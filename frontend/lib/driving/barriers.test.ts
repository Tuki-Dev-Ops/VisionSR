import assert from "node:assert/strict";
import test from "node:test";
import { barrierSegments, Barriers } from "./barriers.ts";
import { WallIndex, predictImpact } from "./planner.ts";

test("mapped corners survive subdivision and open fences never close across a driveway", () => {
  const segments = barrierSegments([{
    id: 7, kind: "fence", width: 0.1, height: 1.6,
    line: [[0, 0], [30, 0], [30, 10]],
  }]);
  assert.equal(segments.length, 4);
  assert.deepEqual(segments.map(s => s.length), [10, 10, 10, 10]);
  assert.equal(segments[3].pose.heading, Math.PI / 2);
  const walls = new WallIndex([], segments);
  const from = { x: 1, y: 6, heading: 0 };
  const drive = (x: number) => predictImpact({ poses: [from, { ...from, x }], step: 1 }, [], walls);
  assert.equal(drive(25), null);
  assert.equal(drive(32)?.target.id, 7);
});

test("point features retain their coordinates and distant batches disappear", () => {
  const scene = new Barriers([{ id: 8, kind: "bollard", line: [[20, 30]], width: 0.18, height: 1 }]);
  assert.deepEqual(scene.segments[0].pose, { x: 20, y: 30, heading: 0 });
  scene.cull(20, 30, 230);
  assert.ok(scene.children[0].visible);
  scene.cull(300, 30, 230);
  assert.ok(!scene.children[0].visible);
  scene.dispose();
});
