/**
 * Where the car goes for a given steering angle, what it would touch first, and whether
 * the next lane is free.
 *
 * The car is a kinematic bicycle with its axles centred on the body: no tyre slip, so
 * speed limits how far the wheels may turn instead. Units and axes as in world.ts.
 */

import {
  EGO_MODEL,
  safeGap,
  sampleAt,
  type Track,
  SIZES,
  stoppingDistance,
  type Box,
  type Building,
  type Drive,
  type Frame,
  type Point,
  type Pose,
} from "./world.ts";

export interface PredictedPath {
  /** Centre of the car, one pose every `step` seconds, starting now. */
  poses: Pose[];
  step: number;
  /** Outer edges of the ground the body sweeps, for drawing. */
  left: Point[];
  right: Point[];
}

export interface Impact {
  /** Seconds from now. */
  time: number;
  /** Where the two outlines first touch. */
  point: Point;
  target: { kind: Box["kind"] | "building"; id: number };
  /** Speed of one relative to the other at contact, m/s. */
  closing: number;
}

export interface LaneChange {
  safe: boolean;
  /** Short English reason when not safe, for the panel: "Car alongside", "No lane". */
  reason: string | null;
  gapAhead: number | null;
  gapBehind: number | null;
}

/** A box on the ground; a wall is one with no width. */
export type Rect = Pick<Box, "pose" | "length" | "width">;

/** Hyundai Ioniq 5, metres. */
export const WHEELBASE = 3;
/** Largest angle of the road wheels, radians: gives its 6 m turning radius. */
export const MAX_STEER = 0.6;

const [LENGTH, WIDTH] = SIZES[EGO_MODEL];
/** Body behind the rear axle, and ahead of the front one. */
const OVERHANG = (LENGTH - WHEELBASE) / 2;

/* ----------------------------------------------------------------- driving */

/** Road-wheel radians per second: a quick turn of the steering wheel. */
const STEER_RATE = 0.7;
/** Sideways acceleration most drivers stay under on a dry road, m/s2. */
const LATERAL_MAX = 4;
const THROTTLE = 3;
const BRAKE = 8;
const ROLLING = 0.15;
/** Air resistance per (m/s)2: half of density x drag area / mass. */
const AIR = 0.00023;
const FORWARD_MAX = 185 / 3.6;
const REVERSE_MAX = 3;

/** `speed` is negative in reverse. `wheel` is the angle of the road wheels, positive left. */
export interface CarState extends Pose {
  speed: number;
  wheel: number;
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), high);

/** How far the road wheels may turn at this speed, radians. */
export function steerLimit(speed: number): number {
  return Math.min(MAX_STEER, Math.atan((WHEELBASE * LATERAL_MAX) / speed ** 2));
}

/** Turn of the car per metre its centre travels. */
function curvature(wheel: number): number {
  const slope = Math.tan(wheel);
  return slope / Math.hypot(WHEELBASE, (WHEELBASE / 2) * slope);
}

/** Moves the body centre `distance` metres along the exact arc. */
function advance(from: Pose, distance: number, wheel: number): Pose {
  const half = (distance * curvature(wheel)) / 2;
  const chord = Math.abs(half) < 1e-9 ? distance : (distance * Math.sin(half)) / half;
  // The centre sits ahead of the rear axle, so it moves at an angle to the body.
  const direction = from.heading + Math.atan(Math.tan(wheel) / 2) + half;
  return {
    x: from.x + chord * Math.cos(direction),
    y: from.y + chord * Math.sin(direction),
    heading: from.heading + 2 * half,
  };
}

function nextSpeed(speed: number, pedal: number, dt: number): number {
  if (speed !== 0 && pedal * speed <= 0) {
    // Coasting or braking ends at a stop; only the next step may change direction.
    const slowing = ROLLING + AIR * speed ** 2 + BRAKE * Math.abs(pedal);
    if (slowing * dt >= Math.abs(speed)) return 0;
    return speed - Math.sign(speed) * slowing * dt;
  }
  const drag = Math.sign(speed) * (ROLLING + AIR * speed ** 2);
  return clamp(speed + (THROTTLE * pedal - drag) * dt, -REVERSE_MAX, FORWARD_MAX);
}

/** `steer` and `pedal` run from -1 to 1: right to left, and full brake to full throttle. */
export function stepCar(state: CarState, steer: number, pedal: number, dt: number): CarState {
  const speed = nextSpeed(state.speed, clamp(pedal, -1, 1), dt);
  const limit = steerLimit(speed);
  const turn = clamp(steer, -1, 1) * limit - state.wheel;
  const wheel = clamp(
    state.wheel + clamp(turn, -STEER_RATE * dt, STEER_RATE * dt),
    -limit,
    limit,
  );
  return { ...advance(state, ((state.speed + speed) / 2) * dt, wheel), speed, wheel };
}

/* -------------------------------------------------------------- prediction */

/** Guide lines reach at least this far, metres, as on a parking camera. */
const MIN_REACH = 6;

/** A point given in the car's own axes: `along` forward, `left` to its left. */
function onBody(pose: Pose, along: number, left: number): Point {
  const cos = Math.cos(pose.heading);
  const sin = Math.sin(pose.heading);
  return [pose.x + along * cos - left * sin, pose.y + along * sin + left * cos];
}

/**
 * `steer` is the angle of the road wheels in radians, as in `CarState.wheel`, and is held.
 * Only visual guides extend beyond the actual travel distance.
 */
export function predictPath(
  ego: Pose,
  speed: number,
  steer: number,
  horizon = 4,
  step = 0.1,
): PredictedPath {
  const v = Math.max(Math.abs(speed), MIN_REACH / horizon) * (speed < 0 ? -1 : 1);
  const limit = steerLimit(speed);
  const wheel = clamp(steer, -limit, limit);
  if (!(horizon > 0 && step > 0 && Number.isFinite(horizon / step))) {
    throw new RangeError("Invalid prediction interval");
  }
  const count = Math.max(1, Math.ceil(horizon / step));
  step = horizon / count;
  const arc = (velocity: number) => Array.from({ length: count + 1 }, (_, i) =>
    advance(ego, velocity * step * i, wheel),
  );
  const poses = arc(speed);
  const guides = v === speed ? poses : arc(v);
  const forward = v < 0 ? guides.toReversed() : guides;
  const first = forward[0];
  const last = forward[forward.length - 1];
  const out = wheel > 0 ? -1 : 1;
  // The front outer corner runs widest. Before it, the tail swings out past the car's side.
  const radius = WHEELBASE / Math.tan(Math.abs(wheel));
  const tail =
    Math.abs(wheel) < 1e-6 ? WIDTH / 2 : Math.hypot(OVERHANG, radius + WIDTH / 2) - radius;
  const outer = [
    onBody(first, -LENGTH / 2, (out * WIDTH) / 2),
    onBody(first, -WHEELBASE / 2, out * tail),
    ...forward.map((pose) => onBody(pose, LENGTH / 2, (out * WIDTH) / 2)),
  ];
  // Inside the turn the body cuts in deepest at the rear axle.
  const inner = [
    onBody(first, -LENGTH / 2, (-out * WIDTH) / 2),
    ...forward.map((pose) => onBody(pose, -WHEELBASE / 2, (-out * WIDTH) / 2)),
    onBody(last, LENGTH / 2, (-out * WIDTH) / 2),
  ];
  if (v < 0) {
    outer.reverse();
    inner.reverse();
  }
  return out > 0
    ? { poses, step, left: outer, right: inner }
    : { poses, step, left: inner, right: outer };
}

/* --------------------------------------------------------------- collision */

type Motion = Pick<PredictedPath, "poses" | "step">;

export function replayMotion(drive: Drive, path: Track, time: number): Motion {
  const step = 0.1;
  const poses = Array.from({ length: 41 }, (_, i) =>
    path.at(sampleAt(drive.progress, (time + i * step) * drive.hz)),
  );
  return { poses, step };
}

function turnBetween(from: Pose, to: Pose): number {
  const angle = to.heading - from.heading;
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

const CELL = 10;

interface Wall extends Rect {
  /** Index of the building. */
  id: number;
}

/** Building outlines in a square grid, so a query only sees the walls around it. */
export class WallIndex {
  private readonly cells = new Map<number, Wall[]>();

  constructor(buildings: readonly Building[], barriers: readonly Wall[] = []) {
    for (const wall of barriers) {
      const { x, y } = wall.pose;
      const r = Math.hypot(wall.length, wall.width) / 2;
      for (const key of cellsIn(x - r, y - r, x + r, y + r)) {
        const cell = this.cells.get(key);
        if (cell) cell.push(wall);
        else this.cells.set(key, [wall]);
      }
    }
    buildings.forEach(({ ring }, id) => {
      ring.forEach(([ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length];
        const length = Math.hypot(bx - ax, by - ay);
        if (length === 0) return;
        const pose = {
          x: (ax + bx) / 2,
          y: (ay + by) / 2,
          heading: Math.atan2(by - ay, bx - ax),
        };
        const wall = { id, pose, length, width: 0 };
        for (const key of cellsIn(
          Math.min(ax, bx),
          Math.min(ay, by),
          Math.max(ax, bx),
          Math.max(ay, by),
        )) {
          const cell = this.cells.get(key);
          if (cell) cell.push(wall);
          else this.cells.set(key, [wall]);
        }
      });
    });
  }

  /** Adds every wall within `radius` of the pose, and some a little further, to `found`. */
  near({ x, y }: Pose, radius: number, found = new Set<Wall>()): Set<Wall> {
    if (this.cells.size === 0) return found;
    for (const key of cellsIn(x - radius, y - radius, x + radius, y + radius)) {
      for (const wall of this.cells.get(key) ?? []) found.add(wall);
    }
    return found;
  }
}

function cellsIn(minX: number, minY: number, maxX: number, maxY: number): number[] {
  const keys: number[] = [];
  for (let i = Math.floor(minX / CELL); i <= Math.floor(maxX / CELL); i++) {
    for (let j = Math.floor(minY / CELL); j <= Math.floor(maxY / CELL); j++) {
      keys.push(i * 1e6 + j);
    }
  }
  return keys;
}

/** Outlines may overlap this much, metres, before the contact is noticed. */
const TOLERANCE = 0.01;

/**
 * Separating axis test: the widest gap between two rectangles along any of their sides.
 * Never more than their true distance, and negative only when they overlap.
 */
function separation(
  a: { length: number; width: number },
  ax: number,
  ay: number,
  aHeading: number,
  b: Rect,
): number {
  const aCos = Math.cos(aHeading);
  const aSin = Math.sin(aHeading);
  const bCos = Math.cos(b.pose.heading);
  const bSin = Math.sin(b.pose.heading);
  const cos = Math.abs(aCos * bCos + aSin * bSin);
  const sin = Math.abs(aCos * bSin - aSin * bCos);
  const dx = b.pose.x - ax;
  const dy = b.pose.y - ay;
  return Math.max(
    Math.abs(dx * aCos + dy * aSin) - (a.length + b.length * cos + b.width * sin) / 2,
    Math.abs(dy * aCos - dx * aSin) - (a.width + b.length * sin + b.width * cos) / 2,
    Math.abs(dx * bCos + dy * bSin) - (b.length + a.length * cos + a.width * sin) / 2,
    Math.abs(dy * bCos - dx * bSin) - (b.width + a.length * sin + a.width * cos) / 2,
  );
}

const EGO = { length: LENGTH, width: WIDTH };
const EGO_REACH = Math.hypot(LENGTH, WIDTH) / 2;

/** Physical contacts use world geometry even when perception or warnings are off. */
export class ManualPhysics {
  private previous = new Map<string, { actual: Pose; recorded: Pose }>();
  contact = false;

  reset() {
    this.previous.clear();
    this.contact = false;
  }

  step(car: CarState, steer: number, pedal: number, dt: number, frame: Frame,
    fixed: readonly Rect[], walls: WallIndex): CarState {
    const desired = stepCar(car, steer, pedal, dt);
    const travel = Math.hypot(desired.x - car.x, desired.y - car.y);
    const radius = EGO_REACH + travel;
    const nearby = (b: Rect) => Math.hypot(b.pose.x - car.x, b.pose.y - car.y)
      <= radius + Math.hypot(b.length, b.width) / 2;
    const solids: Rect[] = [...walls.near(car, radius), ...fixed.filter(nearby)];
    const next = new Map<string, { actual: Pose; recorded: Pose }>();
    let sweep = travel + Math.abs(turnBetween(car, desired)) * EGO_REACH;
    const moving = [...frame.actors, ...frame.oncoming, ...frame.people].flatMap((actor) => {
      const key = actor.kind + ":" + actor.id;
      const end = actor.pose;
      const prior = this.previous.get(key);
      const wrapped = prior && Math.hypot(end.x - prior.recorded.x, end.y - prior.recorded.y) > 20;
      const start = !prior || wrapped ? end : prior.actual;
      next.set(key, { actual: end, recorded: end });
      const distance = Math.hypot(end.x - start.x, end.y - start.y);
      const turn = turnBetween(start, end);
      const extent = Math.hypot(actor.length, actor.width) / 2;
      const reach = radius + distance + extent;
      if ((start.x - car.x) ** 2 + (start.y - car.y) ** 2 > reach ** 2) return [];
      // A blocked vehicle can catch up gradually after the driver backs away.
      const fraction = Math.min(1, (Math.abs(actor.speed) + 5) * dt / Math.max(distance, 1e-9));
      sweep = Math.max(sweep, (distance + Math.abs(turn) * extent) * fraction);
      actor.pose = { ...start };
      next.set(key, { actual: actor.pose, recorded: end });
      return [{ actor, start, end, turn, fraction, stopped: false }];
    });
    this.previous = next;
    this.contact = false;
    // Each body advances at most 4 cm before the next oriented-box check.
    const steps = Math.max(1, Math.ceil(sweep / 0.04));
    let state = car;
    let blocked = false;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const candidate = blocked ? state : {
        x: car.x + (desired.x - car.x) * f,
        y: car.y + (desired.y - car.y) * f,
        heading: car.heading + turnBetween(car, desired) * f,
        wheel: desired.wheel, speed: desired.speed,
      };
      const gap = (a: Pose, b: Rect) => separation(EGO, a.x, a.y, a.heading, b);
      const hits = (b: Rect) => {
        const after = gap(candidate, b);
        return after < 0.025 && after < gap(state, b);
      };
      if (!blocked && (solids.some(hits) || moving.some(({ actor }) => hits(actor)))) {
        blocked = this.contact = true;
        state = { ...state, wheel: desired.wheel, speed: 0 };
      } else state = candidate;
      for (const item of moving) {
        if (item.stopped) continue;
        const { actor, start, end, turn, fraction } = item;
        const pose = actor.pose;
        const before = gap(state, actor);
        const { x, y, heading } = pose;
        pose.x = start.x + (end.x - start.x) * f * fraction;
        pose.y = start.y + (end.y - start.y) * f * fraction;
        pose.heading = start.heading + turn * f * fraction;
        const after = gap(state, actor);
        if (after < 0.025 && after < before) {
          Object.assign(pose, { x, y, heading });
          item.stopped = this.contact = true;
          actor.speed = 0;
          if ("braking" in actor) actor.braking = true;
        }
      }
    }
    return state;
  }
}

/**
 * Seconds until the ego first touches a rectangle moving at a constant velocity, or null
 * if that is not before `limit`.
 *
 * Each step is no longer than the gap divided by the fastest it can close, so nothing is
 * jumped over at any speed.
 */
function firstContact(
  { poses, step }: Motion,
  maxSpeed: number,
  target: Rect,
  vx: number,
  vy: number,
  limit: number,
): number | null {
  // Math.hypot is many times slower than Math.sqrt, and this is the hot loop.
  const reach = EGO_REACH + Math.sqrt(target.length ** 2 + target.width ** 2) / 2;
  const horizon = Math.min(limit, (poses.length - 1) * step);
  const moved = { ...target, pose: { ...target.pose } };
  let t = 0;
  while (t < horizon) {
    const i = Math.min(Math.floor(t / step + 1e-9), poses.length - 2);
    const from = poses[i];
    const to = poses[i + 1];
    const egoVx = (to.x - from.x) / step;
    const egoVy = (to.y - from.y) / step;
    const since = t - i * step;
    const x = from.x + egoVx * since;
    const y = from.y + egoVy * since;
    moved.pose.x = target.pose.x + vx * t;
    moved.pose.y = target.pose.y + vy * t;

    // Far apart, circles will do. Bound speed across all segments.
    const apart = Math.sqrt((moved.pose.x - x) ** 2 + (moved.pose.y - y) ** 2) - reach;
    if (apart > 0) {
      const fastest = maxSpeed + Math.sqrt(vx ** 2 + vy ** 2);
      t += Math.max(apart, TOLERANCE) / fastest;
      continue;
    }
    const spin = turnBetween(from, to) / step;
    const gap = separation(EGO, x, y, from.heading + spin * since, moved);
    if (gap <= 0) return t;
    const fastest =
      Math.sqrt((egoVx - vx) ** 2 + (egoVy - vy) ** 2) + Math.abs(spin) * EGO_REACH;
    // The ego's direction changes at the next pose, and with it the closing speed.
    t = Math.min(t + Math.max(gap, TOLERANCE) / fastest, (i + 1) * step);
  }
  return null;
}

/** Position of a point in a rectangle's own axes. */
function inside({ pose }: Rect, [x, y]: Point): Point {
  const cos = Math.cos(pose.heading);
  const sin = Math.sin(pose.heading);
  const dx = x - pose.x;
  const dy = y - pose.y;
  return [dx * cos + dy * sin, dy * cos - dx * sin];
}

/** Corners of `a` that lie on or in `b`. */
function touchingCorners(a: Rect, b: Rect): Point[] {
  const slack = 2 * TOLERANCE;
  return [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]
    .map(([i, j]) => onBody(a.pose, (i * a.length) / 2, (j * a.width) / 2))
    .filter((corner) => {
      const [along, left] = inside(b, corner);
      return Math.abs(along) <= b.length / 2 + slack && Math.abs(left) <= b.width / 2 + slack;
    });
}

/** Middle of the stretch where two touching rectangles meet, on the outline of `a`. */
function contactPoint(a: Rect, b: Rect): Point {
  const corners = [...touchingCorners(a, b), ...touchingCorners(b, a)];
  // Boxes that already overlap crosswise at the start have no corner in each other.
  if (corners.length === 0) corners.push([b.pose.x, b.pose.y]);
  const mean = (axis: 0 | 1) => corners.reduce((sum, c) => sum + c[axis], 0) / corners.length;
  let [along, left] = inside(a, [mean(0), mean(1)]);
  along = clamp(along, -a.length / 2, a.length / 2);
  left = clamp(left, -a.width / 2, a.width / 2);
  if (a.length / 2 - Math.abs(along) < a.width / 2 - Math.abs(left)) {
    along = (Math.sign(along) * a.length) / 2;
  } else {
    left = (Math.sign(left) * a.width) / 2;
  }
  return onBody(a.pose, along, left);
}

export function predictImpact(
  path: Motion,
  movers: readonly { box: Box; vx: number; vy: number }[],
  walls: WallIndex,
): Impact | null {
  const { poses, step } = path;
  let stride = 0;
  for (let i = 1; i < poses.length; i++) {
    const prev = poses[i - 1];
    stride = Math.max(stride, Math.hypot(poses[i].x - prev.x, poses[i].y - prev.y));
  }
  let time = Infinity;
  let hit: { rect: Rect; vx: number; vy: number; target: Impact["target"] } | null = null;

  for (const { box, vx, vy } of movers) {
    const t = firstContact(path, stride / step, box, vx, vy, time);
    if (t === null) continue;
    time = t;
    hit = { rect: box, vx, vy, target: { kind: box.kind, id: box.id } };
  }

  const near = new Set<Wall>();
  // Poses are a stride apart, so half of one on either side leaves no ground unseen.
  for (const pose of poses) walls.near(pose, EGO_REACH + stride / 2, near);
  for (const wall of near) {
    const t = firstContact(path, stride / step, wall, 0, 0, time);
    if (t === null) continue;
    time = t;
    hit = { rect: wall, vx: 0, vy: 0, target: { kind: "building", id: wall.id } };
  }
  if (!hit) return null;

  const i = Math.min(Math.floor(time / step), poses.length - 2);
  const part = time / step - i;
  const from = poses[i];
  const to = poses[i + 1];
  const { rect, vx, vy, target } = hit;
  const ego = {
    ...EGO,
    pose: {
      x: from.x + (to.x - from.x) * part,
      y: from.y + (to.y - from.y) * part,
      heading: from.heading + turnBetween(from, to) * part,
    },
  };
  const other = {
    ...rect,
    pose: { ...rect.pose, x: rect.pose.x + vx * time, y: rect.pose.y + vy * time },
  };
  return {
    time,
    point: contactPoint(ego, other),
    target,
    closing: Math.hypot((to.x - from.x) / step - vx, (to.y - from.y) / step - vy),
  };
}

/* ------------------------------------------------------------- lane change */

/** Cars further along the road than this do not matter to a lane change, metres. */
const SIGHT = 150;

/** Nearest place on a line: distance along it, metres to its right, its direction there. */
function nearestOn(line: readonly Point[], x: number, y: number) {
  let best = { s: 0, right: 0, heading: 0, index: 0 };
  let nearest = Infinity;
  let start = 0;
  for (let i = 1; i < line.length; i++) {
    const ax = line[i - 1][0];
    const ay = line[i - 1][1];
    const bx = line[i][0];
    const by = line[i][1];
    const length = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
    if (length === 0) continue;
    const ux = (bx - ax) / length;
    const uy = (by - ay) / length;
    // Cars past either end still count, straight on from it.
    const d = clamp(
      (x - ax) * ux + (y - ay) * uy,
      i === 1 ? -Infinity : 0,
      i === line.length - 1 ? Infinity : length,
    );
    const distance = (x - ax - ux * d) ** 2 + (y - ay - uy * d) ** 2;
    if (distance < nearest) {
      nearest = distance;
      best = {
        s: start + d,
        right: (x - ax) * uy - (y - ay) * ux,
        heading: Math.atan2(uy, ux),
        index: i,
      };
    }
    start += length;
  }
  return best;
}

/** The part of the path in sight of the car, which keeps the search for each actor short. */
function pathAround(path: readonly Point[], { x, y }: Pose): readonly Point[] {
  const inSight = ([px, py]: Point) => (px - x) ** 2 + (py - y) ** 2 < SIGHT ** 2;
  const { index } = nearestOn(path, x, y);
  let from = index - 1;
  let to = index;
  while (from > 0 && inSight(path[from])) from--;
  while (to < path.length - 1 && inSight(path[to])) to++;
  return path.slice(from, to + 1);
}

/**
 * Everything is measured from the poses, not from `Actor.lane` and `Actor.gap`, which are
 * relative to the recorded car: in manual mode `frame.ego` may be somewhere else.
 */
// shortcut: assumes the ego follows the recorded direction, revisit if U-turns are allowed.
export function assessLaneChange(
  frame: Frame,
  drive: Drive,
  side: "left" | "right",
): LaneChange {
  const road = pathAround(drive.path, frame.ego);
  const ego = nearestOn(road, frame.ego.x, frame.ego.y);
  const lane = Math.round(ego.right / drive.lane_width) + (side === "left" ? -1 : 1);
  const index = drive.lane_index + lane;
  if (index < 0 || index >= drive.lanes) {
    return { safe: false, reason: "No lane", gapAhead: null, gapBehind: null };
  }

  let gapAhead: number | null = null;
  let gapBehind: number | null = null;
  let alongside: string | null = null;
  let ahead: string | null = null;
  let behind: string | null = null;
  for (const actor of frame.actors) {
    const place = nearestOn(road, actor.pose.x, actor.pose.y);
    if (Math.round(place.right / drive.lane_width) !== lane) continue;
    const name = actor.kind[0].toUpperCase() + actor.kind.slice(1);
    const lead = place.s - ego.s;
    if (Math.abs(lead) > SIGHT) continue;
    const gap = Math.abs(lead) - (LENGTH + actor.length) / 2;
    // Negative when it comes towards us.
    const speed = actor.speed * Math.cos(actor.pose.heading - place.heading);
    if (gap < 0) {
      alongside = `${name} alongside`;
    } else if (lead > 0) {
      gapAhead = Math.min(gap, gapAhead ?? Infinity);
      const needed =
        speed < 0
          ? stoppingDistance(frame.speed) + stoppingDistance(-speed)
          : safeGap(frame.speed, speed);
      if (gap < needed) ahead = `${name} too close ahead`;
    } else {
      gapBehind = Math.min(gap, gapBehind ?? Infinity);
      if (gap < safeGap(Math.max(speed, 0), frame.speed)) behind = `${name} too close behind`;
    }
  }
  const reason = alongside ?? ahead ?? behind;
  return { safe: reason === null, reason, gapAhead, gapBehind };
}
