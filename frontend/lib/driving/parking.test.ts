import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findSpaces,
  overlaps,
  parkedCars,
  parkingBays,
  parkingPath,
  TURN_RADIUS,
  type ParkingSpace,
} from "./parking.ts";
import type { Drive, Point, Pose } from "./world.ts";

const LOT: Point[] = [[0, 20], [50, 20], [50, 52], [0, 52], [0, 20]];

const base: Drive = {
  id: "t",
  title: "t",
  road: "Main",
  recorded_at: "",
  source: "",
  origin: [127, 37.5],
  speed_limit_kmh: 50,
  hz: 1,
  path: [[-200, 0], [200, 0]],
  progress: [0, 400],
  speed: [10, 10],
  raw: [],
  lanes: 4,
  lane_index: 2,
  lane_width: 3.2,
  route_signals: [],
  oncoming: [],
  roads: [
    { name: "Side", oneway: false, lanes: 2, lanes_tagged: false, line: [[-100, -40], [100, -40]] },
    { name: "Cross", oneway: false, lanes: 2, lanes_tagged: false, line: [[0, -80], [0, -20]] },
  ],
  junctions: [[0, -40]],
  signals: [],
  crossings: [[50, -40]],
  buildings: [{ h: 9, d: 40, ring: [[-60, -36], [-40, -36], [-40, -30], [-60, -30]] }],
  landmarks: [],
  bus_stops: [],
  subway: [],
  parking: [LOT],
  footage: null,
};

test("bays fill the car park in two rows round an aisle", () => {
  const bays = parkingBays(base);
  // 32 m deep: rows at 0-5, 11-16, 16-21, 27-32; 20 bays of 2.5 m in each.
  assert.equal(bays.length, 80);
  for (const { center: [x, y] } of bays) assert.ok(x > 0 && x < 50 && y > 20 && y < 52);
});

test("parked cars do not overlap and keep clear", () => {
  const cars = parkedCars(base);
  assert.deepEqual(parkedCars({ ...base }), cars); // seeded by position
  const inLot = cars.filter((c) => c.pose.y > 20);
  assert.ok(inLot.length > 48 && inLot.length < 72, `${inLot.length} of 80 bays`);
  const kerb = cars.filter((c) => c.pose.y < 0);
  assert.ok(kerb.length > 15);
  cars.forEach((a, i) => cars.slice(i + 1).forEach((b) => assert.ok(!overlaps(a, b))));
  for (const { pose: { x, y }, width } of kerb) {
    assert.ok(Math.hypot(x, y + 40) >= 11.5, "junction");
    assert.ok(Math.hypot(x - 50, y + 40) >= 5.5, "crossing");
    if (Math.abs(y + 40) < 8) assert.ok(Math.abs(y + 40) - width / 2 >= 3.2, "on Side");
    assert.ok(!(x > -62 && x < -38 && y > -36), "in the building");
  }
});

test("no more than 400 cars, the nearest to the path", () => {
  const roads = Array.from({ length: 30 }, (_, i) => ({
    name: `r${i}`, oneway: true, lanes: 1, lanes_tagged: false,
    line: [[-200, 20 + i * 12], [200, 20 + i * 12]] as Point[],
  }));
  const cars = parkedCars({ ...base, roads, junctions: [], crossings: [], buildings: [], parking: [] });
  assert.equal(cars.length, 400);
  assert.ok(cars.every((c) => c.pose.y < 120));
});

test("no car parks", () => {
  const drive = { ...base, parking: [] };
  assert.deepEqual(parkingBays(drive), []);
  assert.ok(parkedCars(drive).every((c) => c.pose.y < 0));
});

test("free bays are the ones without a box", () => {
  const cars = parkedCars(base);
  const ego = { x: 25, y: 15, heading: 0 };
  const truth = parkingBays(base)
    .filter(({ center: [x, y] }) => Math.hypot(x - ego.x, y - ego.y) <= 40)
    .filter(({ center: [x, y] }) => !cars.some((c) => Math.hypot(c.pose.x - x, c.pose.y - y) < 1));
  const found = findSpaces(ego, cars, base).filter((s) => s.kind === "perpendicular");
  assert.ok(truth.length > 0);
  assert.equal(found.length, truth.length);
  for (const [i, space] of found.entries()) {
    assert.ok(space.fits);
    assert.ok(i === 0 || found[i - 1].distance <= space.distance);
  }
});

test("kerb gaps between boxes", () => {
  const drive = { ...base, parking: [], junctions: [], crossings: [], buildings: [] };
  const box = (x: number, y = -44.3) => ({
    id: x, kind: "car" as const, pose: { x, y, heading: 0 }, length: 4.5, width: 1.9, height: 1.5,
  });
  const ego = { x: 30, y: -40, heading: 0 };
  // Gaps of 7 m, 4.5 m and 0.5 m; a car in the lane between them does not count.
  const boxes = [box(20), box(31.5), box(40.5), box(45.5), box(26, -41.6)];
  const found = findSpaces(ego, boxes, drive);
  assert.deepEqual(
    found.map((s) => [Math.round(s.pose.x * 10) / 10, Math.round(s.length * 10) / 10, s.fits]),
    [[25.8, 7, true], [36, 4.5, false]],
  );
  assert.ok(Math.abs(found[0].pose.y + 44.3) < 0.01);
  assert.deepEqual(findSpaces(ego, [], drive), []);
});

const space = (pose: Pose): ParkingSpace => ({
  id: 0, pose, length: 6, width: 2.5, kind: "parallel", fits: true, distance: 0,
});
const turn = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));

test("the path ends in the space and never turns tighter than the car can", () => {
  let seed = 1;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let found = 0;
  for (let n = 0; n < 2000; n++) {
    const ego = { x: next() * 10, y: next() * 10, heading: next() * 6 - 3 };
    const goal = { x: next() * 30 - 10, y: next() * 30 - 10, heading: next() * 6 - 3 };
    const path = parkingPath(ego, space(goal));
    assert.ok(path.length, "within 60 m");
    found++;
    const end = path[path.length - 1];
    assert.ok(Math.hypot(end.x - goal.x, end.y - goal.y) < 1e-6 && turn(end.heading - goal.heading) < 1e-6);
    for (let i = 1; i < path.length; i++) {
      const step = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
      // The centre, 1.5 m ahead of the rear axle, covers a little more than the axle.
      assert.ok(step < 0.266, `step ${step}`);
      const centre = Math.hypot(TURN_RADIUS, 1.5);
      assert.ok(turn(path[i].heading - path[i - 1].heading) <= step / centre + 1e-3, "curvature");
    }
  }
  assert.equal(found, 2000);
});

test("simple and impossible manoeuvres", () => {
  const ego = { x: 0, y: 0, heading: 0 };
  const straight = parkingPath(ego, space({ x: 5, y: 0, heading: 0 }));
  assert.equal(straight.length, 21);
  assert.ok(parkingPath(ego, space({ x: -5, y: 0, heading: 0 })).every((p) => p.x <= 1e-9));
  assert.deepEqual(parkingPath(ego, space({ x: 80, y: 0, heading: 0 })), []);
});

test("the occupied ego bay is excluded from free spaces", () => {
  const spot = findSpaces({ x: 25, y: 15, heading: 0 }, [], base)[0];
  assert.ok(spot);
  assert.ok(!findSpaces(spot.pose, [], base).some(s => s.id === spot.id));
});
