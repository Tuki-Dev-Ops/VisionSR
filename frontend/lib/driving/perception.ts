/**
 * Recognises road users in LiDAR returns.
 *
 * `detect` turns one scan into boxes and `Tracker` follows them from scan to scan. Neither
 * is told where anything really is: they get the points and the pose of the ego car.
 */
import { CHANNEL_STEP, CHANNELS, COLUMN_STEP, COLUMNS, RANGE } from "./lidar.ts";
import type { ActorKind, Box, Pose } from "./world.ts";

/** An object recognised from LiDAR returns alone, followed over time. */
export interface TrackedObject extends Box {
  /** Metres per second in the map frame. */
  vx: number;
  vy: number;
  /** Scans it has been seen in. */
  hits: number;
  /** 0 to 1. */
  confidence: number;
}

/* --------------------------------------------------------------- detection */

/** shortcut: assumes a flat road at z = 0, fit a ground plane once the map has slopes. */
const GROUND = 0.2;
/** Taller than any bus: a building. */
const STRUCTURE = 3.8;
const LONGEST = 13;
/** Lower than any pedestrian: a cone or lane post. */
const LOWEST_PERSON = 1.15;
const WIDEST_PERSON = 0.9;
const MIN_POINTS = 3;
/** A visible face longer than this is a side, never a front or rear: buses are 2.5 m wide. */
const WIDEST = 2.7;

const CELL = 0.3;
const GRID = 2 * Math.ceil(RANGE / CELL) + 6;
/** Beyond this, rays are further apart than a cell, so cells link two apart. */
const SPARSE = 30;
/** Steps to the cells around one: the first 8 touch it, the other 16 are two away. */
const AROUND = Int32Array.from(
  Array.from({ length: 25 }, (_, i) => [(i % 5) - 2, Math.floor(i / 5) - 2])
    .sort((a, b) => ringOf(a) - ringOf(b))
    .slice(1)
    .map(([x, y]) => y * GRID + x),
);
function ringOf([x, y]: number[]): number {
  return Math.max(Math.abs(x), Math.abs(y));
}

/** Typical length and width, for the part of an object that faces away. */
const TYPICAL: Record<ActorKind, readonly [number, number]> = {
  car: [4.8, 1.87],
  truck: [5.15, 1.74],
  bus: [10.5, 2.45],
  scooter: [1.95, 0.75],
  bicycle: [1.8, 0.6],
  person: [0.7, 0.7],
};

// Working memory, kept between scans.
const MAX_POINTS = COLUMNS * CHANNELS;
const cellTop = new Float32Array(GRID * GRID);
/** 0 for empty or structure, -1 for not yet reached, otherwise the cluster. */
const cellCluster = new Int32Array(GRID * GRID);
const occupied = new Int32Array(MAX_POINTS);
const stack = new Int32Array(MAX_POINTS);
const pointCell = new Int32Array(MAX_POINTS);
const pointColumn = new Int16Array(MAX_POINTS);
const pointRange = new Float32Array(MAX_POINTS);
const members = new Int32Array(MAX_POINTS);
/** Distance to the first thing above the ground in each column. */
const firstReturn = new Float32Array(COLUMNS);
/** Nearest return of the current cluster in each column, and where it is. */
const outlineRange = new Float32Array(2 * COLUMNS);
const outlineX = new Float64Array(COLUMNS);
const outlineY = new Float64Array(COLUMNS);

/** An observed cluster: its outline as the sensor sees it, left in outlineX and outlineY. */
interface Outline {
  size: number;
  points: number;
  top: number;
  bottom: number;
  range: number;
  /** Something nearer hides what lies beyond the first or last column. */
  startHidden: boolean;
  endHidden: boolean;
}

interface Candidate {
  box: Box;
  points: number;
  /** Middle of what was actually seen. */
  seenX: number;
  seenY: number;
}

/** Boxes for the road users in one scan. Headings are only known up to a half turn. */
export function detect(positions: Float32Array, count: number, ego: Pose): Box[] {
  const starts = cluster(positions, count, ego);
  const candidates: Candidate[] = [];
  for (let c = 1; c < starts.length - 1; c++) {
    const outline = trace(positions, starts[c], starts[c + 1], ego);
    const candidate = outline && recognise(outline, ego);
    if (candidate) candidates.push(candidate);
  }

  // The far end of a long side arrives as loose pieces: they belong to the box they lie in.
  candidates.sort((a, b) => b.points - a.points);
  const kept: Box[] = [];
  for (const { box, seenX, seenY } of candidates) {
    if (kept.some((other) => contains(other, seenX, seenY))) continue;
    box.id = kept.length;
    kept.push(box);
  }
  return kept;
}

function contains({ pose, length, width }: Box, x: number, y: number): boolean {
  const dx = x - pose.x;
  const dy = y - pose.y;
  const along = dx * Math.cos(pose.heading) + dy * Math.sin(pose.heading);
  const across = dy * Math.cos(pose.heading) - dx * Math.sin(pose.heading);
  return Math.abs(along) < length / 2 + 0.3 && Math.abs(across) < width / 2 + 0.3;
}

/**
 * Groups returns above the ground that touch on a grid, leaving out buildings.
 * Fills `members`; cluster c holds members[starts[c]] up to members[starts[c + 1]].
 */
function cluster(positions: Float32Array, count: number, ego: Pose): number[] {
  firstReturn.fill(Infinity);
  let cells = 0;
  let column = 0;
  let ux = 0;
  let uy = 0;
  for (let p = 0; p < count; p++) {
    const z = positions[p * 3 + 2];
    pointCell[p] = 0;
    if (z < GROUND) continue;
    const dx = positions[p * 3] - ego.x;
    const dy = positions[p * 3 + 1] - ego.y;
    const cell =
      (Math.floor(dy / CELL) + GRID / 2) * GRID + Math.floor(dx / CELL) + GRID / 2;
    if (cellTop[cell] === 0) occupied[cells++] = cell;
    if (z > cellTop[cell]) cellTop[cell] = z;
    pointCell[p] = cell;

    const range = Math.sqrt(dx * dx + dy * dy);
    // Returns arrive column by column: work the angle out only when it changes.
    if (dx * ux + dy * uy <= 0 || Math.abs(dx * uy - dy * ux) > range * 0.002) {
      const turn = Math.round((Math.atan2(dy, dx) - ego.heading) / COLUMN_STEP);
      column = ((turn % COLUMNS) + COLUMNS) % COLUMNS;
      ux = dx / range;
      uy = dy / range;
    }
    pointColumn[p] = column;
    pointRange[p] = range;
    if (range < firstReturn[column]) firstReturn[column] = range;
  }

  for (let n = 0; n < cells; n++) {
    const cell = occupied[n];
    // Range noise spills a wall into the next cell, so that goes with it.
    let structure = cellTop[cell] > STRUCTURE;
    for (let i = 0; i < 8 && !structure; i++) {
      structure = cellTop[cell + AROUND[i]] > STRUCTURE;
    }
    cellCluster[cell] = structure ? 0 : -1;
  }

  let clusters = 0;
  for (let n = 0; n < cells; n++) {
    if (cellCluster[occupied[n]] !== -1) continue;
    cellCluster[occupied[n]] = ++clusters;
    stack[0] = occupied[n];
    for (let depth = 1; depth > 0; ) {
      const cell = stack[--depth];
      const dx = (cell % GRID) - GRID / 2;
      const dy = Math.floor(cell / GRID) - GRID / 2;
      const links = Math.hypot(dx, dy) * CELL > SPARSE ? 24 : 8;
      for (let i = 0; i < links; i++) {
        const beside = cell + AROUND[i];
        if (cellCluster[beside] !== -1) continue;
        cellCluster[beside] = clusters;
        stack[depth++] = beside;
      }
    }
  }

  // Counting sort of the points by cluster; cluster 0 is everything left out.
  const starts = new Array<number>(clusters + 2).fill(0);
  for (let p = 0; p < count; p++) starts[cellCluster[pointCell[p]] + 1]++;
  for (let c = 1; c < starts.length; c++) starts[c] += starts[c - 1];
  const next = starts.slice();
  for (let p = 0; p < count; p++) members[next[cellCluster[pointCell[p]]]++] = p;
  for (let n = 0; n < cells; n++) {
    cellTop[occupied[n]] = 0;
    cellCluster[occupied[n]] = 0;
  }
  return starts;
}

/** Reduces a cluster to its nearest return per column, in order around the sensor. */
function trace(
  positions: Float32Array,
  from: number,
  to: number,
  ego: Pose,
): Outline | null {
  if (to - from < MIN_POINTS) return null;
  // Columns are counted from the first member, so a cluster across column 0 stays whole.
  const origin = pointColumn[members[from]];
  const relative = (p: number) =>
    ((pointColumn[p] - origin + COLUMNS * 1.5) % COLUMNS) + COLUMNS / 2;
  let first = Infinity;
  let last = -Infinity;
  let top = 0;
  let bottom = Infinity;
  for (let m = from; m < to; m++) {
    const column = relative(members[m]);
    first = Math.min(first, column);
    last = Math.max(last, column);
    const z = positions[members[m] * 3 + 2];
    top = Math.max(top, z);
    bottom = Math.min(bottom, z);
  }
  outlineRange.fill(Infinity, first, last + 1);
  for (let m = from; m < to; m++) {
    const column = relative(members[m]);
    outlineRange[column] = Math.min(outlineRange[column], pointRange[members[m]]);
  }

  let size = 0;
  let nearest = Infinity;
  for (let column = first; column <= last; column++) {
    const range = outlineRange[column];
    if (range === Infinity) continue;
    const angle = ego.heading + (column + origin) * COLUMN_STEP;
    // Relative to the ego: map coordinates run to kilometres.
    outlineX[size] = range * Math.cos(angle);
    outlineY[size] = range * Math.sin(angle);
    size++;
    nearest = Math.min(nearest, range);
  }
  // The whole of a wall is dropped here, before the costly fit.
  const end = size - 1;
  if (Math.hypot(outlineX[end] - outlineX[0], outlineY[end] - outlineY[0]) > LONGEST) return null;

  const before = (first + origin - 1 + COLUMNS) % COLUMNS;
  const after = (last + origin + 1) % COLUMNS;
  return {
    size,
    points: to - from,
    top,
    bottom,
    range: nearest,
    startHidden: firstReturn[before] < outlineRange[first] - 0.5,
    endHidden: firstReturn[after] < outlineRange[last] - 0.5,
  };
}

/** Extent of the outline along a direction, and which of its ends are cut off by something. */
interface Span {
  low: number;
  high: number;
  lowHidden: boolean;
  highHidden: boolean;
}

function spanAlong(outline: Outline, ux: number, uy: number): Span {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < outline.size; i++) {
    const at = outlineX[i] * ux + outlineY[i] * uy;
    if (at < low) low = at;
    if (at > high) high = at;
  }
  const span = { low, high, lowHidden: false, highHidden: false };
  // A hidden end only shortens the side the outline was following when it was cut off.
  const end = outline.size - 1;
  const back = Math.min(5, end);
  if (outline.startHidden) cutOff(span, 0, back, ux, uy);
  if (outline.endHidden) cutOff(span, end, end - back, ux, uy);
  return span;
}

function cutOff(span: Span, end: number, inner: number, ux: number, uy: number): void {
  const dx = outlineX[end] - outlineX[inner];
  const dy = outlineY[end] - outlineY[inner];
  const along = dx * ux + dy * uy;
  if (Math.abs(along) <= Math.abs(dy * ux - dx * uy)) return;
  if (along < 0) span.lowHidden = true;
  else span.highHidden = true;
}

/**
 * Middle of a side of the given size, when only `span` of it was seen. The sensor is at 0.
 * Only the near edge is trusted, unless it is hidden and the far one is not.
 */
function complete({ low, high, lowHidden, highHidden }: Span, size: number): number {
  const fromLow = low + size / 2;
  const fromHigh = high - size / 2;
  if (lowHidden !== highHidden) return lowHidden ? fromHigh : fromLow;
  if (low > 0) return fromLow;
  if (high < 0) return fromHigh;
  return (low + high) / 2;
}

function vehicleOfHeight(height: number): ActorKind {
  if (height > 2.8) return "bus";
  return height > 1.82 ? "truck" : "car";
}

/** Names a cluster by its size and completes the box around it. */
function recognise(outline: Outline, ego: Pose): Candidate | null {
  // Rays land at random within a step of the true edges, so widen by one step.
  const step = outline.range * COLUMN_STEP;
  const axis = fitAxis(outline);
  const spans = [
    spanAlong(outline, Math.cos(axis), Math.sin(axis)),
    spanAlong(outline, -Math.sin(axis), Math.cos(axis)),
  ];
  const seen = spans.map((span) => span.high - span.low + step);
  const longest = Math.max(...seen);

  // Traffic mostly runs along the ego's road, which settles what a short face cannot.
  const alongRoad = Math.abs(Math.cos(axis - ego.heading)) > Math.SQRT1_2 ? 0 : 1;
  let lengthwise = longest - step > WIDEST ? seen.indexOf(longest) : alongRoad;
  const hidden = outline.startHidden || outline.endHidden;

  let kind: ActorKind;
  if (longest < (hidden ? WIDEST_PERSON : 1.25)) {
    // A sliver of something hidden could be anything.
    if (hidden || outline.top < LOWEST_PERSON) return null;
    kind = "person";
    lengthwise = 0;
  } else if (!hidden && longest < WIDEST && seen[1 - lengthwise] < 1.1) {
    kind = "scooter";
  } else {
    // One row of returns above a hidden body may be anywhere on the roof: no telling where.
    const rowGap = outline.range * CHANNEL_STEP;
    if (outline.top - outline.bottom < 0.1 && outline.bottom > GROUND + rowGap) return null;
    kind = vehicleOfHeight(outline.top);
  }

  const sizes = [0, 1].map((i) => Math.max(TYPICAL[kind][i === lengthwise ? 0 : 1], seen[i]));
  const along = complete(spans[0], sizes[0]);
  const across = complete(spans[1], sizes[1]);
  const seenAlong = (spans[0].low + spans[0].high) / 2;
  const seenAcross = (spans[1].low + spans[1].high) / 2;
  const cos = Math.cos(axis);
  const sin = Math.sin(axis);
  return {
    box: {
      id: 0,
      kind,
      pose: {
        x: ego.x + along * cos - across * sin,
        y: ego.y + along * sin + across * cos,
        heading: axis + (lengthwise * Math.PI) / 2,
      },
      length: sizes[lengthwise],
      width: sizes[1 - lengthwise],
      height: outline.top,
    },
    points: outline.points,
    seenX: ego.x + seenAlong * cos - seenAcross * sin,
    seenY: ego.y + seenAlong * sin + seenAcross * cos,
  };
}

/**
 * Direction of one side of the rectangle that hugs the outline best, within a quarter turn:
 * the closeness search of Zhang et al., "Efficient L-Shape Fitting" (2017).
 */
function fitAxis(outline: Outline): number {
  let best = 0;
  const search = (from: number, to: number, step: number) => {
    let bestScore = -Infinity;
    for (let angle = from; angle <= to; angle += step) {
      const score = closeness(outline, Math.cos(angle), Math.sin(angle));
      if (score > bestScore) {
        bestScore = score;
        best = angle;
      }
    }
  };
  const degree = Math.PI / 180;
  search(0, 87 * degree, 3 * degree);
  search(best - 2.5 * degree, best + 2.5 * degree, 0.5 * degree);
  return best;
}

function closeness(outline: Outline, cos: number, sin: number): number {
  let low1 = Infinity;
  let high1 = -Infinity;
  let low2 = Infinity;
  let high2 = -Infinity;
  for (let i = 0; i < outline.size; i++) {
    const c1 = outlineX[i] * cos + outlineY[i] * sin;
    const c2 = outlineY[i] * cos - outlineX[i] * sin;
    if (c1 < low1) low1 = c1;
    if (c1 > high1) high1 = c1;
    if (c2 < low2) low2 = c2;
    if (c2 > high2) high2 = c2;
  }
  // Returns come from the two sides that face the sensor.
  const near1 = Math.abs(low1) < Math.abs(high1) ? low1 : high1;
  const near2 = Math.abs(low2) < Math.abs(high2) ? low2 : high2;
  let score = 0;
  for (let i = 0; i < outline.size; i++) {
    const d1 = Math.abs(outlineX[i] * cos + outlineY[i] * sin - near1);
    const d2 = Math.abs(outlineY[i] * cos - outlineX[i] * sin - near2);
    score += 1 / Math.max(Math.min(d1, d2), 0.03);
  }
  return score;
}

/* ---------------------------------------------------------------- tracking */

const CONFIRM_HITS = 3;
const MAX_MISSES = 6;
/** Standard deviations: a measured centre, unmodelled acceleration, speed of a new track. */
const MEASURED = 0.25;
const ACCELERATION = 3;
const NEW_SPEED = { vehicle: 12, person: 2 };
/** Squared normalised distance: 99% of true matches in two dimensions. */
const GATE = 9.2;
const FARTHEST_MATCH = 4;
const NO_MATCH = 1e6;

interface Track extends TrackedObject {
  /** Position variance, position-velocity covariance, velocity variance; x and y alike. */
  p: number;
  c: number;
  v: number;
  misses: number;
  votes: Partial<Record<ActorKind, number>>;
}

const isSmall = (kind: ActorKind) => kind === "person" || kind === "scooter";

export class Tracker {
  private tracks: Track[] = [];
  private nextId = 1;

  reset(): void {
    this.tracks = [];
    this.nextId = 1;
  }

  /** Moves every track on by `dt` seconds, then corrects it with this scan. */
  update(ego: Pose, detections: readonly Box[], dt: number): TrackedObject[] {
    for (const track of this.tracks) predict(track, dt);

    const costs = this.tracks.map((track) => detections.map((box) => matchCost(track, box)));
    const matches = assign(costs, detections.length);
    const taken = new Set<number>();
    this.tracks.forEach((track, t) => {
      const d = matches[t];
      if (d >= 0 && costs[t][d] < NO_MATCH) {
        taken.add(d);
        correct(track, detections[d]);
      } else {
        track.misses++;
      }
    });

    this.tracks = this.tracks.filter(
      (track) =>
        track.misses <= (track.hits < CONFIRM_HITS ? 0 : MAX_MISSES) &&
        Math.hypot(track.pose.x - ego.x, track.pose.y - ego.y) < RANGE &&
        !this.tracks.some((other) => isDuplicate(track, other)),
    );
    detections.forEach((box, d) => {
      if (!taken.has(d)) this.tracks.push(this.begin(box));
    });

    return this.tracks
      .filter((track) => track.hits >= CONFIRM_HITS)
      .map(({ id, kind, pose, length, width, height, vx, vy, hits, misses }) => ({
        id,
        kind,
        pose: { ...pose },
        length,
        width,
        height,
        vx,
        vy,
        hits,
        confidence: Math.min(hits / 10, 1) * 0.8 ** misses,
      }));
  }

  private begin(box: Box): Track {
    return {
      ...box,
      id: this.nextId++,
      pose: { ...box.pose },
      vx: 0,
      vy: 0,
      hits: 1,
      confidence: 0,
      p: MEASURED ** 2,
      c: 0,
      v: (isSmall(box.kind) ? NEW_SPEED.person : NEW_SPEED.vehicle) ** 2,
      misses: 0,
      votes: { [box.kind]: 1 },
    };
  }
}

function predict(track: Track, dt: number): void {
  track.pose.x += track.vx * dt;
  track.pose.y += track.vy * dt;
  const q = ACCELERATION ** 2;
  track.p += 2 * dt * track.c + dt * dt * track.v + (q * dt ** 4) / 4;
  track.c += dt * track.v + (q * dt ** 3) / 2;
  track.v += q * dt * dt;
}

/** Two vehicles cannot share a place: the one seen less often is a second sighting. */
function isDuplicate(track: Track, other: Track): boolean {
  return (
    !isSmall(track.kind) &&
    !isSmall(other.kind) &&
    (track.hits < other.hits || (track.hits === other.hits && track.id > other.id)) &&
    contains(other, track.pose.x, track.pose.y)
  );
}

function matchCost(track: Track, box: Box): number {
  if (isSmall(track.kind) !== isSmall(box.kind)) return NO_MATCH;
  const squared = (box.pose.x - track.pose.x) ** 2 + (box.pose.y - track.pose.y) ** 2;
  const cost = squared / (track.p + MEASURED ** 2);
  return cost < GATE && squared < FARTHEST_MATCH ** 2 ? cost : NO_MATCH;
}

function correct(track: Track, box: Box): void {
  const s = track.p + MEASURED ** 2;
  const gainP = track.p / s;
  const gainV = track.c / s;
  const dx = box.pose.x - track.pose.x;
  const dy = box.pose.y - track.pose.y;
  track.pose.x += gainP * dx;
  track.pose.y += gainP * dy;
  track.vx += gainV * dx;
  track.vy += gainV * dy;
  track.v -= gainV * track.c;
  track.c -= gainP * track.c;
  track.p -= gainP * track.p;

  track.hits++;
  track.misses = 0;
  const blend = Math.max(1 / track.hits, 0.1);
  track.length += blend * (box.length - track.length);
  track.width += blend * (box.width - track.width);
  // Far away the top falls between two channels, so the tallest sightings count most.
  track.height += (box.height > track.height ? 0.5 : 0.02) * (box.height - track.height);
  track.votes[box.kind] = (track.votes[box.kind] ?? 0) + 1;
  track.kind = settleKind(track);
  steer(track, box.pose.heading, blend);
}

function settleKind({ votes, height, vx, vy }: Track): ActorKind {
  const kinds = Object.keys(votes) as ActorKind[];
  const kind = kinds.reduce((a, b) => (votes[b]! > votes[a]! ? b : a));
  if (!isSmall(kind)) return vehicleOfHeight(height);
  // From behind, a rider looks like someone on foot, but nobody walks this fast.
  return kind === "person" && Math.hypot(vx, vy) > 4 ? "scooter" : kind;
}

/** A box looks the same from both ends: motion tells which one is the front. */
function steer(track: Track, measured: number, blend: number): void {
  const { pose, vx, vy } = track;
  const moving = Math.hypot(vx, vy) > (isSmall(track.kind) ? 0.6 : 1.5);
  const travel = Math.atan2(vy, vx);
  if (isSmall(track.kind)) {
    // Too small for its outline to show a direction.
    if (moving) pose.heading = travel;
    return;
  }
  const turn = measured - pose.heading;
  const change = turn - Math.PI * Math.round(turn / Math.PI);
  // Off by more than an eighth of a turn, the short side was taken for the long one.
  if (Math.abs(change) < Math.PI / 4) pose.heading += blend * change;
  if (moving && Math.cos(travel - pose.heading) < 0) pose.heading += Math.PI;
}

/**
 * Pairs rows with columns at the lowest total cost (Hungarian algorithm with potentials).
 * Returns the column for each row, or -1.
 */
function assign(costs: number[][], columns: number): number[] {
  const rows = costs.length;
  // Needs at least as many columns as rows: the spare ones mean "unmatched".
  const width = Math.max(rows, columns);
  const cost = (r: number, c: number) => (c <= columns ? costs[r - 1][c - 1] : NO_MATCH);
  const rowPrice = new Float64Array(rows + 1);
  const columnPrice = new Float64Array(width + 1);
  const owner = new Int32Array(width + 1);
  const previous = new Int32Array(width + 1);
  for (let r = 1; r <= rows; r++) {
    owner[0] = r;
    let column = 0;
    const slack = new Float64Array(width + 1).fill(Infinity);
    const visited = new Uint8Array(width + 1);
    do {
      visited[column] = 1;
      const row = owner[column];
      let delta = Infinity;
      let next = 0;
      for (let c = 1; c <= width; c++) {
        if (visited[c]) continue;
        const reduced = cost(row, c) - rowPrice[row] - columnPrice[c];
        if (reduced < slack[c]) {
          slack[c] = reduced;
          previous[c] = column;
        }
        if (slack[c] < delta) {
          delta = slack[c];
          next = c;
        }
      }
      for (let c = 0; c <= width; c++) {
        if (visited[c]) {
          rowPrice[owner[c]] += delta;
          columnPrice[c] -= delta;
        } else {
          slack[c] -= delta;
        }
      }
      column = next;
    } while (owner[column] !== 0);
    while (column) {
      owner[column] = owner[previous[column]];
      column = previous[column];
    }
  }
  const result = new Array<number>(rows).fill(-1);
  for (let c = 1; c <= columns; c++) if (owner[c]) result[owner[c] - 1] = c - 1;
  return result;
}
