import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessLaneChange,
  MAX_STEER,
  predictImpact,
  predictPath,
  replayMotion,
  steerLimit,
  stepCar,
  WallIndex,
  WHEELBASE,
  type CarState,
} from "./planner.ts";
import {
  EGO_MODEL,
  SIZES,
  Track,
  type Actor,
  type Box,
  type Building,
  type Drive,
  type Frame,
  type Point,
} from "./world.ts";

const [LENGTH, WIDTH] = SIZES[EGO_MODEL];
const origin = { x: 0, y: 0, heading: 0 };
const open = new WallIndex([]);

const near = (actual: number, expected: number, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);

const car = (x: number, y: number, heading = 0): Box => ({
  id: 7,
  kind: "car",
  pose: { x, y, heading },
  length: 4.8,
  width: 1.8,
  height: 1.5,
});

const person = (x: number, y: number): Box => ({
  id: 3,
  kind: "person",
  pose: { x, y, heading: Math.PI / 2 },
  length: 0.8,
  width: 0.66,
  height: 1.8,
});

const block = (x0: number, y0: number, x1: number, y1: number): Building => ({
  h: 10,
  d: 0,
  ring: [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ],
});

/* ------------------------------------------------------------------- path */

test("a straight path runs along the heading and is as wide as the car", () => {
  const path = predictPath({ x: 5, y: 1, heading: Math.PI / 2 }, 10, 0, 4, 0.1);
  assert.equal(path.poses.length, 41);
  near(path.poses[40].x, 5);
  near(path.poses[40].y, 41);
  for (const [x] of path.left) near(x, 5 - WIDTH / 2);
  for (const [x] of path.right) near(x, 5 + WIDTH / 2);
  near(path.left[0][1], 1 - LENGTH / 2);
  near(path.right.at(-1)![1], 41 + LENGTH / 2);
});

test("a held turn follows the bicycle model's circle", () => {
  for (const wheel of [0.3, -0.3]) {
    const rear = WHEELBASE / Math.tan(Math.abs(wheel));
    const side = Math.sign(wheel);
    const centre: Point = [-WHEELBASE / 2, side * rear];
    const from = ([x, y]: Point) => Math.hypot(x - centre[0], y - centre[1]);
    const path = predictPath(origin, 5, wheel);
    for (const { x, y } of path.poses) near(from([x, y]), Math.hypot(rear, WHEELBASE / 2));
    near(path.poses.at(-1)!.heading, (side * 20) / Math.hypot(rear, WHEELBASE / 2));

    const [inner, outer] = side > 0 ? [path.left, path.right] : [path.right, path.left];
    const front = Math.hypot(rear + WIDTH / 2, (WHEELBASE + LENGTH) / 2);
    for (const point of outer.slice(2)) near(from(point), front);
    for (const point of inner.slice(1, -1)) near(from(point), rear - WIDTH / 2);
    assert.equal(inner.length, outer.length);
  }
});

test("positive steering turns left, also when reversing", () => {
  const left = predictPath(origin, 5, 0.3).poses.at(-1)!;
  assert.ok(left.y > 0 && left.heading > 0);
  assert.ok(predictPath(origin, 5, -0.3).poses.at(-1)!.y < 0);
  const back = predictPath(origin, -2, 0.3).poses.at(-1)!;
  assert.ok(back.x < 0 && back.y > 0 && back.heading < 0);
});

test("the outline encloses every corner the body passes, forwards and backwards", () => {
  for (const speed of [4, -4]) {
    for (const wheel of [0, 0.5, -0.5]) {
      const { poses, left, right } = predictPath(origin, speed, wheel, 2, 0.02);
      const ring = [...left, ...right.toReversed()];
      for (const { x, y, heading } of poses) {
        for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          // Just inside the corner: the outline's chords cut millimetres off its arcs.
          const a = i * (LENGTH / 2 - 0.02);
          const b = j * (WIDTH / 2 - 0.02);
          const px = x + a * Math.cos(heading) - b * Math.sin(heading);
          const py = y + a * Math.sin(heading) + b * Math.cos(heading);
          assert.ok(contains(ring, px, py), `${speed} ${wheel}: ${px}, ${py}`);
        }
      }
    }
  }
});

function contains(ring: readonly Point[], x: number, y: number): boolean {
  let odd = false;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) odd = !odd;
  });
  return odd;
}

test("a parked car still gets guide lines, and a fast one cannot turn on the spot", () => {
  near(predictPath(origin, 0, 0).left.at(-1)![0], 6 + LENGTH / 2);
  const { heading } = predictPath(origin, 20, MAX_STEER, 1).poses.at(-1)!;
  assert.ok(heading * 20 <= 4.001, "sideways acceleration stays under the cap");
});

/* ----------------------------------------------------------------- impact */

test("head-on: time, point and closing speed", () => {
  const impact = predictImpact(
    predictPath(origin, 10, 0),
    [{ box: car(40, 0, Math.PI), vx: -10, vy: 0 }],
    open,
  )!;
  const gap = 40 - (LENGTH + 4.8) / 2;
  near(impact.time, gap / 20, 0.001);
  near(impact.point[0], impact.time * 10 + LENGTH / 2, 0.001);
  near(impact.point[1], 0, 0.001);
  near(impact.closing, 20);
  assert.deepEqual(impact.target, { kind: "car", id: 7 });
});

test("a crossing pedestrian is hit where their path meets the car", () => {
  const walker = { box: person(20, -4.6), vx: 0, vy: 1.5 };
  const impact = predictImpact(predictPath(origin, 10, 0), [walker], open)!;
  // The bumper is past by then: the walker steps into the car's right side.
  near(impact.time, (4.6 - 0.4 - WIDTH / 2) / 1.5, 0.002);
  assert.equal(impact.target.kind, "person");
  near(impact.point[1], -WIDTH / 2, 0.001);
  near(impact.closing, Math.hypot(10, 1.5));
  assert.equal(
    predictImpact(predictPath(origin, 10, 0), [{ ...walker, vy: 0.5 }], open),
    null,
    "a slower walker is still on the pavement when the car has passed",
  );
});

test("a near miss is a miss, and the same car a little closer is not", () => {
  const beside = (WIDTH + 1.8) / 2;
  const path = predictPath(origin, 20, 0);
  const oncoming = (y: number) => [{ box: car(80, y, Math.PI), vx: -20, vy: 0 }];
  assert.equal(predictImpact(path, oncoming(beside + 0.05), open), null);
  const clip = predictImpact(path, oncoming(beside - 0.05), open)!;
  near(clip.point[1], WIDTH / 2, 0.06);
});

test("steering decides whether a parked car is hit", () => {
  const parked = [{ box: car(15, 3.3), vx: 0, vy: 0 }];
  assert.equal(predictImpact(predictPath(origin, 6, 0), parked, open), null);
  assert.ok(predictImpact(predictPath(origin, 6, 0.08), parked, open));
  assert.equal(predictImpact(predictPath(origin, 6, -0.08), parked, open), null);
});

test("the first of several contacts is reported, whatever their order", () => {
  const movers = [30, 15, 22].map((x, id) => ({ box: { ...car(x, 0), id }, vx: 0, vy: 0 }));
  assert.equal(predictImpact(predictPath(origin, 10, 0), movers, open)!.target.id, 1);
});

test("a car already touching is reported at once", () => {
  const touching = [{ box: car((LENGTH + 4.8) / 2 - 0.01, 0), vx: 0, vy: 0 }];
  assert.equal(predictImpact(predictPath(origin, 0, 0), touching, open)!.time, 0);
});

test("walls stop the car, and distant ones do not", () => {
  const walls = new WallIndex([block(-50, 30, -40, 40), block(25, -40, 40, 35)]);
  const impact = predictImpact(predictPath(origin, 10, 0), [], walls)!;
  near(impact.time, (25 - LENGTH / 2) / 10, 0.002);
  near(impact.point[0], 25, 0.02);
  near(impact.point[1], 0, 0.02);
  assert.deepEqual(impact.target, { kind: "building", id: 1 });
  assert.equal(predictImpact(predictPath(origin, 10, 0), [], new WallIndex([block(0, 2, 30, 9)])), null);
});

test("nothing is jumped over at 80 km/h, even with coarse steps", () => {
  const v = 80 / 3.6;
  const path = predictPath(origin, v, 0, 4, 1);
  const thin = new WallIndex([block(50, -5, 50.1, 5)]);
  near(predictImpact(path, [], thin)!.time, (50 - LENGTH / 2) / v, 0.002);
  const scooter = { ...car(100, 0, Math.PI), length: 0.4, width: 0.4 };
  near(
    predictImpact(path, [{ box: scooter, vx: -v, vy: 0 }], open)!.time,
    (100 - LENGTH / 2 - 0.2) / (2 * v),
    0.002,
  );
});

/* ------------------------------------------------------------ lane change */

const drive = {
  path: [[0, 0], [500, 0], [1000, 0]],
  lanes: 4,
  lane_index: 2,
  lane_width: 3.3,
} as unknown as Drive;

const actor = (x: number, lane: number, speed: number): Actor => ({
  ...car(x, -lane * 3.3),
  model: "",
  color: "",
  speed,
  braking: false,
  lane,
  gap: 0,
  ttc: null,
  level: "clear",
});

const frame = (actors: Actor[], y = 0) =>
  ({ ego: { x: 100, y, heading: 0 }, speed: 15, actors }) as unknown as Frame;

test("a free lane is safe and other lanes do not matter", () => {
  const change = assessLaneChange(frame([actor(102, 1, 15), actor(110, 0, 15)]), drive, "left");
  assert.deepEqual(change, { safe: true, reason: null, gapAhead: null, gapBehind: null });
});

test("cars alongside, ahead and behind block a lane change", () => {
  const left = (x: number, speed: number) =>
    assessLaneChange(frame([actor(x, -1, speed)]), drive, "left");
  assert.equal(left(102, 15).reason, "Car alongside");
  assert.equal(left(112, 5).reason, "Car too close ahead");
  assert.equal(left(85, 25).reason, "Car too close behind");
  assert.equal(left(180, 15).safe, true);
  near(left(180, 15).gapAhead!, 80 - (LENGTH + 4.8) / 2);
  near(left(20, 15).gapBehind!, 80 - (LENGTH + 4.8) / 2);
  assert.equal(left(20, 15).safe, true);
});

test("a car coming the other way needs room for both to stop", () => {
  const oncoming = actor(140, -1, 15);
  oncoming.pose.heading = Math.PI;
  assert.equal(assessLaneChange(frame([oncoming]), drive, "left").safe, false);
  assert.equal(assessLaneChange(frame([actor(140, -1, 15)]), drive, "left").safe, true);
});

test("lanes that do not exist are refused, counted from where the car is now", () => {
  assert.equal(assessLaneChange(frame([]), drive, "right").safe, true);
  // One lane further right than recorded: the kerb lane.
  assert.equal(assessLaneChange(frame([], -3.3), drive, "right").reason, "No lane");
  assert.equal(assessLaneChange(frame([], 6.6), drive, "left").reason, "No lane");
});

/* ---------------------------------------------------------------- driving */

function run(state: CarState, steer: number, pedal: number, seconds: number): CarState {
  for (let i = 0; i < seconds * 50; i++) state = stepCar(state, steer, pedal, 0.02);
  return state;
}
const still: CarState = { ...origin, speed: 0, wheel: 0 };

test("full lock circles back to the start at the bicycle radius", () => {
  const start = { ...origin, speed: 0, wheel: MAX_STEER };
  let state: CarState = start;
  let widest = 0;
  // A short push, then coasting: slow enough that nothing limits the wheels.
  for (let i = 0; i < 1500 && state.heading < 2 * Math.PI; i++) {
    state = stepCar(state, 1, state.speed < 2 ? 0.2 : 0, 0.02);
    widest = Math.max(widest, Math.hypot(state.x, state.y));
  }
  const rear = WHEELBASE / Math.tan(MAX_STEER);
  near(widest, 2 * Math.hypot(rear, WHEELBASE / 2), 0.01);
  near(Math.hypot(state.x, state.y), 0, 0.05);
});

test("the wheels turn at a limited rate, less at speed", () => {
  const once = stepCar(still, 1, 0, 0.1);
  assert.ok(once.wheel > 0 && once.wheel < MAX_STEER / 4);
  near(run(still, 1, 0, 2).wheel, MAX_STEER);
  near(run(still, -5, 0, 2).wheel, -MAX_STEER);
  const fast = run({ ...still, speed: 25 }, 1, 0.2, 2);
  near(fast.wheel, steerLimit(fast.speed));
  assert.ok(fast.speed ** 2 * (Math.tan(fast.wheel) / WHEELBASE) <= 4.001);
});

test("braking stops the car before it can reverse", () => {
  const braked = stepCar({ ...still, speed: 0.5 }, 0, -1, 0.5);
  assert.equal(braked.speed, 0);
  assert.ok(stepCar(braked, 0, -1, 0.1).speed < 0);
  near(run(still, 0, -1, 10).speed, -3);
  assert.equal(stepCar({ ...still, speed: -0.5 }, 0, 1, 0.5).speed, 0);
  const stop = run({ ...still, speed: 80 / 3.6 }, 0, -1, 2.7);
  assert.ok(stop.speed >= 0 && stop.speed < 1 && stop.x < 32);
});

test("coasting slows down to a stop and stays there", () => {
  const coasting = run({ ...still, speed: 10 }, 0, 0, 1);
  assert.ok(coasting.speed < 10 && coasting.speed > 9);
  assert.equal(run({ ...still, speed: 1 }, 0, 0, 10).speed, 0);
  near(run(still, 0, 1, 120).speed, 185 / 3.6, 0.01);
});

test("parking guides do not accelerate the car into an obstacle", () => {
  const obstacle = [{ box: car((LENGTH + car(0, 0).length) / 2 + 3, 0), vx: 0, vy: 0 }];
  for (const speed of [0, 0.5]) {
    assert.equal(predictImpact(predictPath(origin, speed, 0), obstacle, open), null);
  }
  near(predictImpact(predictPath(origin, 1, 0), obstacle, open)!.time, 3, 0.02);
});

test("a stopped replay can accelerate into traffic", () => {
  const motion = replayMotion(
    { hz: 1, progress: [0, 0, 20, 30] } as Drive,
    new Track([[0, 0], [20, 0], [20, 10]]),
    0,
  );
  near(motion.poses.at(-1)!.y, 10);
  const obstacle = [{ box: car(LENGTH + 10, 0), vx: 0, vy: 0 }];
  near(predictImpact(motion, obstacle, open)!.time, 1.5, 0.01);
});
