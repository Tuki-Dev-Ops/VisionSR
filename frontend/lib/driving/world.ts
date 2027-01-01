/**
 * What is where, at a given second of a drive.
 *
 * Pure functions over the replay the backend sends, so the parts that can be wrong
 * (gaps, time to collision, signal state) are testable without a GPU.
 *
 * Units are metres, seconds and radians in a local plane: x east, y north, heading
 * counter-clockwise from east.
 */

export type Point = readonly [number, number];

export interface Road {
  name: string;
  oneway: boolean;
  lanes: number;
  lanes_tagged: boolean;
  line: Point[];
}

export interface RouteSignal {
  /** Stop line, in metres along the ego path. */
  s: number;
  /** Intervals the recorded car stood waiting, in seconds. */
  red: [number, number][];
}

export interface Building {
  /** Height in metres. */
  h: number;
  /** Closed outline. */
  ring: Point[];
  /** Metres from the route. */
  d: number;
}

export interface Landmark extends Pose {
  model: string;
}

/** Someone the dashcam saw, placed relative to the recording car, one sample per video frame. */
export interface FootageTrack {
  kind: ActorKind;
  model: string;
  color: string;
  /** Video frame of the first sample. */
  start: number;
  ahead: number[];
  right: number[];
}

export interface Footage {
  video: string;
  /** Video frames per second of driving. */
  hz: number;
  tracks: FootageTrack[];
  /** Orange lane posts and cones, on the map. */
  posts: Point[];
}

export interface Drive {
  survey?: {
    lines: { points: Point[]; code: string; kind: string }[];
    walks: { ring: Point[]; holes: Point[][] }[];
    marks: { ring: Point[]; holes: Point[][]; kind: string }[];
    lights: Point[];
    buildings: import("./city.ts").BuildingVolume[];
    remove: number[];
  };
  id: string;
  title: string;
  road: string;
  recorded_at: string;
  source: string;
  origin: [number, number];
  trees?: Point[];
  furniture?: ["street-lamp" | "traffic-camera", number, number][];
  barriers?: { id: number; kind: string; line: Point[]; height: number; width: number }[];
  imagery?: { x: number; y: number; bounds: [number, number, number, number]; url?: string }[];
  satellite?: { date: string; credit: string; bounds: [number, number, number, number] };
  speed_limit_kmh: number;
  hz: number;
  path: Point[];
  progress: number[];
  speed: number[];
  raw: Point[];
  lanes: number;
  lane_index: number;
  lane_width: number;
  route_signals: RouteSignal[];
  oncoming: Point[][];
  roads: Road[];
  junctions: Point[];
  signals: Point[];
  crossings: Point[];
  buildings: Building[];
  landmarks: Landmark[];
  bus_stops: Point[];
  subway: Point[];
  /** Outlines of mapped open-air car parks. */
  parking: Point[][];
  footage: Footage | null;
}

export interface Pose {
  x: number;
  y: number;
  heading: number;
}

/** Linear interpolation into evenly spaced samples, clamped at both ends. */
export function sampleAt(values: readonly number[], index: number): number {
  const i = Math.min(Math.max(index, 0), values.length - 1);
  const low = Math.floor(i);
  const high = Math.min(low + 1, values.length - 1);
  return values[low] + (values[high] - values[low]) * (i - low);
}

/** A line you can travel along by distance. */
export class Track {
  readonly length: number;
  private readonly along: number[];
  private readonly points: readonly Point[];

  constructor(points: readonly Point[]) {
    this.points = points;
    this.along = [0];
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      this.along.push(this.along[i - 1] + Math.hypot(bx - ax, by - ay));
    }
    this.length = this.along[this.along.length - 1];
  }

  /** Pose at distance `s`, shifted `right` metres. Extends straight past the ends. */
  at(s: number, right = 0): Pose {
    let low = 0;
    let high = this.points.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (this.along[middle] <= s) low = middle;
      else high = middle;
    }
    const [ax, ay] = this.points[low];
    const [bx, by] = this.points[high];
    const span = this.along[high] - this.along[low] || 1;
    const ux = (bx - ax) / span;
    const uy = (by - ay) / span;
    const d = s - this.along[low];
    return {
      x: ax + ux * d + uy * right,
      y: ay + uy * d - ux * right,
      heading: Math.atan2(uy, ux),
    };
  }
}

/* ----------------------------------------------------------------- traffic */

export type ActorKind = "car" | "bus" | "truck" | "scooter" | "bicycle" | "person";

/** The space something takes up: a pose at its centre on the ground, x along `length`. */
export interface Box {
  id: number;
  kind: ActorKind;
  pose: Pose;
  length: number;
  width: number;
  height: number;
}

/**
 * Surrounding cars where nothing recorded them: each replays the ego's own real speed
 * profile, shifted in time and space. That keeps them stopping and starting with the
 * traffic the recorded car was actually in. The mix of models follows 2025 Korean sales.
 */
interface ActorSpec {
  /** Lanes to the right of the ego; negative is left. */
  lane: number;
  /** Seconds ahead of the ego on the same profile. */
  lead: number;
  /** Metres ahead on top of that: the spacing left when traffic is stationary. */
  gap: number;
  model: string;
  color: string;
}

export const ACTORS: readonly ActorSpec[] = [
  { lane: 0, lead: 2, gap: 7.5, model: "kia-sorento", color: "#3b4248" },
  { lane: 0, lead: 4.6, gap: 16, model: "hyundai-avante", color: "#f2f3f4" },
  { lane: 0, lead: 7, gap: 26, model: "hyundai-palisade", color: "#15171a" },
  { lane: 0, lead: -1.9, gap: -8, model: "hyundai-grandeur", color: "#8b9097" },
  { lane: 0, lead: -4.2, gap: -17, model: "kia-sportage", color: "#26354a" },
  { lane: -1, lead: 1.1, gap: 4, model: "seoul-taxi", color: "#d9772b" },
  { lane: -1, lead: 4, gap: 15, model: "kia-carnival", color: "#17191c" },
  { lane: -1, lead: 7, gap: 25, model: "tesla-modely", color: "#f2f3f4" },
  { lane: -1, lead: -2.6, gap: -11, model: "hyundai-tucson", color: "#a7acb3" },
  { lane: -1, lead: -4.8, gap: -21, model: "kia-k5", color: "#8e1f26" },
  { lane: 1, lead: -0.7, gap: -6, model: "hyundai-santafe", color: "#6f7a63" },
  { lane: 1, lead: 3.2, gap: 11, model: "hyundai-porter", color: "#2d62c8" },
  { lane: 1, lead: 6.4, gap: 25, model: "seoul-bus-blue", color: "#1f5fbf" },
  { lane: 1, lead: -4, gap: -17, model: "kia-morning", color: "#d9cfb4" },
  { lane: -2, lead: 0.3, gap: -3, model: "mercedes-eclass", color: "#121417" },
  { lane: -2, lead: 3.4, gap: 18, model: "hyundai-ioniq5", color: "#5d6b66" },
  { lane: -2, lead: -3, gap: -14, model: "kia-ev6", color: "#23415f" },
  { lane: 2, lead: 0.8, gap: 2, model: "delivery-scooter", color: "#2ac1bc" },
  { lane: 2, lead: 4, gap: 14, model: "kia-ray", color: "#9fb8c4" },
];

/** Length, width and height of the models that move, in metres (from the sculpted models). */
export const SIZES: Record<string, readonly [number, number, number]> = {
  "ambulance": [5.6, 1.95, 2.6],
  "bmw-5series": [5.06, 1.9, 1.515],
  "chevrolet-trax": [4.54, 1.825, 1.56],
  "delivery-scooter": [1.95, 0.75, 1.7],
  "genesis-g80": [5.005, 1.925, 1.465],
  "genesis-gv80": [4.94, 1.975, 1.715],
  "hyundai-avante": [4.71, 1.825, 1.42],
  "hyundai-grandeur": [5.035, 1.88, 1.46],
  "hyundai-ioniq5": [4.655, 1.89, 1.605],
  "hyundai-ioniq6": [4.855, 1.88, 1.495],
  "hyundai-palisade": [5.06, 1.98, 1.805],
  "hyundai-porter": [5.12, 1.74, 1.97],
  "hyundai-santafe": [4.83, 1.9, 1.72],
  "hyundai-sonata": [4.91, 1.86, 1.445],
  "hyundai-staria": [5.255, 1.995, 1.99],
  "hyundai-tucson": [4.64, 1.865, 1.665],
  "kgm-torres": [4.7, 1.89, 1.72],
  "kia-bongo": [5.2, 1.74, 2.6],
  "kia-carnival": [5.155, 1.995, 1.775],
  "kia-ev6": [4.695, 1.88, 1.55],
  "kia-ev9": [5.01, 1.98, 1.755],
  "kia-k5": [4.905, 1.86, 1.445],
  "kia-k8": [5.05, 1.88, 1.48],
  "kia-morning": [3.595, 1.595, 1.485],
  "kia-ray": [3.595, 1.595, 1.7],
  "kia-sorento": [4.815, 1.9, 1.7],
  "kia-sportage": [4.66, 1.865, 1.665],
  "mercedes-eclass": [4.95, 1.88, 1.475],
  "pedestrian-0": [0.8, 0.66, 1.81],
  "pedestrian-1": [0.8, 0.66, 1.81],
  "pedestrian-2": [0.8, 0.66, 1.81],
  "renault-koleos": [4.78, 1.88, 1.68],
  "seoul-bus-blue": [11, 2.49, 3.4],
  "seoul-bus-green": [8.9, 2.29, 3.1],
  "seoul-taxi": [4.945, 1.86, 1.6],
  "tesla-model3": [4.72, 1.85, 1.44],
  "tesla-modely": [4.79, 1.92, 1.625],
};

export const EGO_MODEL = "hyundai-ioniq5";

export type RiskLevel = "clear" | "caution" | "danger";

export interface Actor extends Box {
  model: string;
  color: string;
  /** Along its own heading, m/s. */
  speed: number;
  braking: boolean;
  /** Lanes to the right of the ego; negative is left. */
  lane: number;
  /** Bumper to bumper along the lane; negative when alongside. */
  gap: number;
  /** Seconds to contact at current speeds, or null when not closing. */
  ttc: number | null;
  level: RiskLevel;
}

export interface Frame {
  time: number;
  s: number;
  speed: number;
  braking: boolean;
  ego: Pose;
  actors: Actor[];
  /** Cars on the other carriageway; they are never in the ego's way. */
  oncoming: Actor[];
  /** Pedestrians. `stride` advances by one per walk cycle. */
  people: (Box & { stride: number; speed: number })[];
  /** The car the ego is following, if any. */
  ahead: Actor | null;
  /** Distance the ego needs to stop, reaction included. */
  stopping: number;
  signal: { distance: number; state: SignalState } | null;
}

/* Responsibility-Sensitive Safety (Shalev-Shwartz et al., 2017), longitudinal rule.
   The follower may still be accelerating during its reaction time and then brakes
   gently, while the car ahead brakes as hard as it can. */
const REACTION = 0.5;
const ACCEL_MAX = 2;
const BRAKE_MIN = 4;
const BRAKE_MAX = 8;

export function stoppingDistance(v: number): number {
  const reached = v + REACTION * ACCEL_MAX;
  return (
    v * REACTION + 0.5 * ACCEL_MAX * REACTION ** 2 + reached ** 2 / (2 * BRAKE_MIN)
  );
}

export function safeGap(follower: number, leader: number): number {
  return Math.max(0, stoppingDistance(follower) - leader ** 2 / (2 * BRAKE_MAX));
}

export function assessRisk(
  gap: number,
  follower: number,
  leader: number,
): { ttc: number | null; level: RiskLevel } {
  const closing = follower - leader;
  const ttc = closing > 0.1 ? Math.max(gap, 0) / closing : null;
  // Standing still behind another car is close, not dangerous.
  if (follower < 1) return { ttc, level: gap < 0.5 ? "danger" : "clear" };
  if ((ttc !== null && ttc < 2) || gap < safeGap(follower, leader) * 0.4) {
    return { ttc, level: "danger" };
  }
  if ((ttc !== null && ttc < 4) || gap < safeGap(follower, leader)) {
    return { ttc, level: "caution" };
  }
  return { ttc, level: "clear" };
}

/* ----------------------------------------------------------------- signals */

export type SignalState = "red" | "yellow" | "green";

const YELLOW_S = 3;

export function signalState(signal: RouteSignal, time: number): SignalState {
  for (const [from, to] of signal.red) {
    if (time >= from && time < to) return "red";
    if (time >= from - YELLOW_S && time < from) return "yellow";
  }
  return "green";
}

/* ------------------------------------------------------------------- frame */

export function duration(drive: Drive): number {
  return (drive.progress.length - 1) / drive.hz;
}

export function frameAt(drive: Drive, path: Track, time: number): Frame {
  const sAt = (t: number) => sampleAt(drive.progress, t * drive.hz);
  const speedAt = (t: number) => sampleAt(drive.speed, t * drive.hz);
  const s = sAt(time);
  const speed = speedAt(time);
  const actors = drive.footage
    ? recordedActors(drive, drive.footage, path, time, sAt)
    : simulatedActors(drive, path, time, sAt, speedAt);

  let ahead: Actor | null = null;
  for (const actor of actors) {
    if (actor.lane !== 0 || actor.kind === "person") continue;
    const inFront = actor.gap >= 0 && isAhead(path.at(s), actor.pose);
    const risk = inFront
      ? assessRisk(actor.gap, speed, actor.speed)
      : assessRisk(actor.gap, actor.speed, speed);
    Object.assign(actor, risk);
    if (inFront && (!ahead || actor.gap < ahead.gap)) ahead = actor;
  }

  const next = drive.route_signals.find((signal) => signal.s > s);
  return {
    time,
    s,
    speed,
    braking: speedAt(time + 0.4) < speed - 0.3 || speed < 0.3,
    ego: path.at(s),
    oncoming: drive.footage ? [] : oncomingActors(drive, time),
    actors: actors.filter((a) => a.kind !== "person"),
    people: drive.footage
      ? actors
          .filter((a) => a.kind === "person")
          .map((a) => ({ ...a, stride: (time * Math.abs(a.speed)) / STRIDE_M }))
      : pedestrians(drive, path, time),
    ahead,
    stopping: stoppingDistance(speed),
    signal: next
      ? { distance: next.s - s, state: signalState(next, time) }
      : null,
  };
}

function isAhead(ego: Pose, other: Pose): boolean {
  return (
    (other.x - ego.x) * Math.cos(ego.heading) + (other.y - ego.y) * Math.sin(ego.heading) > 0
  );
}

const EGO_LENGTH = SIZES[EGO_MODEL][0];

function kindOf(model: string): ActorKind {
  if (model.includes("bus")) return "bus";
  if (model === "hyundai-porter" || model === "kia-bongo") return "truck";
  return model === "delivery-scooter" ? "scooter" : "car";
}

function simulatedActors(
  drive: Drive,
  path: Track,
  time: number,
  sAt: (t: number) => number,
  speedAt: (t: number) => number,
): Actor[] {
  const s = sAt(time);
  const actors: Actor[] = [];
  ACTORS.forEach((spec, id) => {
    const lane = drive.lane_index + spec.lane;
    if (lane < 0 || lane >= drive.lanes) return;
    const theirS = sAt(time + spec.lead) + spec.gap;
    const [length, width, height] = SIZES[spec.model];
    actors.push({
      id,
      kind: kindOf(spec.model),
      model: spec.model,
      color: spec.color,
      pose: path.at(theirS, spec.lane * drive.lane_width),
      length,
      width,
      height,
      speed: speedAt(time + spec.lead),
      braking: speedAt(time + spec.lead + 0.4) < speedAt(time + spec.lead) - 0.3,
      lane: spec.lane,
      gap: Math.abs(theirS - s) - (EGO_LENGTH + length) / 2,
      ttc: null,
      level: "clear",
    });
  });
  return actors;
}

function recordedActors(
  drive: Drive,
  footage: Footage,
  path: Track,
  time: number,
  sAt: (t: number) => number,
): Actor[] {
  const s = sAt(time);
  const actors: Actor[] = [];
  footage.tracks.forEach((track, id) => {
    const k = time * footage.hz - track.start;
    const last = track.ahead.length - 1;
    if (k < 0 || k > last) return;
    const placeAt = (frame: number) =>
      sAt((track.start + frame) / footage.hz) + sampleAt(track.ahead, frame);
    // Boxes jitter, so speed is taken over two seconds, and direction over the whole track.
    const from = Math.max(k - footage.hz, 0);
    const to = Math.min(k + footage.hz, last);
    const speed = ((placeAt(to) - placeAt(from)) / Math.max(to - from, 1)) * footage.hz;
    const against = placeAt(last) - placeAt(0) < -4;
    const right = sampleAt(track.right, k);
    const pose = path.at(s + sampleAt(track.ahead, k), right);
    if (against) pose.heading += Math.PI;
    const [length, width, height] = SIZES[track.model];
    actors.push({
      id,
      kind: track.kind,
      model: track.model,
      color: track.color,
      pose,
      length,
      width,
      height,
      speed: against ? Math.max(-speed, 0) : Math.max(speed, 0),
      braking: false,
      lane: Math.round(right / drive.lane_width),
      gap: Math.abs(sampleAt(track.ahead, k)) - (EGO_LENGTH + length) / 2,
      ttc: null,
      level: "clear",
    });
  });
  return actors;
}

const ONCOMING_SPACING = 34;

/** Simulated: a steady stream at the recorded car's own average speed, wrapping round. */
function oncomingActors(drive: Drive, time: number): Actor[] {
  const speed = drive.progress[drive.progress.length - 1] / duration(drive);
  const actors: Actor[] = [];
  oncomingTracks(drive).forEach((track, k) => {
    const cars = Math.floor(track.length / ONCOMING_SPACING);
    for (let i = 0; i < cars; i++) {
      const id = 500 + k * 100 + i;
      const spec = ACTORS[(id * 7) % ACTORS.length];
      const [length, width, height] = SIZES[spec.model];
      const s = (i * ONCOMING_SPACING + ((id * 13) % 11) + time * speed) % track.length;
      actors.push({
        id,
        kind: kindOf(spec.model),
        model: spec.model,
        color: spec.color,
        pose: track.at(s, ((id % 3) - 1) * drive.lane_width),
        length,
        width,
        height,
        speed,
        braking: false,
        lane: -9,
        gap: Infinity,
        ttc: null,
        level: "clear",
      });
    }
  });
  return actors;
}

const tracksOf = new WeakMap<Drive, Track[]>();
function oncomingTracks(drive: Drive): Track[] {
  let tracks = tracksOf.get(drive);
  if (!tracks) tracksOf.set(drive, (tracks = drive.oncoming.map((line) => new Track(line))));
  return tracks;
}

/* ------------------------------------------------------------- pedestrians */

const WALK_MPS = 1.3;
const STRIDE_M = 1.4;
const PAVEMENT_WALKERS = 30;

/** Simulated: they cross while the ego is held at red, and otherwise use the pavement. */
function pedestrians(drive: Drive, path: Track, time: number): Frame["people"] {
  const people: Frame["people"] = [];
  const [length, width, height] = SIZES["pedestrian-0"];
  const add = (id: number, pose: Pose, speed: number, walked: number) =>
    people.push({
      id,
      kind: "person",
      pose,
      length,
      width,
      height,
      speed,
      stride: walked / STRIDE_M,
    });
  const right = (drive.lanes - drive.lane_index - 0.5) * drive.lane_width;
  const left = -(drive.lane_index + 0.5) * drive.lane_width;

  for (let i = 0; i < PAVEMENT_WALKERS; i++) {
    const way = i % 2 ? 1 : -1;
    const pace = WALK_MPS * (0.8 + ((i * 7) % 5) / 10);
    const walked = pace * time;
    const start = (path.length * (i + 0.5)) / PAVEMENT_WALKERS;
    const s = (((start + way * walked) % path.length) + path.length) % path.length;
    const pose = path.at(s, right + 2 + ((i * 3) % 4) * 0.55);
    if (way < 0) pose.heading += Math.PI;
    add(1000 + i, pose, pace, walked);
  }

  drive.route_signals.forEach((signal, k) => {
    for (const [from, to] of signal.red) {
      for (let i = 0; i < 7; i++) {
        const begin = from + 2 + i * 0.9;
        const across = right - left + 3;
        // Nobody sets off who could not reach the median before the light changes.
        if (time < begin || time > to || begin + across / WALK_MPS > to + 4) continue;
        const walked = (time - begin) * WALK_MPS;
        if (walked > across) continue;
        const way = i % 2 ? 1 : -1;
        const pose = path.at(signal.s + 2.6 + ((i * 2) % 5) * 0.55, way > 0 ? right + 1.5 - walked : left - 1.5 + walked);
        pose.heading += (way * Math.PI) / 2;
        add(2000 + k * 50 + i, pose, WALK_MPS, walked);
      }
    }
  });
  return people;
}
