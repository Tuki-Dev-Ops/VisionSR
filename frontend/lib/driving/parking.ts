/**
 * Where cars stand, which spaces are free, and how to get into one.
 *
 * Where cars are parked is recorded nowhere, so parked cars are SIMULATED, seeded by
 * position so every run is the same. `findSpaces` only looks at the boxes it is given.
 */
import { EGO_MODEL, SIZES, Track } from "./world.ts";
import type { Box, Drive, Point, Pose } from "./world.ts";

export interface ParkingSpace {
  id: number;
  /** Where the car would stand, facing the way it would end up. */
  pose: Pose;
  length: number;
  width: number;
  kind: "parallel" | "perpendicular";
  /** Whether the ego fits, with room to open a door. */
  fits: boolean;
  /** Metres from the ego. */
  distance: number;
}

export type ParkedCar = Box & { model: string; color: string };

export interface ParkingBay {
  center: Point;
  /** The way a parked car faces: towards the aisle, as reversing in is the habit in Korea. */
  heading: number;
  length: number;
  width: number;
}

/* Korean standard perpendicular bay and two-way aisle, metres. */
const BAY_LENGTH = 5;
const BAY_WIDTH = 2.5;
const AISLE = 6;
const BAY_TAKEN = 0.75;

const KERB_PITCH = 6;
const KERB_TAKEN = 0.65;
/** The parallel parking strip lies just outside the drawn carriageway. */
const KERB_GAP = 0.1;
const STRIP = 2;
const JUNCTION_CLEAR = 12;
const CROSSING_CLEAR = 6;

const MAX_CARS = 400;
/** Above any id the traffic uses. */
const FIRST_ID = 10_000;
const RANGE = 40;
/** A shorter gap is just the space between two parked cars. */
const MIN_GAP = 4;
const [EGO_LENGTH, EGO_WIDTH] = SIZES[EGO_MODEL];
const PARALLEL_NEED = EGO_LENGTH + 1.2;
/** Room to open a door beside a bay neighbour, both sides together. */
const DOOR_ROOM = 0.4;

/* Only models short enough for a 5 m bay (and a little over, as real ones are). */
const MODELS = [
  "hyundai-avante", "hyundai-sonata", "hyundai-grandeur", "hyundai-tucson",
  "hyundai-santafe", "hyundai-palisade", "hyundai-ioniq5", "kia-k5", "kia-sportage",
  "kia-sorento", "kia-morning", "kia-ray", "genesis-g80", "tesla-model3",
];
const COLORS = ["#f2f3f4", "#15171a", "#8b9097", "#3b4248", "#a7acb3", "#26354a", "#8e1f26"];

/* ---------------------------------------------------------------- geometry */

type Rect = { pose: Pose; length: number; width: number };

/** 0 to 1, fixed by where on the map it is asked. */
function random(x: number, y: number, salt: number): number {
  let h = Math.imul(Math.round(x * 10), 0x27d4eb2d) ^ Math.imul(Math.round(y * 10), 0x165667b1);
  h = Math.imul(h ^ (h >>> 15) ^ salt, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function pointToSegment(px: number, py: number, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.min(Math.max(((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1), 0), 1);
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}

/** Distance from the segment to the rectangle; 0 when they touch. */
function segmentToRect(a: Point, b: Point, rect: Rect): number {
  const { x, y, heading } = rect.pose;
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const ax = (a[0] - x) * c + (a[1] - y) * s;
  const ay = (a[1] - y) * c - (a[0] - x) * s;
  const bx = (b[0] - x) * c + (b[1] - y) * s;
  const by = (b[1] - y) * c - (b[0] - x) * s;
  const hl = rect.length / 2;
  const hw = rect.width / 2;
  // Liang-Barsky: is any part of the segment inside?
  let from = 0;
  let to = 1;
  for (const [p, q] of [[ax - bx, ax + hl], [bx - ax, hl - ax], [ay - by, ay + hw], [by - ay, hw - ay]]) {
    if (p === 0) {
      if (q < 0) from = 2;
    } else if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
  }
  if (from <= to) return 0;
  const outside = (px: number, py: number) =>
    Math.hypot(Math.max(Math.abs(px) - hl, 0), Math.max(Math.abs(py) - hw, 0));
  let best = Math.min(outside(ax, ay), outside(bx, by));
  for (const cx of [-hl, hl]) {
    for (const cy of [-hw, hw]) {
      best = Math.min(best, pointToSegment(cx, cy, [ax, ay], [bx, by]));
    }
  }
  return best;
}

function inRing(x: number, y: number, ring: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inside = !inside;
  }
  return inside;
}

export function corners({ pose, length, width }: Rect): Point[] {
  const c = Math.cos(pose.heading);
  const s = Math.sin(pose.heading);
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => [
    pose.x + (i * length * c - j * width * s) / 2,
    pose.y + (i * length * s + j * width * c) / 2,
  ]);
}

function overlapsRing(rect: Rect, ring: readonly Point[]): boolean {
  return (
    inRing(rect.pose.x, rect.pose.y, ring) ||
    ring.some((a, i) => segmentToRect(a, ring[(i + 1) % ring.length], rect) === 0)
  );
}

/** Separating axes: two rectangles overlap unless one of their four sides parts them. */
export function overlaps(a: Rect, b: Rect): boolean {
  const dx = b.pose.x - a.pose.x;
  const dy = b.pose.y - a.pose.y;
  const reach = (a.length + a.width + b.length + b.width) / 2;
  if (Math.abs(dx) > reach || Math.abs(dy) > reach) return false;
  const c = Math.abs(Math.cos(b.pose.heading - a.pose.heading));
  const s = Math.abs(Math.sin(b.pose.heading - a.pose.heading));
  const within = (one: Rect, other: Rect) => {
    const cos = Math.cos(one.pose.heading);
    const sin = Math.sin(one.pose.heading);
    return (
      Math.abs(dx * cos + dy * sin) < (one.length + other.length * c + other.width * s) / 2 &&
      Math.abs(dy * cos - dx * sin) < (one.width + other.length * s + other.width * c) / 2
    );
  };
  return within(a, b) && within(b, a);
}

/** Things filed by the squares their bounds touch. */
class Grid<T> {
  private readonly cells = new Map<number, T[]>();
  private readonly size: number;

  constructor(size = 20) {
    this.size = size;
  }

  add(item: T, points: readonly Point[], pad = 0): void {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    this.visit(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad, (key) => {
      const cell = this.cells.get(key);
      if (cell) cell.push(item);
      else this.cells.set(key, [item]);
    });
  }

  near(x: number, y: number, radius: number): Set<T> {
    const found = new Set<T>();
    this.visit(x - radius, y - radius, x + radius, y + radius, (key) => {
      for (const item of this.cells.get(key) ?? []) found.add(item);
    });
    return found;
  }

  private visit(x0: number, y0: number, x1: number, y1: number, each: (key: number) => void): void {
    const { size } = this;
    for (let i = Math.floor(x0 / size); i <= Math.floor(x1 / size); i++) {
      for (let j = Math.floor(y0 / size); j <= Math.floor(y1 / size); j++) each(i * 100_000 + j);
    }
  }
}

/* ------------------------------------------------------------- the ground */

interface Strip {
  a: Point;
  b: Point;
  half: number;
}

/** What nothing may park on: every carriageway and every building. */
function obstructions(drive: Drive): (rect: Rect) => boolean {
  const roads = new Grid<Strip>();
  const addRoad = (a: Point, b: Point, half: number) => roads.add({ a, b, half }, [a, b], half);
  for (const road of drive.roads) {
    for (let i = 1; i < road.line.length; i++) {
      addRoad(road.line[i - 1], road.line[i], (road.lanes * drive.lane_width) / 2);
    }
  }
  // The driven road as the scene draws it, around the ego lane.
  if (drive.path.length > 1) {
    const track = new Track(drive.path);
    const middle = (drive.lanes / 2 - drive.lane_index - 0.5) * drive.lane_width;
    let last: Point | null = null;
    for (let s = 0; s < track.length + 5; s += 5) {
      const { x, y } = track.at(Math.min(s, track.length), middle);
      if (last) addRoad(last, [x, y], (drive.lanes * drive.lane_width) / 2);
      last = [x, y];
    }
  }
  const buildings = new Grid<Point[]>();
  for (const { ring } of drive.buildings) buildings.add(ring, ring);

  return (rect) => {
    const { x, y } = rect.pose;
    const radius = Math.hypot(rect.length, rect.width) / 2;
    for (const { a, b, half } of roads.near(x, y, radius)) {
      if (segmentToRect(a, b, rect) < half) return true;
    }
    for (const ring of buildings.near(x, y, radius)) if (overlapsRing(rect, ring)) return true;
    return false;
  };
}

function bayRect(bay: ParkingBay, length = bay.length, width = bay.width): Rect {
  return { pose: { x: bay.center[0], y: bay.center[1], heading: bay.heading }, length, width };
}

/** Rows of bays either side of 6 m aisles, aligned with the outline's longest edge. */
function layBays(drive: Drive, blocked: (rect: Rect) => boolean): ParkingBay[] {
  const bays: ParkingBay[] = [];
  const placed = new Grid<ParkingBay>();
  for (const ring of drive.parking ?? []) {
    if (ring.length < 3) continue;
    let from = ring[0];
    let angle = 0;
    let longest = 0;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length > longest) {
        longest = length;
        from = a;
        angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      }
    });
    const local = (): Point[] => {
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      return ring.map(([x, y]) => [(x - from[0]) * c + (y - from[1]) * s, (y - from[1]) * c - (x - from[0]) * s]);
    };
    // Turn round if needed, so the outline lies on the positive side of that edge.
    if (local().reduce((sum, p) => sum + p[1], 0) < 0) angle += Math.PI;
    const us = local().map((p) => p[0]);
    const vs = local().map((p) => p[1]);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const repeat = 2 * BAY_LENGTH + AISLE;
    for (let m = Math.floor(Math.min(...vs) / repeat); m * repeat < Math.max(...vs); m++) {
      // Below the aisle cars face up to it, above it they face down.
      for (const [row, turn] of [[0, Math.PI / 2], [BAY_LENGTH + AISLE, -Math.PI / 2]]) {
        const v = m * repeat + row + BAY_LENGTH / 2;
        for (let k = Math.floor(Math.min(...us) / BAY_WIDTH); k * BAY_WIDTH < Math.max(...us); k++) {
          const u = (k + 0.5) * BAY_WIDTH;
          const bay: ParkingBay = {
            center: [from[0] + u * c - v * s, from[1] + u * s + v * c],
            heading: angle + turn,
            length: BAY_LENGTH,
            width: BAY_WIDTH,
          };
          // Shrunk a touch, so a bay may lie along the outline or against its neighbour.
          const core = bayRect(bay, BAY_LENGTH - 0.1, BAY_WIDTH - 0.1);
          if (!corners(core).every(([x, y]) => inRing(x, y, ring))) continue;
          if (blocked(core)) continue;
          const near = placed.near(...bay.center, BAY_LENGTH);
          if ([...near].some((other) => overlaps(core, bayRect(other)))) continue;
          bays.push(bay);
          placed.add(bay, corners(bayRect(bay)));
        }
      }
    }
  }
  return bays;
}

/* ------------------------------------------------------------------ kerbs */

/** One side of a minor road, measured in metres along the road line. */
interface Kerb {
  id: number;
  track: Track;
  line: Point[];
  /** Metres right of the line to the middle of the parking strip. */
  offset: number;
  /** Cars on this side face against the line. */
  backwards: boolean;
  /** Stretches where parking is allowed. */
  open: [number, number][];
}

function findKerbs(drive: Drive, blocked: (rect: Rect) => boolean): Kerb[] {
  const clear = ({ x, y }: Pose) =>
    drive.junctions.every((p) => Math.hypot(p[0] - x, p[1] - y) >= JUNCTION_CLEAR) &&
    drive.crossings.every((p) => Math.hypot(p[0] - x, p[1] - y) >= CROSSING_CLEAR);
  const kerbs: Kerb[] = [];
  for (const road of drive.roads) {
    if (road.lanes > 2 || road.name === drive.road || road.line.length < 2) continue;
    const track = new Track(road.line);
    for (const side of [1, -1]) {
      const offset = side * ((road.lanes * drive.lane_width) / 2 + KERB_GAP + STRIP / 2);
      const open: [number, number][] = [];
      for (let s = 0.25; s < track.length; s += 0.5) {
        const pose = track.at(s, offset);
        if (!clear(pose) || blocked({ pose, length: 0.5, width: STRIP })) continue;
        const last = open[open.length - 1];
        if (last && s - last[1] < 0.3) last[1] = s + 0.25;
        else open.push([s - 0.25, s + 0.25]);
      }
      if (open.length === 0) continue;
      kerbs.push({ id: kerbs.length, track, line: road.line, offset, backwards: side < 0 && !road.oneway, open });
    }
  }
  return kerbs;
}

function kerbPose(kerb: Kerb, s: number, offset = kerb.offset): Pose {
  const pose = kerb.track.at(s, offset);
  if (kerb.backwards) pose.heading += Math.PI;
  return pose;
}

/** Where a point lies against a road line: metres along it and metres to its right. */
function project(line: readonly Point[], x: number, y: number): { s: number; right: number; heading: number } {
  let best = Infinity;
  const found = { s: 0, right: 0, heading: 0 };
  let along = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const dx = line[i][0] - ax;
    const dy = line[i][1] - ay;
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    const u = ((x - ax) * dx + (y - ay) * dy) / length;
    const t = Math.min(Math.max(u, 0), length);
    const distance = Math.hypot(x - ax - (dx * t) / length, y - ay - (dy * t) / length);
    if (distance < best) {
      best = distance;
      found.s = along + t;
      found.right = ((x - ax) * dy - (y - ay) * dx) / length;
      found.heading = Math.atan2(dy, dx);
    }
    along += length;
  }
  return found;
}

/* ----------------------------------------------------------------- per drive */

interface Ground {
  bays: ParkingBay[];
  bayGrid: Grid<number>;
  /** Per bay: its middle, where anything occupies it, and the room the ego needs. */
  cores: Rect[];
  roomy: Rect[];
  kerbs: Kerb[];
  kerbGrid: Grid<Kerb>;
  blocked: (rect: Rect) => boolean;
  cars?: ParkedCar[];
}

const grounds = new WeakMap<Drive, Ground>();

function groundOf(drive: Drive): Ground {
  let ground = grounds.get(drive);
  if (ground) return ground;
  const blocked = obstructions(drive);
  const bays = layBays(drive, blocked);
  const kerbs = findKerbs(drive, blocked);
  const cores = bays.map((bay) => bayRect(bay, bay.length - 0.2, 1.5));
  const roomy = bays.map((bay) => bayRect(bay, bay.length - 0.2, EGO_WIDTH + DOOR_ROOM));
  const bayGrid = new Grid<number>(8);
  bays.forEach((bay, i) => bayGrid.add(i, [bay.center]));
  const kerbGrid = new Grid<Kerb>();
  for (const kerb of kerbs) {
    for (let i = 1; i < kerb.line.length; i++) {
      kerbGrid.add(kerb, [kerb.line[i - 1], kerb.line[i]], Math.abs(kerb.offset));
    }
  }
  ground = { bays, bayGrid, cores, roomy, kerbs, kerbGrid, blocked };
  grounds.set(drive, ground);
  return ground;
}

export function parkingBays(drive: Drive): ParkingBay[] {
  return groundOf(drive).bays;
}

/** A simulated car, its model and colour fixed by the spot it stands on. */
function car(x: number, y: number) {
  const model = MODELS[Math.floor(random(x, y, 2) * MODELS.length)];
  const [length, width, height] = SIZES[model];
  const color = COLORS[Math.floor(random(x, y, 3) * COLORS.length)];
  return { kind: "car" as const, model, color, length, width, height };
}

/** SIMULATED parked cars, at most 400, nearest the driven path first. */
export function parkedCars(drive: Drive): ParkedCar[] {
  const ground = groundOf(drive);
  if (ground.cars) return ground.cars;
  const wanted: ParkedCar[] = [];
  for (const { center: [x, y], heading } of ground.bays) {
    if (random(x, y, 1) < BAY_TAKEN) wanted.push({ id: 0, pose: { x, y, heading }, ...car(x, y) });
  }
  for (const kerb of ground.kerbs) {
    for (const [from, to] of kerb.open) {
      for (let s = from + KERB_PITCH / 2; s <= to; s += KERB_PITCH) {
        const { x, y } = kerb.track.at(s, kerb.offset);
        if (random(x, y, 1) >= KERB_TAKEN) continue;
        const spec = car(x, y);
        const along = s + (random(x, y, 4) - 0.5) * 0.6;
        // Flush with the road side of the strip, so a narrow car keeps the same kerb gap.
        const offset = kerb.offset - (Math.sign(kerb.offset) * (STRIP - spec.width)) / 2;
        const pose = kerbPose(kerb, along, offset);
        const probe = { pose, length: spec.length, width: spec.width };
        // The slot was checked point by point; the whole body must be clear on a bend too.
        if (!ground.blocked(probe)) wanted.push({ id: 0, pose, ...spec });
      }
    }
  }

  const fromPath = ({ pose: { x, y } }: ParkedCar) => {
    let best = Infinity;
    for (let i = 1; i < drive.path.length; i++) {
      best = Math.min(best, pointToSegment(x, y, drive.path[i - 1], drive.path[i]));
    }
    return best;
  };
  const sorted = wanted.map((c) => ({ c, d: fromPath(c) })).sort((a, b) => a.d - b.d);
  const cars: ParkedCar[] = [];
  const placed = new Grid<ParkedCar>();
  for (const { c } of sorted) {
    if (cars.length === MAX_CARS) break;
    if ([...placed.near(c.pose.x, c.pose.y, 6)].some((other) => overlaps(c, other))) continue;
    c.id = FIRST_ID + cars.length;
    cars.push(c);
    placed.add(c, [[c.pose.x, c.pose.y]]);
  }
  ground.cars = cars;
  return cars;
}

/* ------------------------------------------------------------------ spaces */

/**
 * Free spaces within 40 m, judged from the boxes perceived now. A bay or gap whose
 * occupant was not perceived (hidden from the sensor) reads as free.
 */
export function findSpaces(ego: Pose, obstacles: readonly Box[], drive: Drive): ParkingSpace[] {
  const ground = groundOf(drive);
  const near = obstacles.filter(
    (o) => Math.abs(o.pose.x - ego.x) < RANGE + 20 && Math.abs(o.pose.y - ego.y) < RANGE + 20,
  );
  const spaces: ParkingSpace[] = [];
  const own = { pose: ego, length: EGO_LENGTH, width: EGO_WIDTH };
  const add = (id: number, pose: Pose, length: number, width: number, kind: ParkingSpace["kind"], fits: boolean) => {
    const distance = Math.hypot(pose.x - ego.x, pose.y - ego.y);
    if (distance <= RANGE && !overlaps(own, { pose, length, width })) spaces.push({ id, pose, length, width, kind, fits, distance });
  };

  // Looked up box by box: far fewer pairs than testing every bay against every box.
  const taken = new Set<number>();
  const narrowed = new Set<number>();
  for (const o of near) {
    // Centres further apart than this cannot overlap.
    const reach = (BAY_LENGTH + BAY_WIDTH + o.length + o.width) / 2;
    for (const i of ground.bayGrid.near(o.pose.x, o.pose.y, reach)) {
      // Something in the middle of a bay occupies it; something over its side only narrows it.
      if (overlaps(ground.cores[i], o)) taken.add(i);
      else if (overlaps(ground.roomy[i], o)) narrowed.add(i);
    }
  }
  for (const i of ground.bayGrid.near(ego.x, ego.y, RANGE)) {
    if (taken.has(i)) continue;
    const { length, width } = ground.bays[i];
    const fits = length >= EGO_LENGTH && !narrowed.has(i);
    add(i, { ...ground.roomy[i].pose }, length, width, "perpendicular", fits);
  }

  for (const kerb of ground.kerbGrid.near(ego.x, ego.y, RANGE)) {
    // Stretches of this strip that perceived boxes stand on.
    const stood: [number, number][] = [];
    for (const { pose, length, width } of near) {
      const at = project(kerb.line, pose.x, pose.y);
      const c = Math.abs(Math.cos(pose.heading - at.heading));
      const s = Math.abs(Math.sin(pose.heading - at.heading));
      const across = s * length + c * width;
      // 0.2 m of overlap is forgiven, so traffic in the lane does not count.
      if (Math.abs(at.right - kerb.offset) > (STRIP + across) / 2 - 0.2) continue;
      const half = (c * length + s * width) / 2;
      stood.push([at.s - half, at.s + half]);
    }
    stood.sort((a, b) => a[0] - b[0]);
    // Only between two boxes: an empty kerb is no sign that parking happens there.
    let end = stood[0]?.[1] ?? 0;
    for (let i = 1; i < stood.length; i++) {
      for (const [from, to] of kerb.open) {
        const low = Math.max(end, from);
        const length = Math.min(stood[i][0], to) - low;
        if (length < MIN_GAP) continue;
        // A long gap holds several cars.
        const slots = Math.max(1, Math.floor(length / PARALLEL_NEED));
        const each = length / slots;
        for (let k = 0; k < slots; k++) {
          const s = low + (k + 0.5) * each;
          const id = FIRST_ID * (kerb.id + 1) + Math.floor(s / MIN_GAP);
          add(id, kerbPose(kerb, s), each, STRIP, "parallel", each >= PARALLEL_NEED);
        }
      }
      end = Math.max(end, stood[i][1]);
    }
  }
  return spaces.sort((a, b) => a.distance - b.distance);
}

/* -------------------------------------------------------------------- path */

const WHEELBASE = 3;
const MAX_STEER = (35 * Math.PI) / 180;
export const TURN_RADIUS = WHEELBASE / Math.tan(MAX_STEER);
const PATH_STEP = 0.25;
const MAX_PATH = 60;

/** steer: 1 left, 0 straight, -1 right. length: in turning radii, negative in reverse. */
type Segment = [steer: number, length: number];

const wrap = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
const EPS = 1e-9;
/** The same angle as a turn in the word's own direction, 0 to 2 pi. */
const turned = (angle: number) => angle - 2 * Math.PI * Math.floor((angle + EPS) / (2 * Math.PI));

/* The base words of Reeds & Shepp (1990), from the origin to (x, y, phi) with radius 1. */

function lsl(x: number, y: number, phi: number): Segment[] {
  const u = Math.hypot(x - Math.sin(phi), y - 1 + Math.cos(phi));
  const t = Math.atan2(y - 1 + Math.cos(phi), x - Math.sin(phi));
  return [[1, turned(t)], [0, u], [1, turned(phi - t)]];
}

function lsr(x: number, y: number, phi: number): Segment[] | null {
  const xi = x + Math.sin(phi);
  const eta = y - 1 - Math.cos(phi);
  const square = xi * xi + eta * eta;
  if (square < 4) return null;
  const u = Math.sqrt(square - 4);
  const t = turned(Math.atan2(eta, xi) + Math.atan2(2, u));
  return [[1, t], [0, u], [-1, turned(t - phi)]];
}

function lrl(x: number, y: number, phi: number): Segment[] | null {
  const xi = x - Math.sin(phi);
  const eta = y - 1 + Math.cos(phi);
  const distance = Math.hypot(xi, eta);
  if (distance > 4) return null;
  const u = -2 * Math.asin(distance / 4);
  const t = turned(Math.atan2(eta, xi) + u / 2 + Math.PI);
  return [[1, t], [-1, u], [1, wrap(phi - t + u)]];
}

/** The shortest CSC or CCC path, using the time-flip, reflection and backwards symmetries. */
function shortest(x: number, y: number, phi: number): Segment[] | null {
  let best: Segment[] | null = null;
  let length = Infinity;
  for (const backwards of [false, true]) {
    const bx = backwards ? x * Math.cos(phi) + y * Math.sin(phi) : x;
    const by = backwards ? x * Math.sin(phi) - y * Math.cos(phi) : y;
    for (const flip of [1, -1]) {
      for (const mirror of [1, -1]) {
        for (const word of [lsl, lsr, lrl]) {
          const found = word(bx * flip, by * mirror, phi * flip * mirror);
          if (!found) continue;
          const total = found.reduce((sum, [, d]) => sum + Math.abs(d), 0);
          if (total >= length) continue;
          length = total;
          const path = found.map(([steer, d]): Segment => [steer * mirror, d * flip]);
          best = backwards ? path.reverse() : path;
        }
      }
    }
  }
  return best;
}

/**
 * Forward and reverse arcs and straights (Reeds-Shepp) from the ego into the space, one
 * pose of the car's centre per 0.25 m or less, or [] if that takes 60 m or more.
 * Obstacles are ignored: this says the car can steer there, not that the way is clear.
 */
export function parkingPath(ego: Pose, space: ParkingSpace): Pose[] {
  // The rear axle is what follows the arcs; poses are of the centre, ahead of it.
  const rear = ({ x, y, heading }: Pose): Pose => ({
    x: x - (WHEELBASE / 2) * Math.cos(heading),
    y: y - (WHEELBASE / 2) * Math.sin(heading),
    heading,
  });
  const start = rear(ego);
  const goal = rear(space.pose);
  const c = Math.cos(start.heading);
  const s = Math.sin(start.heading);
  const dx = (goal.x - start.x) / TURN_RADIUS;
  const dy = (goal.y - start.y) / TURN_RADIUS;
  const path = shortest(dx * c + dy * s, dy * c - dx * s, wrap(goal.heading - start.heading));
  if (!path) return [];
  if (path.reduce((sum, [, d]) => sum + Math.abs(d), 0) * TURN_RADIUS >= MAX_PATH) return [];

  const poses: Pose[] = [{ ...ego }];
  let { x, y, heading } = start;
  for (const [steer, length] of path) {
    const steps = Math.ceil((Math.abs(length) * TURN_RADIUS) / PATH_STEP - EPS);
    for (let i = 0; i < steps; i++) {
      const turn = steer * (length / steps);
      // Along an arc the chord points half way through the turn.
      const chord = steer ? 2 * TURN_RADIUS * Math.sin(turn / 2) * steer : (length / steps) * TURN_RADIUS;
      x += chord * Math.cos(heading + turn / 2);
      y += chord * Math.sin(heading + turn / 2);
      heading += turn;
      poses.push({
        x: x + (WHEELBASE / 2) * Math.cos(heading),
        y: y + (WHEELBASE / 2) * Math.sin(heading),
        heading: wrap(heading),
      });
    }
  }
  return poses;
}
