import assert from "node:assert/strict";
import { test } from "node:test";
import { Lidar } from "./lidar.ts";
import { detect, Tracker, type TrackedObject } from "./perception.ts";
import type { ActorKind, Box, Building, Pose } from "./world.ts";

const DT = 0.1;
const SIZES: Record<string, readonly [number, number, number]> = {
  car: [4.7, 1.86, 1.6],
  bus: [11, 2.49, 3.4],
  scooter: [1.95, 0.75, 1.7],
  person: [0.8, 0.66, 1.81],
};

interface Mover extends Box {
  speed: number;
}

function mover(id: number, kind: ActorKind, x: number, y: number, heading: number, speed: number): Mover {
  const [length, width, height] = SIZES[kind];
  return { id, kind, pose: { x, y, heading }, length, width, height, speed };
}

function block(x: number, y: number, length: number, depth: number, h: number): Building {
  return {
    h,
    d: 0,
    ring: [[x, y], [x + length, y], [x + length, y + depth], [x, y + depth], [x, y]],
  };
}

function moved(actor: Mover, time: number): Mover {
  const { x, y, heading } = actor.pose;
  const d = actor.speed * time;
  return {
    ...actor,
    pose: { x: x + d * Math.cos(heading), y: y + d * Math.sin(heading), heading },
  };
}

const distance = (a: Pose, b: Pose) => Math.hypot(a.x - b.x, a.y - b.y);
const angle = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Returns above the ground that fell on a box. */
function returnsOn(box: Box, positions: Float32Array, count: number): number {
  const cos = Math.cos(box.pose.heading);
  const sin = Math.sin(box.pose.heading);
  let n = 0;
  for (let i = 0; i < count; i++) {
    const dx = positions[i * 3] - box.pose.x;
    const dy = positions[i * 3 + 1] - box.pose.y;
    if (
      positions[i * 3 + 2] > 0.2 &&
      Math.abs(dx * cos + dy * sin) < box.length / 2 + 0.1 &&
      Math.abs(dy * cos - dx * sin) < box.width / 2 + 0.1
    ) {
      n++;
    }
  }
  return n;
}

const BUILDINGS = Array.from({ length: 20 }, (_, i) => [
  block(i * 22 - 60, 14, 18, 12, 9 + (i % 4) * 6),
  block(i * 22 - 60, -26, 18, 12, 12 + (i % 3) * 8),
]).flat();

/** A four-lane street, with oncoming traffic, a crossing car and people on the pavement. */
const ACTORS: Mover[] = [
  mover(1, "car", 16, 0, 0, 9),
  mover(2, "car", 34, 0, 0, 10),
  mover(3, "car", 6, 3.3, 0, 11),
  mover(4, "car", 24, 3.3, 0, 8),
  mover(5, "bus", 28, -3.3, 0, 7),
  mover(6, "car", -12, 0, 0, 10),
  mover(7, "car", -9, -3.3, 0, 9.5),
  mover(8, "car", 90, 7, Math.PI, 12),
  mover(9, "car", 140, 7, Math.PI, 11),
  mover(10, "person", 30, -9, 0, 1.3),
  mover(11, "person", 45, -10, Math.PI, 1.2),
  mover(12, "person", 60, -9.5, 0, 1.4),
  mover(13, "person", 38, 11.5, Math.PI, 1.3),
  mover(14, "person", 70, -10, Math.PI, 1.1),
];

test("nothing on the road, nothing recognised: walls, posts and ground are not vehicles", () => {
  const lidar = new Lidar(BUILDINGS, [[8, 2], [12, 2], [16, 2], [10, -5]]);
  for (let x = 0; x < 100; x += 5) {
    const ego = { x, y: 0, heading: 0 };
    const count = lidar.scan(ego, []);
    assert.deepEqual(detect(lidar.positions, count, ego), []);
  }
});

test("a car is measured from the faces that show, wherever it stands and however it is turned", () => {
  const lidar = new Lidar([], []);
  const ego = { x: 300, y: -200, heading: 0.7 };
  for (let bearing = 0; bearing < 2 * Math.PI; bearing += 0.4) {
    for (const turn of [0, 0.35, -0.35]) {
      const heading = ego.heading + turn;
      const x = ego.x + 14 * Math.cos(bearing);
      const y = ego.y + 14 * Math.sin(bearing);
      const truth = mover(1, "car", x, y, heading, 0);
      const found = detect(lidar.positions, lidar.scan(ego, [truth]), ego);
      assert.equal(found.length, 1);
      assert.equal(found[0].kind, "car");
      assert.ok(distance(found[0].pose, truth.pose) < 0.3);
      // Front and rear look alike, so only the axis can be right.
      assert.ok(Math.abs(Math.sin(found[0].pose.heading - heading)) < 0.05);
    }
  }
});

test("street scene: objects are found where they are, at their speed, under one id", (t) => {
  const lidar = new Lidar(BUILDINGS, [[50, 1.7], [54, 1.7]]);
  const tracker = new Tracker();
  const ids = new Map<number, Set<number>>();
  let hits = 0;
  let missed = 0;
  let wrong = 0;
  let positionError = 0;
  let speedError = 0;
  let speeds = 0;
  let rightKind = 0;
  for (let time = 0; time < 12; time += DT) {
    const ego = { x: 10 * time, y: 0, heading: 0 };
    const truth = ACTORS.map((actor) => moved(actor, time));
    const count = lidar.scan(ego, truth);
    const tracks = tracker.update(ego, detect(lidar.positions, count, ego), DT);
    if (time < 1) continue;

    const free = new Set<TrackedObject>(tracks);
    for (const actor of truth) {
      const reach = actor.kind === "person" ? 1 : 2;
      let match: TrackedObject | null = null;
      for (const track of free) {
        const d = distance(track.pose, actor.pose);
        if (d < reach && (!match || d < distance(match.pose, actor.pose))) match = track;
      }
      if (match) free.delete(match);
      // Judged on what the sensor could see: near enough, and not hidden.
      if (distance(ego, actor.pose) > 50) continue;
      if (returnsOn(actor, lidar.positions, count) < 5) continue;
      if (!match) {
        missed++;
        continue;
      }
      hits++;
      positionError += distance(match.pose, actor.pose);
      if (match.kind === actor.kind) rightKind++;
      if (match.hits > 10) {
        speeds++;
        speedError += Math.hypot(
          match.vx - actor.speed * Math.cos(actor.pose.heading),
          match.vy - actor.speed * Math.sin(actor.pose.heading),
        );
        assert.ok(angle(match.pose.heading, actor.pose.heading) < 0.6, "faces where it goes");
      }
      if (!ids.has(actor.id)) ids.set(actor.id, new Set());
      ids.get(actor.id)!.add(match.id);
    }
    for (const track of free) if (distance(ego, track.pose) < 50) wrong++;
  }

  const precision = hits / (hits + wrong);
  const recall = hits / (hits + missed);
  t.diagnostic(
    `precision ${precision.toFixed(3)}, recall ${recall.toFixed(3)}, ` +
      `position ${(positionError / hits).toFixed(2)} m, ` +
      `velocity ${(speedError / speeds).toFixed(2)} m/s, kind ${(rightKind / hits).toFixed(3)}, ` +
      `ids ${[...ids].map(([id, seen]) => `${id}:${seen.size}`).join(" ")}`,
  );
  assert.ok(precision > 0.9);
  // Cars with only a strip of roof showing over the one in front account for the misses.
  assert.ok(recall > 0.85);
  assert.ok(positionError / hits < 0.35);
  assert.ok(speedError / speeds < 0.8);
  assert.ok(rightKind / hits > 0.9);
  for (const seen of ids.values()) assert.ok(seen.size <= 2);
});

function detection(x: number, y: number, kind: ActorKind = "car"): Box {
  return mover(0, kind, x, y, 0, 0);
}

test("a track needs three sightings, coasts through a gap and then dies", () => {
  const tracker = new Tracker();
  const ego = { x: 0, y: 0, heading: 0 };
  const see = (x: number) => tracker.update(ego, [detection(x, 3)], DT);
  assert.equal(see(10).length, 0);
  assert.equal(see(11).length, 0);
  const [born] = see(12);
  assert.equal(born.hits, 3);
  for (let x = 13; x < 25; x++) see(x);

  const [coasting] = tracker.update(ego, [], DT);
  assert.equal(coasting.id, born.id);
  assert.ok(Math.abs(coasting.pose.x - 25) < 0.3);
  assert.ok(Math.abs(coasting.vx - 10) < 0.5);
  assert.ok(coasting.confidence < 1);
  assert.equal(see(26)[0].id, born.id);

  for (let i = 0; i < 10; i++) tracker.update(ego, [], DT);
  assert.equal(tracker.update(ego, [], DT).length, 0);
});

test("the box turns to face the way it moves", () => {
  const tracker = new Tracker();
  const ego = { x: 0, y: 0, heading: 0 };
  let tracks: TrackedObject[] = [];
  for (let i = 0; i < 15; i++) tracks = tracker.update(ego, [detection(40 - i, 3)], DT);
  assert.ok(angle(tracks[0].pose.heading, Math.PI) < 0.05);
});

test("cars passing side by side keep their ids, and reset forgets them", () => {
  const tracker = new Tracker();
  const ego = { x: 0, y: 0, heading: 0 };
  const seen = [new Set<number>(), new Set<number>()];
  for (let i = 0; i < 40; i++) {
    const tracks = tracker.update(ego, [detection(i, 0), detection(40 - i, 3.3)], DT);
    for (const track of tracks) seen[track.pose.y < 1.65 ? 0 : 1].add(track.id);
  }
  assert.deepEqual(seen.map((ids) => ids.size), [1, 1]);
  tracker.reset();
  assert.deepEqual(tracker.update(ego, [], DT), []);
});
