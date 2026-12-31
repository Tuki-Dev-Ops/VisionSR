/**
 * Road surfaces, kerbs, paint and what stands beside them, from the mapped road lines.
 *
 * Bus stops, subway entrances, crossings and signals are at their mapped positions. Lamps,
 * trees, fences and enforcement cameras are not in OpenStreetMap; they are set out at the
 * spacing Korean arterials use.
 */
import * as THREE from "three";
import { Track, type Drive, type Point, type Pose, type Road } from "./world.ts";

/** Paint and kerbs stop this far from a junction, where lanes have no meaning. */
const JUNCTION_CLEAR = 14;
export const KERB = 0.13;
/** Heights that keep flat layers from fighting for the same depth. */
const PAINT_Z = 0.012;

export interface RoadLine {
  road: Road;
  track: Track;
  /** Half the paved width. */
  half: number;
}

export function roadLines(drive: Drive): RoadLine[] {
  return drive.roads
    .filter((road) => road.line.length > 1)
    .map((road) => ({
      road,
      track: new Track(road.line),
      half: (road.lanes * drive.lane_width) / 2 + 0.4,
    }));
}

/** Answers "is this point on a road, and which?" without walking every road. */
export class RoadIndex {
  private readonly cells = new Map<string, { line: RoadLine; pose: Pose; s: number }[]>();
  private static readonly CELL = 24;

  constructor(lines: readonly RoadLine[]) {
    for (const line of lines) {
      for (let s = 0; s <= line.track.length; s += 2) {
        const pose = line.track.at(s);
        const key = this.key(pose.x, pose.y);
        const cell = this.cells.get(key);
        if (cell) cell.push({ line, pose, s });
        else this.cells.set(key, [{ line, pose, s }]);
      }
    }
  }

  private key(x: number, y: number, dx = 0, dy = 0): string {
    return `${Math.floor(x / RoadIndex.CELL) + dx},${Math.floor(y / RoadIndex.CELL) + dy}`;
  }

  /** Nearest road centre within one cell, as metres beyond that road's edge. */
  nearest(x: number, y: number, except?: RoadLine) {
    let best: { line: RoadLine; pose: Pose; s: number; beyond: number } | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const sample of this.cells.get(this.key(x, y, dx, dy)) ?? []) {
          if (sample.line === except) continue;
          const beyond = Math.hypot(sample.pose.x - x, sample.pose.y - y) - sample.line.half;
          if (!best || beyond < best.beyond) best = { ...sample, beyond };
        }
      }
    }
    return best;
  }

  covers(x: number, y: number, margin: number, except?: RoadLine): boolean {
    const found = this.nearest(x, y, except);
    return found !== null && found.beyond < margin;
  }
}

/* ---------------------------------------------------------------- geometry */

/** Triangles in one buffer, with map metres as texture coordinates. */
class Surface {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];

  /** A quad a-b-c-d, counter-clockwise seen from its front. */
  quad(a: number[], b: number[], c: number[], d: number[], normal: number[], uv?: number[]): void {
    for (const [i, p] of [a, b, c, a, c, d].entries()) {
      this.position.push(...p);
      this.normal.push(...normal);
      if (uv) this.uv.push(...uv.slice([0, 2, 4, 0, 4, 6][i], [2, 4, 6, 2, 6, 8][i]));
      else this.uv.push(p[0], p[1]);
    }
  }

  strip(track: Track, left: number, right: number, from: number, to: number, z = 0, step = 4) {
    const pieces = Math.max(1, Math.ceil((to - from) / step));
    let a = track.at(from, left);
    let b = track.at(from, right);
    for (let i = 1; i <= pieces; i++) {
      const s = from + ((to - from) * i) / pieces;
      const c = track.at(s, right);
      const d = track.at(s, left);
      this.quad([a.x, a.y, z], [b.x, b.y, z], [c.x, c.y, z], [d.x, d.y, z], [0, 0, 1]);
      a = d;
      b = c;
    }
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    return geometry;
  }
}

function nearJunction(junctions: readonly Point[], x: number, y: number): boolean {
  return junctions.some(([jx, jy]) => Math.hypot(jx - x, jy - y) < JUNCTION_CLEAR);
}

export interface RoadGeometry {
  road: THREE.BufferGeometry;
  pavement: THREE.BufferGeometry;
  kerb: THREE.BufferGeometry;
  /** White lines, crossings and stop lines. */
  paint: THREE.BufferGeometry;
  /** Yellow centre lines. */
  centre: THREE.BufferGeometry;
}

export function buildRoads(
  drive: Drive,
  lines: readonly RoadLine[],
  index: RoadIndex,
): RoadGeometry {
  const road = new Surface();
  const pavement = new Surface();
  const kerb = new Surface();
  const paint = new Surface();
  const centre = new Surface();

  for (const line of lines) {
    const { track, half } = line;
    const lanes = line.road.lanes;
    road.strip(track, -half, half, 0, track.length);
    pave(line, index, pavement, kerb);

    const edgeLine = half - 0.4;
    const mark = (into: Surface, offset: number, width: number, dash: number, space: number) => {
      for (let s = 0; s < track.length; s += dash + space) {
        const to = Math.min(s + dash, track.length);
        const middle = track.at((s + to) / 2);
        if (nearJunction(drive.junctions, middle.x, middle.y)) continue;
        into.strip(track, offset - width / 2, offset + width / 2, s, to, PAINT_Z);
      }
    };
    for (let lane = 0; lane <= lanes; lane++) {
      const offset = -edgeLine + lane * drive.lane_width;
      if (!line.road.oneway && lane === lanes / 2) {
        mark(centre, offset - 0.15, 0.12, 6, 0);
        mark(centre, offset + 0.15, 0.12, 6, 0);
      } else if (lane === 0 || lane === lanes) mark(paint, offset, 0.15, 6, 0);
      else mark(paint, offset, 0.13, 3, 5);
    }
  }

  for (const [x, y] of drive.crossings) {
    const found = index.nearest(x, y);
    if (!found || Math.hypot(found.pose.x - x, found.pose.y - y) > 2) continue;
    const reach = found.line.half - 0.8;
    for (let at = -reach; at < reach; at += 1) {
      paint.strip(found.line.track, at, at + 0.5, found.s - 2, found.s + 2, PAINT_Z);
    }
  }

  const ego = new Track(drive.path);
  const left = -(drive.lane_index + 0.5) * drive.lane_width;
  const right = (drive.lanes - drive.lane_index - 0.5) * drive.lane_width;
  for (const signal of drive.route_signals) {
    paint.strip(ego, left, right, signal.s - 0.2, signal.s + 0.2, PAINT_Z);
  }

  return {
    road: road.geometry(),
    pavement: pavement.geometry(),
    kerb: kerb.geometry(),
    paint: paint.geometry(),
    centre: centre.geometry(),
  };
}

/** A raised pavement either side, left out wherever another road runs through. */
function pave(line: RoadLine, index: RoadIndex, pavement: Surface, kerb: Surface): void {
  const { track, half, road } = line;
  const width = road.lanes >= 3 ? 3.4 : 1.6;
  for (const side of [-1, 1]) {
    for (let s = 0; s < track.length; s += 2) {
      const to = Math.min(s + 2, track.length);
      const outer = track.at((s + to) / 2, side * (half + width));
      const inner = track.at((s + to) / 2, side * (half + 0.3));
      if (index.covers(outer.x, outer.y, 0.2, line) || index.covers(inner.x, inner.y, 0.2, line)) {
        continue;
      }
      const flat = [side * (half + 0.18), side * (half + width)].sort((a, b) => a - b);
      pavement.strip(track, flat[0], flat[1], s, to, KERB);
      const cap = [side * half, side * (half + 0.18)].sort((a, b) => a - b);
      kerb.strip(track, cap[0], cap[1], s, to, KERB);
      const a = track.at(s, side * half);
      const b = track.at(to, side * half);
      const across = [-side * Math.sin(a.heading), side * Math.cos(a.heading), 0];
      const uv = [s, 0, to, 0, to, KERB, s, KERB];
      const [p, q] = side > 0 ? [b, a] : [a, b];
      kerb.quad([q.x, q.y, 0], [p.x, p.y, 0], [p.x, p.y, KERB], [q.x, q.y, KERB], across, uv);
    }
  }
}

/* ------------------------------------------------------------- streetscape */

export interface Placement extends Pose {
  model: string;
  /** Height of the ground it stands on. */
  z: number;
}

const PROP_REACH = 170;
const SPACING = 8;

export function streetscape(drive: Drive, lines: readonly RoadLine[], index: RoadIndex): Placement[] {
  const placed: Placement[] = [];
  const path = new Track(drive.path);
  const near: Point[] = [];
  for (let s = 0; s <= path.length; s += 20) near.push([path.at(s).x, path.at(s).y]);
  const inReach = (x: number, y: number) =>
    near.some(([nx, ny]) => Math.hypot(nx - x, ny - y) < PROP_REACH);
  const crowded = (x: number, y: number, gap: number) =>
    placed.some((p) => Math.hypot(p.x - x, p.y - y) < gap);
  const put = (model: string, pose: Pose, z = KERB) => placed.push({ model, z, ...pose });

  /** A pose beside the nearest road, facing along its nearside traffic. */
  const roadside = ([x, y]: Point, beyond: number): Pose | null => {
    const found = index.nearest(x, y);
    if (!found || found.beyond > 25) return null;
    const { pose, line, s } = found;
    const right = Math.sin(pose.heading) * (x - pose.x) - Math.cos(pose.heading) * (y - pose.y) > 0;
    const spot = line.track.at(s, (right ? 1 : -1) * (line.half + beyond));
    return { ...spot, heading: spot.heading + (right ? 0 : Math.PI) };
  };

  // Signals first: everything decorative keeps clear of them.
  const kerbside = (drive.lanes - drive.lane_index - 0.5) * drive.lane_width + 1.2;
  drive.route_signals.forEach((signal, i) => {
    put("traffic-signal", path.at(signal.s + 0.8, kerbside));
    put("traffic-signal", path.at(signal.s + 30, kerbside));
    if (!drive.footage) put("direction-sign", path.at(signal.s - 60, kerbside));
    if (i % 2 === 0) put("traffic-camera", path.at(signal.s + 14, kerbside));
  });
  for (const stop of drive.bus_stops) {
    const pose = roadside(stop, 2);
    if (pose && inReach(pose.x, pose.y) && !crowded(pose.x, pose.y, 8)) put("bus-shelter", pose);
  }
  for (const entrance of drive.subway) {
    const pose = roadside(entrance, 3.4);
    if (pose && inReach(pose.x, pose.y) && !crowded(pose.x, pose.y, 8)) {
      put("subway-entrance", pose);
    }
  }
  for (const [x, y] of drive.crossings) {
    const found = index.nearest(x, y);
    if (!found || found.line.road.lanes < 3 || !inReach(x, y)) continue;
    for (const side of [-1, 1]) {
      const spot = found.line.track.at(found.s + 2.6, side * (found.line.half + 0.7));
      // The lamps face +y, and have to face the people across the road.
      put("pedestrian-signal", { ...spot, heading: spot.heading + (side > 0 ? 0 : Math.PI) });
    }
  }
  for (const mark of drive.landmarks) put(mark.model, mark, 0);
  for (const [x, y] of drive.footage?.posts ?? []) put("traffic-cone", { x, y, heading: 0 }, 0);

  for (const line of lines) {
    const arterial = line.road.lanes >= 3;
    for (const side of [-1, 1]) {
      const beside = (s: number, beyond: number): Pose => {
        const spot = line.track.at(s, side * (line.half + beyond));
        return { ...spot, heading: spot.heading + (side > 0 ? 0 : Math.PI) };
      };
      const free = (pose: Pose, gap: number) =>
        inReach(pose.x, pose.y) &&
        !nearJunction(drive.junctions, pose.x, pose.y) &&
        !index.covers(pose.x, pose.y, 0.6, line) &&
        !crowded(pose.x, pose.y, gap);
      for (let i = 0, s = 5; s < line.track.length; i++, s += SPACING) {
        const lamp = i % 4 === 0;
        if (!lamp && !arterial) continue;
        const pose = beside(s, 0.9);
        if (free(pose, 3.5)) put(lamp ? "street-lamp" : "street-tree", pose);
      }
      if (line.road.name !== drive.road) continue;
      for (let s = 3; s < line.track.length; s += 4) {
        const pose = beside(s, 0.4);
        if (free(pose, 0.7) && !crowdedBy(placed, pose, "bus-shelter", 14)) {
          put("pedestrian-fence", pose);
        }
      }
    }
  }
  return placed;
}

function crowdedBy(placed: readonly Placement[], { x, y }: Pose, model: string, gap: number) {
  return placed.some((p) => p.model === model && Math.hypot(p.x - x, p.y - y) < gap);
}
