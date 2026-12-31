import assert from "node:assert/strict";
import { test } from "node:test";
import { Lidar, RANGE } from "./lidar.ts";
import type { Box, Building, Pose } from "./world.ts";

const EGO: Pose = { x: 0, y: 0, heading: 0 };
/** Five standard deviations of the range noise. */
const TOLERANCE = 0.1;

function wall(x: number, h: number): Building {
  return { h, d: 0, ring: [[x, -30], [x + 5, -30], [x + 5, 30], [x, 30], [x, -30]] };
}

function car(x: number, y = 0, heading = 0): Box {
  return { id: 0, kind: "car", pose: { x, y, heading }, length: 4.8, width: 1.9, height: 1.5 };
}

/** Returns in the column straight ahead of the sensor, lowest channel first. */
function ahead(lidar: Lidar, ego: Pose = EGO): { distance: number; z: number }[] {
  const column = [];
  for (let i = 0; i < lidar.count; i++) {
    const dx = lidar.positions[i * 3] - ego.x;
    const dy = lidar.positions[i * 3 + 1] - ego.y;
    const along = dx * Math.cos(ego.heading) + dy * Math.sin(ego.heading);
    const across = dy * Math.cos(ego.heading) - dx * Math.sin(ego.heading);
    if (along > 0 && Math.abs(across) < 0.001 * along) {
      column.push({ distance: along, z: lidar.positions[i * 3 + 2] });
    }
  }
  return column;
}

const near = (value: number, expected: number) => Math.abs(value - expected) < TOLERANCE;

test("without buildings only the ground answers, and the sky does not", () => {
  const lidar = new Lidar([], []);
  const count = lidar.scan(EGO, []);
  assert.equal(count, lidar.count);
  assert.equal(count % 720, 0);
  const column = ahead(lidar);
  assert.ok(column.every(({ z }) => Math.abs(z) < 0.05));
  // The lowest channel looks down 22 degrees from 1.9 m.
  assert.ok(near(column[0].distance, 1.9 / Math.tan((22 * Math.PI) / 180)));
});

test("a wall is hit at its distance, up to its height", () => {
  const lidar = new Lidar([wall(20, 3)], []);
  lidar.scan(EGO, []);
  const hits = ahead(lidar).filter(({ z }) => z > 0.1);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every(({ distance, z }) => near(distance, 20) && z < 3.05));
});

test("walls beyond the range are not seen", () => {
  const lidar = new Lidar([wall(RANGE + 1, 30)], []);
  lidar.scan(EGO, []);
  assert.ok(ahead(lidar).every(({ z }) => z < 0.1));
});

test("the scan turns and moves with the ego", () => {
  const ego: Pose = { x: 1200, y: -800, heading: 2.1 };
  const lidar = new Lidar([], []);
  const at = (d: number) => ({
    x: ego.x + d * Math.cos(ego.heading),
    y: ego.y + d * Math.sin(ego.heading),
  });
  const { x, y } = at(12.4);
  lidar.scan(ego, [car(x, y, ego.heading)]);
  const hits = ahead(lidar, ego).filter(({ z }) => z > 0.1);
  assert.ok(hits.length > 0);
  assert.ok(hits.every(({ distance }) => distance > 9.9 && distance < 14.9));
  assert.ok(hits.some(({ distance }) => near(distance, 10)));
});

test("a car hides the foot of the wall behind it, and rays over its roof reach the wall", () => {
  const lidar = new Lidar([wall(30, 12)], []);
  lidar.scan(EGO, [car(12.4)]);
  const column = ahead(lidar);
  const onWall = column.filter(({ distance }) => near(distance, 30));
  const onRear = column.filter(({ distance, z }) => near(distance, 10) && z > 0.1);
  assert.ok(onRear.length >= 6);
  assert.ok(onRear.every(({ z }) => z < 1.52));
  assert.ok(onWall.length >= 8);
  // Down over the front edge of the roof (14.8 m away, 1.5 m up) to the wall.
  assert.ok(onWall.every(({ z }) => z > 1.9 - (0.4 / 14.8) * 30 - 0.02));
  assert.ok(onWall.some(({ z }) => z < 1.9), "a falling ray clears the car");
});

test("a falling ray lands on a roof it cannot clear", () => {
  const lidar = new Lidar([], []);
  lidar.scan(EGO, [car(17)]);
  const roof = ahead(lidar).filter(({ distance, z }) => z > 0.1 && distance > 14.8);
  assert.ok(roof.length > 0);
  assert.ok(roof.every(({ distance, z }) => near(z, 1.5) && distance < 19.6));
});

test("posts are thin and a metre tall", () => {
  const lidar = new Lidar([], [[8, 0]]);
  lidar.scan(EGO, []);
  const hits = [];
  for (let i = 0; i < lidar.count; i++) {
    if (lidar.positions[i * 3 + 2] > 0.1) hits.push(lidar.positions.slice(i * 3, i * 3 + 3));
  }
  assert.ok(hits.length >= 5);
  assert.ok(hits.every(([x, y, z]) => near(x, 7.9) && Math.abs(y) < 0.15 && z < 1.02));
});
