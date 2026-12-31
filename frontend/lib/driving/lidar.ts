/**
 * A simulated spinning LiDAR on the roof of the ego car.
 *
 * Every ray is geometric: it stops at the first wall, box, post or the ground, so things
 * hide each other as they would on the road. The world is a set of upright shapes, which
 * lets one flat distance per azimuth serve all channels: each channel then only has to
 * ask whether it is above the top of the shape at that distance.
 */
import type { Box, Building, Point, Pose } from "./world.ts";

export const SENSOR_HEIGHT = 1.9;
export const RANGE = 80;
/** Rays per turn: one every half degree. */
export const COLUMNS = 720;
export const CHANNELS = 32;
export const COLUMN_STEP = (2 * Math.PI) / COLUMNS;

const LOWEST = (-22 * Math.PI) / 180;
const HIGHEST = (10 * Math.PI) / 180;
export const CHANNEL_STEP = (HIGHEST - LOWEST) / (CHANNELS - 1);
const NOISE = 0.02;
const POST_HEIGHT = 1;
const POST_WIDTH = 0.2;
const CELL = 20;

type Shape = Pick<Box, "pose" | "length" | "width" | "height">;

/** mulberry32: small, fast and the same on every run. */
function generator(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Normal range errors, drawn once: a prime length, so scans do not repeat each other. */
const ERRORS = new Float32Array(65521);
{
  const random = generator(1);
  for (let i = 0; i < ERRORS.length; i++) {
    const radius = Math.sqrt(-2 * Math.log(1 - random()));
    ERRORS[i] = NOISE * radius * Math.cos(2 * Math.PI * random());
  }
}

const columnCos = new Float64Array(COLUMNS);
const columnSin = new Float64Array(COLUMNS);
for (let i = 0; i < COLUMNS; i++) {
  columnCos[i] = Math.cos(i * COLUMN_STEP);
  columnSin[i] = Math.sin(i * COLUMN_STEP);
}

const slope = new Float64Array(CHANNELS);
const flatten = new Float64Array(CHANNELS);
/** What each channel meets on an empty road: the ground, or nothing (Infinity). */
const emptyRoad = new Float32Array(COLUMNS * CHANNELS);
for (let k = 0; k < CHANNELS; k++) {
  const elevation = LOWEST + CHANNEL_STEP * k;
  slope[k] = Math.tan(elevation);
  flatten[k] = Math.cos(elevation);
  const ground = slope[k] < 0 ? -SENSOR_HEIGHT / slope[k] : Infinity;
  for (let i = 0; i < COLUMNS; i++) emptyRoad[i * CHANNELS + k] = ground;
}

function wrap(angle: number): number {
  return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
}

export class Lidar {
  /** x, y, z of each return, in the map frame. */
  readonly positions = new Float32Array(COLUMNS * CHANNELS * 3);
  private filled = 0;

  /** ax, ay, bx, by, height for each wall. */
  private readonly walls: Float64Array;
  private readonly cells = new Map<number, number[]>();
  /** Scan in which a wall was last cast: long walls lie in several cells. */
  private readonly castIn: Uint32Array;
  private readonly posts: Shape[];

  /** Horizontal distance to the nearest hit, by column and then channel. */
  private readonly nearest = new Float32Array(COLUMNS * CHANNELS);
  private scans = 0;
  private error = 0;
  private ego: Pose = { x: 0, y: 0, heading: 0 };
  private cos = 1;
  private sin = 0;

  constructor(buildings: readonly Building[], posts: readonly Point[]) {
    const walls: number[] = [];
    for (const { ring, h } of buildings) {
      for (let i = 1; i < ring.length; i++) walls.push(...ring[i - 1], ...ring[i], h);
    }
    this.walls = Float64Array.from(walls);
    this.castIn = new Uint32Array(walls.length / 5);
    for (let w = 0; w < this.castIn.length; w++) this.index(w);
    this.posts = posts.map(([x, y]) => ({
      pose: { x, y, heading: 0 },
      length: POST_WIDTH,
      width: POST_WIDTH,
      height: POST_HEIGHT,
    }));
  }

  /** Returns in the last scan. */
  get count(): number {
    return this.filled;
  }

  scan(ego: Pose, boxes: readonly Box[]): number {
    this.ego = ego;
    this.cos = Math.cos(ego.heading);
    this.sin = Math.sin(ego.heading);
    this.scans++;
    this.nearest.set(emptyRoad);

    const reach = Math.ceil(RANGE / CELL);
    const cx = Math.floor(ego.x / CELL);
    const cy = Math.floor(ego.y / CELL);
    for (let i = cx - reach; i <= cx + reach; i++) {
      for (let j = cy - reach; j <= cy + reach; j++) {
        const cell = this.cells.get(cellKey(i, j));
        if (!cell) continue;
        for (let n = 0; n < cell.length; n++) {
          if (this.castIn[cell[n]] === this.scans) continue;
          this.castIn[cell[n]] = this.scans;
          this.castWall(cell[n] * 5);
        }
      }
    }
    for (let i = 0; i < boxes.length; i++) this.castBox(boxes[i]);
    for (let i = 0; i < this.posts.length; i++) this.castBox(this.posts[i]);
    return this.collect();
  }

  private index(wall: number): void {
    const [ax, ay, bx, by] = this.walls.subarray(wall * 5, wall * 5 + 4);
    for (let i = Math.floor(Math.min(ax, bx) / CELL); i <= Math.floor(Math.max(ax, bx) / CELL); i++) {
      for (let j = Math.floor(Math.min(ay, by) / CELL); j <= Math.floor(Math.max(ay, by) / CELL); j++) {
        const cell = this.cells.get(cellKey(i, j));
        if (cell) cell.push(wall);
        else this.cells.set(cellKey(i, j), [wall]);
      }
    }
  }

  private castWall(at: number): void {
    const { walls, nearest, ego, cos, sin } = this;
    const axe = walls[at] - ego.x;
    const aye = walls[at + 1] - ego.y;
    const bxe = walls[at + 2] - ego.x;
    const bye = walls[at + 3] - ego.y;
    const top = walls[at + 4] - SENSOR_HEIGHT;
    const ax = axe * cos + aye * sin;
    const ay = aye * cos - axe * sin;
    const ex = bxe * cos + bye * sin - ax;
    const ey = bye * cos - bxe * sin - ay;

    const start = Math.atan2(ay, ax);
    const turn = wrap(Math.atan2(ay + ey, ax + ex) - start);
    const first = Math.ceil(Math.min(start, start + turn) / COLUMN_STEP);
    const last = Math.floor(Math.max(start, start + turn) / COLUMN_STEP);
    const area = ax * ey - ay * ex;
    for (let i = first; i <= last; i++) {
      const column = (i + COLUMNS) % COLUMNS;
      const distance = area / (columnCos[column] * ey - columnSin[column] * ex);
      if (!(distance > 0 && distance < RANGE)) continue;
      const base = column * CHANNELS;
      // Channels rise, so the first one over the top ends the column.
      for (let k = 0; k < CHANNELS && distance * slope[k] <= top; k++) {
        if (distance < nearest[base + k]) nearest[base + k] = distance;
      }
    }
  }

  private castBox({ pose, length, width, height }: Shape): void {
    const { nearest, ego, cos, sin } = this;
    const dx = pose.x - ego.x;
    const dy = pose.y - ego.y;
    const radius = Math.hypot(length, width) / 2;
    const away = Math.hypot(dx, dy);
    if (away - radius > RANGE) return;

    // The sensor in the frame of the box.
    const boxCos = Math.cos(pose.heading);
    const boxSin = Math.sin(pose.heading);
    const ox = -(dx * boxCos + dy * boxSin);
    const oy = -(dy * boxCos - dx * boxSin);
    const halfLength = length / 2;
    const halfWidth = width / 2;
    if (Math.abs(ox) < halfLength && Math.abs(oy) < halfWidth) return;

    // Columns that can meet the circle around the box; close up, that is all of them.
    const middle = Math.atan2(dy * cos - dx * sin, dx * cos + dy * sin);
    const spread = away > radius ? Math.asin(radius / away) : Math.PI;
    const first = Math.ceil((middle - spread) / COLUMN_STEP);
    const last = Math.min(Math.floor((middle + spread) / COLUMN_STEP), first + COLUMNS - 1);
    const relCos = cos * boxCos + sin * boxSin;
    const relSin = sin * boxCos - cos * boxSin;
    const top = height - SENSOR_HEIGHT;

    for (let i = first; i <= last; i++) {
      const column = (i + 2 * COLUMNS) % COLUMNS;
      const ux = columnCos[column] * relCos - columnSin[column] * relSin;
      const uy = columnSin[column] * relCos + columnCos[column] * relSin;
      const x1 = (-halfLength - ox) / ux;
      const x2 = (halfLength - ox) / ux;
      const y1 = (-halfWidth - oy) / uy;
      const y2 = (halfWidth - oy) / uy;
      const enter = Math.max(Math.min(x1, x2), Math.min(y1, y2));
      const leave = Math.min(Math.max(x1, x2), Math.max(y1, y2));
      if (!(enter > 0 && enter < leave)) continue;
      const base = column * CHANNELS;
      for (let k = 0; k < CHANNELS; k++) {
        let distance = enter;
        if (enter * slope[k] > top) {
          // Above the near side: a falling ray may still land on the roof.
          if (slope[k] >= 0) break;
          distance = top / slope[k];
          if (distance > leave) continue;
        }
        if (distance < nearest[base + k]) nearest[base + k] = distance;
      }
    }
  }

  private collect(): number {
    const { positions, nearest, ego, cos, sin } = this;
    let count = 0;
    for (let i = 0; i < COLUMNS; i++) {
      const ux = columnCos[i] * cos - columnSin[i] * sin;
      const uy = columnSin[i] * cos + columnCos[i] * sin;
      for (let k = 0; k < CHANNELS; k++) {
        const distance = nearest[i * CHANNELS + k];
        if (distance > RANGE * flatten[k]) continue;
        this.error = (this.error + 1) % ERRORS.length;
        const measured = distance + ERRORS[this.error] * flatten[k];
        positions[count * 3] = ego.x + ux * measured;
        positions[count * 3 + 1] = ego.y + uy * measured;
        positions[count * 3 + 2] = SENSOR_HEIGHT + measured * slope[k];
        count++;
      }
    }
    this.filled = count;
    return count;
  }
}

function cellKey(i: number, j: number): number {
  return i * 100003 + j;
}
