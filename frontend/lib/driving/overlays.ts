/**
 * What the driving system thinks, drawn on the road: the guide line, the braking zone, the
 * path the wheels are pointing at, where that would hit something, recognised objects,
 * free parking spaces, and how far each sensor reaches.
 *
 * Buffers are allocated once and rewritten in place, so a frame allocates nothing large.
 */
import * as THREE from "three";
import type { ParkingSpace } from "./parking.ts";
import type { TrackedObject } from "./perception.ts";
import type { Impact, PredictedPath } from "./planner.ts";
import type { Actor, Box, Point, Pose, RiskLevel, Track } from "./world.ts";

export const COLORS = {
  path: 0x4d8dff,
  clear: 0x3ecf8e,
  caution: 0xe8b339,
  danger: 0xf2555a,
  person: 0xffa94d,
  estimate: 0x5b8cff,
  odometry: 0xf2666b,
  lidar: 0x7fd4ff,
} as const;
export const RISK_COLOR: Record<RiskLevel, number> = {
  clear: COLORS.clear,
  caution: COLORS.caution,
  danger: COLORS.danger,
};

const GROUND_Z = 0.03;
const UP = new THREE.Vector3(0, 0, 1);

function glass(color: number, opacity: number, vertexColors = false): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    opacity,
    vertexColors,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });
}

/** A flat band between two rows of points, fading out along its length. */
class Ribbon {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly position: THREE.BufferAttribute;
  private readonly size: number;

  constructor(size: number, color: number, opacity: number, order: number) {
    this.size = size;
    const fade = new Float32Array(size * 8);
    const index: number[] = [];
    for (let i = 0; i < size; i++) {
      const alpha = 1 - (i / (size - 1)) ** 2;
      fade.set([1, 1, 1, alpha, 1, 1, 1, alpha], i * 8);
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2 + 1, i * 2 - 2, i * 2 + 1, i * 2);
    }
    this.position = new THREE.BufferAttribute(new Float32Array(size * 6), 3);
    this.position.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.position);
    geometry.setAttribute("color", new THREE.BufferAttribute(fade, 4));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, glass(color, opacity, true));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  private pair(i: number, ax: number, ay: number, bx: number, by: number): void {
    this.position.setXYZ(i * 2, ax, ay, GROUND_Z);
    this.position.setXYZ(i * 2 + 1, bx, by, GROUND_Z);
  }

  along(track: Track, from: number, to: number, half: number): void {
    for (let i = 0; i < this.size; i++) {
      const s = from + ((to - from) * i) / (this.size - 1);
      const a = track.at(s, -half);
      const b = track.at(s, half);
      this.pair(i, a.x, a.y, b.x, b.y);
    }
    this.position.needsUpdate = true;
  }

  between(left: readonly Point[], right: readonly Point[]): void {
    for (let i = 0; i < this.size; i++) {
      const k = Math.min(Math.round((i * (left.length - 1)) / (this.size - 1)), left.length - 1);
      this.pair(i, left[k][0], left[k][1], right[k][0], right[k][1]);
    }
    this.position.needsUpdate = true;
  }
}

/** Many coloured line segments in one draw call. */
class Lines {
  readonly object: THREE.LineSegments;
  private readonly position: THREE.BufferAttribute;
  private readonly tint: THREE.BufferAttribute;
  private readonly shade = new THREE.Color();
  private count = 0;

  constructor(segments: number) {
    this.position = new THREE.BufferAttribute(new Float32Array(segments * 6), 3);
    this.tint = new THREE.BufferAttribute(new Float32Array(segments * 6), 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.position);
    geometry.setAttribute("color", this.tint);
    this.object = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }),
    );
    this.object.frustumCulled = false;
  }

  begin(): void {
    this.count = 0;
  }

  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: number): void {
    if (this.count + 2 > this.position.count) return;
    this.shade.setHex(color);
    this.position.setXYZ(this.count, ax, ay, az);
    this.position.setXYZ(this.count + 1, bx, by, bz);
    this.tint.setXYZ(this.count, this.shade.r, this.shade.g, this.shade.b);
    this.tint.setXYZ(this.count + 1, this.shade.r, this.shade.g, this.shade.b);
    this.count += 2;
  }

  box({ pose, length, width, height }: Box, color: number): void {
    const c = Math.cos(pose.heading);
    const s = Math.sin(pose.heading);
    let px = 0;
    let py = 0;
    for (let i = 0; i <= 4; i++) {
      const u = ((i % 4 === 0 || i === 3 ? 1 : -1) * length) / 2;
      const v = ((i % 4 < 2 ? 1 : -1) * width) / 2;
      const x = pose.x + u * c - v * s;
      const y = pose.y + u * s + v * c;
      if (i) {
        this.add(px, py, 0.05, x, y, 0.05, color);
        this.add(px, py, height, x, y, height, color);
        this.add(x, y, 0.05, x, y, height, color);
      }
      px = x;
      py = y;
    }
  }

  end(): void {
    this.object.geometry.setDrawRange(0, this.count);
    this.position.needsUpdate = true;
    this.tint.needsUpdate = true;
  }
}

/** Flat sectors around the car. `at` is the direction in radians, 0 ahead, positive left. */
function sector(at: number, spread: number, near: number, far: number): THREE.BufferGeometry {
  return new THREE.RingGeometry(near, far, 24, 1, at - spread / 2, spread);
}

const ULTRASONIC_REACH = 5;
/** Twelve sensors: where on the body, and which way each looks. */
const ULTRASONIC = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);

export interface OverlayState {
  ego: Pose;
  egoSize: readonly [number, number, number];
  speed: number;
  path: Track;
  /** Distance along `path`, or null when the car has left it. */
  s: number | null;
  stopping: number;
  aheadLevel: RiskLevel;
  actors: readonly Actor[];
  objects: readonly TrackedObject[];
  prediction: PredictedPath | null;
  impact: Impact | null;
  spaces: readonly ParkingSpace[];
  /** Way into the nearest space, when the car is slow enough to take it. */
  manoeuvre: readonly Pose[];
  time: number;
  show: Record<
    "path" | "steering" | "collision" | "braking" | "risk" | "boxes" | "parking" | "radar"
      | "ultrasonic" | "cameras",
    boolean
  >;
}

export class Overlays {
  readonly group = new THREE.Group();
  private readonly guide = new Ribbon(48, COLORS.path, 0.55, 4);
  private readonly braking = new Ribbon(32, COLORS.clear, 0.4, 3);
  private readonly swept = new Ribbon(48, COLORS.path, 0.35, 5);
  private readonly lines = new Lines(2400);
  private readonly zones: THREE.InstancedMesh;
  private readonly spaces: THREE.InstancedMesh;
  private readonly marker = new THREE.Group();
  private readonly markerRing: THREE.Mesh;
  private readonly around = new THREE.Group();
  private readonly radar = new THREE.Group();
  private readonly views = new THREE.Group();
  private readonly ultrasonic: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly shade = new THREE.Color();

  constructor() {
    const flat = (geometry: THREE.BufferGeometry, count: number, opacity: number, order: number) => {
      const mesh = new THREE.InstancedMesh(geometry, glass(0xffffff, opacity), count);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.count = 0;
      return mesh;
    };
    this.zones = flat(new THREE.PlaneGeometry(1, 1), 64 * 4, 0.8, 5);
    this.spaces = flat(new THREE.PlaneGeometry(1, 1), 64, 0.32, 5);

    // Seen from anywhere: a ring on the road, and a post standing in it.
    this.markerRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.8, 40), glass(COLORS.danger, 1));
    this.markerRing.renderOrder = 7;
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 2.6, 8).rotateX(Math.PI / 2).translate(0, 0, 1.3),
      glass(COLORS.danger, 0.9),
    );
    const head = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28).translate(0, 0, 2.8),
      glass(COLORS.danger, 1),
    );
    this.marker.add(this.markerRing, post, head);

    // Typical production ranges: long radar ahead, short radars at the corners.
    for (const [at, spread, far] of [
      [0, 0.32, 150],
      [0.9, 1.2, 60],
      [-0.9, 1.2, 60],
      [Math.PI - 0.6, 1.1, 60],
      [Math.PI + 0.6, 1.1, 60],
    ]) {
      const mesh = new THREE.Mesh(sector(at, spread, 2.6, far), glass(0x9b8cff, 0.07));
      mesh.renderOrder = 2;
      this.radar.add(mesh);
    }
    for (const at of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const mesh = new THREE.Mesh(sector(at, 1.2, 2.6, 28), glass(0xffffff, 0.05));
      mesh.renderOrder = 2;
      this.views.add(mesh);
    }
    for (const at of ULTRASONIC) {
      const mesh = new THREE.Mesh(sector(at, Math.PI / 6.6, 0.9, 1), glass(COLORS.clear, 0.75));
      mesh.renderOrder = 6;
      this.ultrasonic.push(mesh);
      this.around.add(mesh);
    }
    this.around.add(this.radar, this.views);
    this.group.add(
      this.guide.mesh,
      this.braking.mesh,
      this.swept.mesh,
      this.zones,
      this.spaces,
      this.lines.object,
      this.marker,
      this.around,
    );
  }

  update(state: OverlayState): void {
    const { show, ego, path, s } = state;
    const front = state.egoSize[0] / 2;
    const predicting = state.prediction !== null && show.steering;

    this.guide.mesh.visible = show.path && s !== null && !predicting;
    if (this.guide.mesh.visible) this.guide.along(path, s! + front, s! + front + 75, 0.85);
    this.braking.mesh.visible = show.braking && s !== null && state.speed > 1;
    if (this.braking.mesh.visible) {
      this.braking.along(path, s! + front, s! + front + Math.max(state.stopping, 1), 1.25);
      this.braking.mesh.material.color.setHex(RISK_COLOR[state.aheadLevel]);
    }

    this.lines.begin();
    this.swept.mesh.visible = predicting;
    if (predicting) this.drawPrediction(state.prediction!, state.impact);
    this.marker.visible = show.collision && state.impact !== null;
    if (this.marker.visible) {
      const { point } = state.impact!;
      this.marker.position.set(point[0], point[1], GROUND_Z + 0.02);
      this.markerRing.scale.setScalar(1 + 0.35 * (0.5 + 0.5 * Math.sin(state.time * 7)));
    }

    this.drawZones(show.risk ? state.actors : []);
    if (show.boxes) {
      for (const object of state.objects) {
        this.lines.box(object, object.kind === "person" ? COLORS.person : COLORS.lidar);
        // A second of travel, so direction and speed read at a glance.
        const z = object.height * 0.5;
        const { x, y } = object.pose;
        this.lines.add(x, y, z, x + object.vx, y + object.vy, z, 0xffffff);
      }
    }
    this.drawSpaces(show.parking ? state.spaces : [], show.parking ? state.manoeuvre : []);
    if (show.radar) {
      for (const object of state.objects) {
        this.lines.add(ego.x, ego.y, 0.6, object.pose.x, object.pose.y, 0.6, 0x9b8cff);
      }
    }
    this.lines.end();

    this.around.position.set(ego.x, ego.y, GROUND_Z);
    this.around.rotation.z = ego.heading;
    this.radar.visible = show.radar;
    this.views.visible = show.cameras;
    this.drawUltrasonic(show.ultrasonic, ego, state.egoSize, state.actors);
  }

  private drawPrediction({ poses, left, right }: PredictedPath, impact: Impact | null): void {
    this.swept.between(left, right);
    const color = impact ? COLORS.danger : COLORS.path;
    this.swept.mesh.material.color.setHex(color);
    for (const side of [left, right]) {
      for (let i = 1; i < side.length; i++) {
        this.lines.add(side[i - 1][0], side[i - 1][1], 0.05, side[i][0], side[i][1], 0.05, color);
      }
    }
    // A bar across the path every second or so gives it a scale in time.
    for (let i = 10; i < Math.min(left.length, poses.length); i += 10) {
      this.lines.add(left[i][0], left[i][1], 0.05, right[i][0], right[i][1], 0.05, color);
    }
  }

  private drawZones(actors: readonly Actor[]): void {
    let count = 0;
    for (const { pose, length, width, level } of actors) {
      if (count === this.zones.instanceMatrix.count) break;
      this.turn.setFromAxisAngle(UP, pose.heading);
      const c = Math.cos(pose.heading), s = Math.sin(pose.heading);
      const l = length + 0.5, w = width + 0.5, stroke = 0.1;
      this.shade.setHex(RISK_COLOR[level]);
      for (const sign of [-1, 1]) {
        const side = sign * (w - stroke) / 2;
        this.at.set(pose.x - s * side, pose.y + c * side, GROUND_Z);
        this.scale.set(l, stroke, 1);
        this.zones.setMatrixAt(count, this.matrix.compose(this.at, this.turn, this.scale));
        this.zones.setColorAt(count++, this.shade);
        const end = sign * (l - stroke) / 2;
        this.at.set(pose.x + c * end, pose.y + s * end, GROUND_Z);
        this.scale.set(stroke, w - 2 * stroke, 1);
        this.zones.setMatrixAt(count, this.matrix.compose(this.at, this.turn, this.scale));
        this.zones.setColorAt(count++, this.shade);
      }
    }
    publish(this.zones, count);
  }

  private drawSpaces(spaces: readonly ParkingSpace[], way: readonly Pose[]): void {
    let count = 0;
    for (const { pose, length, width, fits } of spaces) {
      if (count === this.spaces.instanceMatrix.count) break;
      const color = fits ? COLORS.clear : COLORS.caution;
      this.turn.setFromAxisAngle(UP, pose.heading);
      this.at.set(pose.x, pose.y, GROUND_Z);
      this.scale.set(length, width, 1);
      this.spaces.setMatrixAt(count, this.matrix.compose(this.at, this.turn, this.scale));
      this.spaces.setColorAt(count++, this.shade.setHex(color));
      this.lines.box({ id: 0, kind: "car", pose, length, width, height: 0.1 }, color);
    }
    publish(this.spaces, count);
    for (let i = 1; i < way.length; i++) {
      this.lines.add(way[i - 1].x, way[i - 1].y, 0.08, way[i].x, way[i].y, 0.08, COLORS.clear);
    }
  }

  private drawUltrasonic(
    visible: boolean,
    ego: Pose,
    [length, width]: readonly [number, number, number],
    actors: readonly Actor[],
  ): void {
    ULTRASONIC.forEach((at, i) => {
      const mesh = this.ultrasonic[i];
      mesh.visible = visible;
      if (!visible) return;
      // Where this direction leaves the body.
      const skin = Math.min(
        length / 2 / Math.max(Math.abs(Math.cos(at)), 1e-3),
        width / 2 / Math.max(Math.abs(Math.sin(at)), 1e-3),
      );
      const heading = ego.heading + at;
      let free = ULTRASONIC_REACH;
      for (let d = 0.2; d < ULTRASONIC_REACH; d += 0.2) {
        const x = ego.x + Math.cos(heading) * (skin + d);
        const y = ego.y + Math.sin(heading) * (skin + d);
        if (actors.some((actor) => inside(actor, x, y))) {
          free = d;
          break;
        }
      }
      mesh.scale.setScalar(skin + 0.4 + free * 0.5);
      mesh.material.opacity = free < ULTRASONIC_REACH ? 0.9 : 0.2;
      mesh.material.color.setHex(
        free < 1 ? COLORS.danger : free < 2.5 ? COLORS.caution : COLORS.clear,
      );
    });
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
  }
}

function publish(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function inside({ pose, length, width }: Box, x: number, y: number): boolean {
  const dx = x - pose.x;
  const dy = y - pose.y;
  const u = dx * Math.cos(pose.heading) + dy * Math.sin(pose.heading);
  const v = -dx * Math.sin(pose.heading) + dy * Math.cos(pose.heading);
  return Math.abs(u) < length / 2 && Math.abs(v) < width / 2;
}
