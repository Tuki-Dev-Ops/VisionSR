import assert from "node:assert/strict";
import test from "node:test";
import { ManualPhysics, WallIndex, type CarState } from "./planner.ts";
import { EGO_MODEL, SIZES, type Actor, type Frame } from "./world.ts";

const walls = new WallIndex([]);
const half = SIZES[EGO_MODEL][0] / 2;
const car = (speed: number): CarState => ({ x: 0, y: 0, heading: 0, speed, wheel: 0 });
function traffic(x?: number, y = 0, heading = 0) {
  const actors: Actor[] = x === undefined ? [] : [{
    id: 1, kind: "car", pose: { x, y, heading }, length: 4, width: 2, speed: 25,
  } as Actor];
  return { actors, people: [], oncoming: [] } as unknown as Frame;
}

test("manual throttle cannot push through another car, but reverse can release it", () => {
  const physics = new ManualPhysics();
  let state = car(50);
  for (let i = 0; i < 20; i++) {
    state = physics.step(state, 0, 1, 0.1, traffic(6), [], walls);
  }
  assert.ok(physics.contact);
  assert.equal(state.speed, 0);
  assert.ok(state.x + half < 4 && state.x + half > 3.9);
  const reverse = physics.step(state, 0, -1, 0.1, traffic(6), [], walls);
  assert.ok(reverse.x < state.x);
});

test("incoming traffic stops at the side of a stationary car", () => {
  const physics = new ManualPhysics();
  for (let y = 6; y >= -30; y -= 2) {
    const frame = traffic(0, y, -Math.PI / 2);
    physics.step(car(0), 0, 0, 0.1, frame, [], walls);
    assert.ok(frame.actors[0].pose.y >= 2 + SIZES[EGO_MODEL][1] / 2);
    if (y <= 2) assert.equal(frame.actors[0].speed, 0);
  }
});

test("reverse into a parked vehicle and high speed crossing of a thin wall", () => {
  const physics = new ManualPhysics();
  const parked = traffic(-half - 2.15).actors;
  const reverse = physics.step(car(-3), 0, -1, 0.1, traffic(), parked, walls);
  assert.equal(reverse.speed, 0);
  assert.ok(reverse.x > -0.15);
  const fence = new WallIndex([{ ring: [[3, -4], [3, 4]], d: 0, h: 2 }]);
  const fast = physics.step(car(50), 0, 1, 0.1, traffic(), [], fence);
  assert.equal(fast.speed, 0);
  assert.ok(fast.x + half < 3);
});

test("a vehicle in the adjacent lane does not block driving", () => {
  const state = new ManualPhysics().step(car(20), 0, 1, 0.1, traffic(1, 3.3), [], walls);
  assert.ok(state.x > 2);
});
