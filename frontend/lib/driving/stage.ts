/**
 * Runs the drive: the clock, the simulated sensors, the algorithms, and every picture.
 *
 * All pictures come from one WebGL context. The main view is drawn every frame; the small
 * ones take turns, each drawn into a corner of the canvas and copied out before the main
 * view covers it.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { LiveFeeds, SlamMap } from "./api.ts";
import { Lidar } from "./lidar.ts";
import type { OverlayState } from "./overlays.ts";
import { findSpaces, parkingPath } from "./parking.ts";
import { detect, Tracker } from "./perception.ts";
import {
  assessLaneChange,
  predictImpact,
  predictPath,
  replayMotion,
  steerLimit,
  ManualPhysics,
  type CarState,
  type PredictedPath,
  type Rect,
} from "./planner.ts";
import { replayRange, replayStep } from "./replay.ts";
import { DrivingScene, type Conditions } from "./scene.ts";
import { attachedViews, dashcam, type ViewId } from "./views.ts";
import { DASH, mountedLens } from "./frontVision.ts";
import {
  assessRisk,
  duration,
  EGO_MODEL,
  frameAt,
  SIZES,
  type Actor,
  type Box,
  type Drive,
  type Frame,
  type Pose,
} from "./world.ts";
import { useDrivingStore, type ViewMode, type WeatherMode } from "@/store/drivingStore";

const SENSE_S = 0.1;
/** Bays are only looked for at walking to side-street pace, and less often. */
const PARKING_SPEED = 8;
const PARKING_S = 0.5;
const SCAN_REACH = 90;
/** Slower than this per frame, and the small views get every other frame. */
const BUSY_S = 1 / 40;
const MAX_RATIO = 1.5;
const MIN_RATIO = 0.6;

/** Where each camera sits on the car (ahead, left, up), which way it looks, and how wide. */
const MOUNTS: Record<Exclude<ViewId, "lidar">, { at: [number, number, number]; yaw: number; pitch: number; fov: number }> = {
  front: { at: [2.45, 0, 1.25], yaw: 0, pitch: -0.05, fov: 58 },
  left: { at: [0.4, 1.05, 1.15], yaw: 1.75, pitch: -0.12, fov: 68 },
  right: { at: [0.4, -1.05, 1.15], yaw: -1.75, pitch: -0.12, fov: 68 },
  rear: { at: [-2.45, 0, 1.15], yaw: Math.PI, pitch: -0.1, fov: 64 },
  aerial: { at: [-6, 0, 44], yaw: 0, pitch: -1.35, fov: 48 },
};

const CHASES: Record<Exclude<ViewMode, "map" | "dash">, { back: number; up: number; ahead: number }> = {
  chase: { back: 10.5, up: 4.6, ahead: 10 },
  top: { back: 12, up: 78, ahead: 10 },
  slam: { back: 42, up: 34, ahead: 18 },
};

export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(48, 1, 0.3, 2500);
  private readonly small = new THREE.PerspectiveCamera(60, 1, 0.1, 1200);
  private readonly controls: OrbitControls;
  private readonly watcher: ResizeObserver;
  private readonly lidar: Lidar;
  private readonly tracker = new Tracker();
  private readonly physics = new ManualPhysics();
  private fixed: readonly Rect[] = [];
  private contactUntil = 0;
  private readonly length: number;
  private scene: DrivingScene | null = null;
  private slam: SlamMap | null = null;
  private night = true;
  private weather: LiveFeeds["weather"] = null;

  private request = 0;
  private last = 0;
  private time = 0;
  private car: CarState | null = null;
  private sensed = Infinity;
  private searched = Infinity;
  private prediction: PredictedPath | null = null;
  private manoeuvre: Pose[] = [];
  private frameTime = 1 / 60;
  private ratio: number;
  private sinceResize = 0;
  private turn = 0;
  private frames = 0;
  private heading: number | null = null;
  private disposed = false;
  private lastVideoFrame = -1;
  private lastVideo: HTMLVideoElement | null = null;
  private lastLanes = false;

  constructor(
    private readonly host: HTMLElement,
    private readonly drive: Drive,
  ) {
    this.length = duration(drive);
    this.ratio = Math.min(window.devicePixelRatio, MAX_RATIO);
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.setPixelRatio(this.ratio);
    const canvas = this.renderer.domElement;
    canvas.className = "absolute inset-0 size-full touch-none";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "3D view of the drive");
    host.append(canvas);

    this.camera.up.set(0, 0, 1);
    this.small.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.minDistance = 4;
    this.controls.maxDistance = 400;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.addEventListener("start", this.release);

    this.lidar = new Lidar(drive.buildings, drive.footage?.posts ?? []);
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(host);
  }

  async start(): Promise<void> {
    const scene = await DrivingScene.load(this.renderer, this.drive, this.lidar, () => this.disposed);
    if (!scene) return;
    if (this.disposed) {
      scene.dispose();
      return;
    }
    this.scene = scene;
    this.fixed = [...scene.parked, ...scene.barriers];
    scene.setNight(this.night);
    if (this.slam) scene.setSlam(this.slam);
    this.resize();
    this.last = performance.now();
    this.request = requestAnimationFrame(this.tick);
  }

  setNight(night: boolean): void {
    this.night = night;
    this.scene?.setNight(night);
  }

  setSlam(slam: SlamMap): void {
    if (this.slam === slam) return;
    this.slam = slam;
    this.scene?.setSlam(slam);
  }

  setWeather(weather: LiveFeeds["weather"]): void {
    this.weather = weather;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.request);
    this.watcher.disconnect();
    this.controls.dispose();
    this.scene?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private readonly release = () => {
    if (useDrivingStore.getState().following) useDrivingStore.setState({ following: false });
  };

  private resize(): void {
    const { clientWidth, clientHeight } = this.host;
    if (!clientWidth || !clientHeight) return;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    this.scene?.setSize();
  }

  /** Trades sharpness for speed, slowly enough not to be seen hunting. */
  private adapt(dt: number): void {
    this.frameTime += (dt - this.frameTime) * 0.05;
    this.sinceResize += dt;
    if (this.sinceResize < 2) return;
    const top = Math.min(window.devicePixelRatio, MAX_RATIO);
    let ratio = this.ratio;
    if (this.frameTime > 1 / 38) ratio = Math.max(ratio * 0.85, MIN_RATIO);
    else if (this.frameTime < 1 / 57) ratio = Math.min(ratio * 1.08, top);
    this.sinceResize = 0;
    if (Math.abs(ratio - this.ratio) < 0.03) return;
    this.ratio = ratio;
    this.resize();
  }

  private readonly tick = (now: number): void => {
    this.request = requestAnimationFrame(this.tick);
    // A queued RAF timestamp can predate the end of loading.
    const elapsed = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    const dt = Math.min(elapsed, 0.1);
    if (elapsed > 0 && elapsed < 0.5) this.adapt(elapsed);

    const scene = this.scene!;
    const state = useDrivingStore.getState();
    if (state.driveId !== this.drive.id) return;
    const { mode, features } = state;
    const moved = this.advance(dt);
    if (moved) {
      this.car = null;
      this.physics.reset();
      this.contactUntil = 0;
    }
    const frame = this.frame(dt);
    if (moved) {
      scene.cut();
      this.searched = Infinity;
      this.tracker.reset();
      this.heading = null;
    }
    this.sensed += dt;
    this.searched += dt;
    if (this.sensed >= SENSE_S || moved) {
      this.think(frame, Math.min(this.sensed, 0.5));
      this.sensed = 0;
    }

    const { objects, impact, spaces } = useDrivingStore.getState();
    const overlay: OverlayState = {
      ego: frame.ego,
      egoSize: SIZES[EGO_MODEL],
      speed: frame.speed,
      path: scene.path,
      s: this.car ? null : frame.s,
      stopping: frame.stopping,
      aheadLevel: frame.ahead?.level ?? "clear",
      actors: frame.actors,
      objects,
      prediction: this.prediction,
      impact,
      spaces,
      manoeuvre: this.manoeuvre,
      time: frame.time,
      show: features,
    };
    this.aim(mode, frame.ego, dt, frame.speed);
    scene.update(
      {
        frame,
        overlay,
        conditions: conditionsOf(state.weather, this.weather),
        mapping: mode === "slam",
        show: features,
        dt,
      },
      this.camera,
    );
    this.readDashcam(frame, moved);
    this.renderSmall(frame);
    if (mode !== "map") scene.render(this.camera, dt);
  };

  /** Moves the clock. True after a jump. */
  private advance(dt: number): boolean {
    const { playing, seek, control, section, frame } = useDrivingStore.getState();
    const range = replayRange(this.length, section, !!this.drive.footage);
    // Selecting another section clears the frame without reloading the scene.
    const target = seek ?? (frame === null ? range.start : null);
    const video = control === "replay" && this.drive.footage ? dashcam?.video : null;
    const elapsed = video && video.readyState >= 1 && !video.paused
      ? Math.max(0, video.currentTime - this.time) : dt;
    const step = replayStep(range, this.time, playing ? elapsed : 0, target);
    this.time = step.time;
    if (video && video.readyState >= 1 && step.moved) video.currentTime = step.time;
    if (seek !== null) useDrivingStore.setState({ seek: null });
    let moved = step.moved;
    if (control === "replay" && this.car) {
      this.car = null;
      moved = true;
    }
    return moved;
  }

  private frame(dt: number): Frame {
    const { control, playing, steer, pedal } = useDrivingStore.getState();
    const frame = frameAt(this.drive, this.scene!.path, this.time);
    if (control === "replay") return frame;
    this.car ??= { ...frame.ego, speed: frame.speed, wheel: 0 };
    const scene = this.scene!;
    this.car = this.physics.step(this.car, steer, pedal, playing ? dt : 0, frame,
      this.fixed, scene.walls);
    if (this.physics.contact) this.contactUntil = performance.now() + 650;
    return driven(frame, this.car, pedal);
  }

  /** The algorithms, ten times a second, and what the panels show. */
  private think(frame: Frame, dt: number): void {
    const { features, steer, playing, spaces: known } = useDrivingStore.getState();
    const { ego } = frame;
    const boxes: Box[] = [...frame.actors, ...frame.oncoming, ...frame.people, ...this.scene!.parked]
      .filter(({ pose }) => Math.hypot(pose.x - ego.x, pose.y - ego.y) < SCAN_REACH);
    if (features.lidar) {
      this.lidar.scan(ego, boxes);
    } else {
      this.tracker.reset();
    }
    const objects = features.lidar
      ? this.tracker.update(ego, detect(this.lidar.positions, this.lidar.count, ego), dt)
      : [];

    const wheel = this.car && playing ? this.car.wheel : steer * steerLimit(frame.speed);
    const steering = this.car !== null || Math.abs(steer) > 0.02;
    this.prediction = steering ? predictPath(ego, frame.speed, wheel) : null;
    // Only what the sensors found counts. Radar alone gives the traffic, without people.
    const movers = features.lidar
      ? objects.map((box) => ({ box, vx: box.vx, vy: box.vy }))
      : features.radar
        ? [...frame.actors, ...frame.oncoming].map((box) => ({
            box,
            vx: box.speed * Math.cos(box.pose.heading),
            vy: box.speed * Math.sin(box.pose.heading),
          }))
        : [];

    let spaces = known;
    if (!features.parking || Math.abs(frame.speed) > PARKING_SPEED) {
      this.searched = Infinity;
      spaces = [];
      this.manoeuvre = [];
    } else if (this.searched > PARKING_S) {
      this.searched = 0;
      spaces = findSpaces(ego, boxes, this.drive);
      const target = spaces
        .filter((space) => space.fits)
        .reduce<(typeof spaces)[number] | null>((a, b) => (a && a.distance <= b.distance ? a : b), null);
      this.manoeuvre = target && Math.abs(frame.speed) < 3 ? parkingPath(ego, target) : [];
    }

    useDrivingStore.setState({
      frame,
      contact: this.car !== null && performance.now() < this.contactUntil,
      objects,
      impact:
        features.collision
          ? predictImpact(this.prediction ?? replayMotion(this.drive, this.scene!.path, frame.time), movers, this.scene!.walls)
          : null,
      laneChange: this.car
        ? null
        : {
            left: assessLaneChange(frame, this.drive, "left"),
            right: assessLaneChange(frame, this.drive, "right"),
          },
      spaces,
      slamError: this.car ? null : this.scene!.slamErrorAt(frame.time),
      fps: Math.round(1 / this.frameTime),
    });
  }

  private aim(mode: ViewMode, ego: Pose, dt: number, speed: number): void {
    const { camera, controls } = this;
    const dash = mode === "dash" && useDrivingStore.getState().following;
    if (dash) {
      const c = Math.cos(ego.heading), s = Math.sin(ego.heading);
      const lens = this.drive.footage ? DASH : mountedLens(58, 16 / 9, -0.05, 1.25, 2.45);
      // Match object-cover cropping of the Front panel, including the off-centre horizon.
      const aspect = this.host.clientWidth / Math.max(1, this.host.clientHeight);
      const w = lens.fy / lens.fx;
      const scale = Math.max(1, aspect / w);
      camera.near = this.drive.footage ? 1.95 : 0.12;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(0.5 / lens.fy));
      camera.setViewOffset(w, 1, lens.cx * w - aspect / (2 * scale),
        lens.cy - 0.5 / scale, aspect / scale, 1 / scale);
      camera.position.set(ego.x + c * lens.offset, ego.y + s * lens.offset, lens.height);
      camera.lookAt(camera.position.x + c, camera.position.y + s, lens.height + Math.tan(lens.pitch));
      controls.target.set(ego.x, ego.y, 1);
      camera.updateMatrixWorld();
      this.heading = ego.heading;
      return;
    }
    if (camera.view?.enabled) {
      camera.near = 0.3;
      camera.fov = 48;
      camera.aspect = this.host.clientWidth / Math.max(1, this.host.clientHeight);
      camera.clearViewOffset();
    }
    if (!useDrivingStore.getState().following) {
      // The view the user chose rides along with the car.
      const dx = ego.x - controls.target.x;
      const dy = ego.y - controls.target.y;
      controls.target.set(ego.x, ego.y, 1);
      camera.position.x += dx;
      camera.position.y += dy;
      controls.update();
      camera.updateMatrixWorld();
      return;
    }
    const { back, up, ahead } = CHASES[mode === "map" || mode === "dash" ? "chase" : mode];
    this.heading ??= ego.heading;
    const turn = ego.heading - this.heading;
    this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 4));
    const [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    const look = mode === "chase" ? Math.min(1, Math.abs(speed) / 25) : 0;
    const distance = back + look * 2;
    camera.position.set(ego.x - distance * c, ego.y - distance * s, up + look * 0.65);
    controls.target.set(ego.x, ego.y, 1);
    camera.lookAt(ego.x + (ahead + look * 6) * c, ego.y + (ahead + look * 6) * s, 1);
    camera.updateMatrixWorld();
  }

  private readDashcam(frame: Frame, moved: boolean) {
    const { features, control } = useDrivingStore.getState();
    const scene = this.scene!;
    const camera = control === "replay" && this.drive.footage ? dashcam : null;
    const enabled = features.cameras && features.frontVision;
    if (!enabled || moved || this.lastVideo !== (camera?.video ?? null) || features.lanes !== this.lastLanes) {
      scene.vision.clear();
      this.lastVideoFrame = -1;
      this.lastVideo = camera?.video ?? null;
      this.lastLanes = features.lanes;
      camera?.overlay.getContext("2d")?.clearRect(0, 0, camera.overlay.width, camera.overlay.height);
    }
    if (!enabled || !camera || !this.drive.footage) return;
    const { video, overlay } = camera;
    if (video.readyState < 2 || video.seeking || Math.abs(frame.time - video.currentTime) > 0.4) {
      scene.vision.clear();
      overlay.getContext("2d")?.clearRect(0, 0, overlay.width, overlay.height);
      this.lastVideoFrame = -1;
      return;
    }
    const hz = this.drive.footage.hz;
    // A paused seek can display a different frame from floor(currentTime * hz).
    const index = camera.mediaTime === null ? Math.floor(video.currentTime * hz)
      : Math.round(camera.mediaTime * hz);
    if (Math.abs(index / hz - video.currentTime) > 1.5 / hz) {
      this.lastVideoFrame = -1;
      scene.vision.clear();
      overlay.getContext("2d")?.clearRect(0, 0, overlay.width, overlay.height);
      return;
    }
    if (index === this.lastVideoFrame) return;
    this.lastVideoFrame = index;
    const seen = frameAt(this.drive, scene.path, index / hz);
    scene.vision.scan(video, overlay, DASH, seen.ego, [...seen.actors, ...seen.people], features.lanes);
  }

  private renderSmall(frame: Frame): void {
    const { ego } = frame;
    if (this.frameTime > BUSY_S && this.frames++ % 2) return;
    const views = [...attachedViews()];
    if (views.length === 0) return;
    const [id, target] = views[this.turn++ % views.length];
    const full = this.renderer.domElement;
    if (!target.width || !target.height) return;
    const fit = Math.min(1, full.width / target.width, full.height / target.height);
    const width = Math.floor(target.width * fit);
    const height = Math.floor(target.height * fit);

    const { renderer } = this;
    const ratio = renderer.getPixelRatio();
    renderer.setViewport(0, 0, width / ratio, height / ratio);
    renderer.setScissor(0, 0, width / ratio, height / ratio);
    renderer.setScissorTest(true);
    if (id === "lidar") {
      const { lidarCamera } = this.scene!;
      const [c, s] = [Math.cos(ego.heading), Math.sin(ego.heading)];
      lidarCamera.aspect = width / height;
      lidarCamera.position.set(ego.x - 22 * c, ego.y - 22 * s, 24);
      lidarCamera.lookAt(ego.x + 8 * c, ego.y + 8 * s, 0);
      lidarCamera.updateProjectionMatrix();
      this.scene!.renderLidar();
    } else {
      this.mount(id, ego, width / height);
      this.scene!.renderView(this.small, id === "aerial");
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, full.width / ratio, full.height / ratio);
    // Canvas rows count from the top, WebGL's from the bottom.
    target
      .getContext("2d")
      ?.drawImage(full, 0, full.height - height, width, height, 0, 0, target.width, target.height);
    const { features } = useDrivingStore.getState();
    if (id === "front" && features.frontVision && features.cameras) {
      const { pitch, fov, at } = MOUNTS.front;
      const lens = mountedLens(fov, width / height, pitch, at[2], at[0]);
      const boxes: Box[] = features.traffic ? [...frame.actors, ...frame.oncoming, ...this.scene!.parked] : [];
      if (features.people) boxes.push(...frame.people);
      this.scene!.vision.scan(target, target, lens, ego, boxes, features.lanes);
    }
  }

  private mount(id: Exclude<ViewId, "lidar">, ego: Pose, aspect: number): void {
    const { at: [ahead, left, up], yaw, pitch, fov } = MOUNTS[id];
    const { small } = this;
    const [c, s] = [Math.cos(ego.heading), Math.sin(ego.heading)];
    const look = ego.heading + yaw;
    small.position.set(ego.x + ahead * c - left * s, ego.y + ahead * s + left * c, up);
    small.lookAt(
      small.position.x + Math.cos(look) * Math.cos(pitch),
      small.position.y + Math.sin(look) * Math.cos(pitch),
      up + Math.sin(pitch),
    );
    small.fov = fov;
    small.aspect = aspect;
    small.layers.set(0);
    small.updateProjectionMatrix();
  }
}

/** The recorded moment, with the user's own car in place of the recorded one. */
function driven(frame: Frame, car: CarState, pedal: number): Frame {
  const { x, y, heading, speed } = car;
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const [length, width] = SIZES[EGO_MODEL];
  let ahead: Actor | null = null;
  const actors = frame.actors.map((actor) => {
    const dx = actor.pose.x - x;
    const dy = actor.pose.y - y;
    const along = dx * c + dy * s;
    const across = dy * c - dx * s;
    const gap = Math.abs(along) - (length + actor.length) / 2;
    const inLane = Math.abs(across) < (width + actor.width) / 2;
    const risk =
      inLane && along > 0 ? assessRisk(gap, speed, actor.speed) : { ttc: null, level: "clear" as const };
    const seen: Actor = { ...actor, ...risk, gap, lane: Math.round(-across / 3.3) };
    if (inLane && along > 0 && (!ahead || gap < ahead.gap)) ahead = seen;
    return seen;
  });
  return {
    ...frame,
    ego: { x, y, heading },
    speed,
    braking: pedal < 0 || Math.abs(speed) < 0.3,
    actors,
    ahead,
    signal: null,
  };
}

/** What falls and blows: the weather service's answer, or what the user asked to see. */
export function conditionsOf(mode: WeatherMode, live: LiveFeeds["weather"]): Conditions {
  if (mode === "clear") return { rain: 0, snow: 0, wind: [0, 0] };
  if (mode === "rain") return { rain: 6, snow: 0, wind: [2, -1] };
  if (mode === "snow") return { rain: 0, snow: 0.8, wind: [1.5, -1] };
  if (!live) return { rain: 0, snow: 0, wind: [0, 0] };
  const from = ((live.wind_from_deg ?? 0) * Math.PI) / 180;
  const speed = live.wind_mps ?? 0;
  const amount = live.precipitation_mm;
  const type =
    live.precipitation_type && live.precipitation_type !== "none"
      ? live.precipitation_type
      : amount > 0 ? (live.temperature_c <= 0 ? "snow" : "rain") : "none";
  return {
    rain: type === "rain" || type === "sleet" ? Math.max(amount, 0.5) : 0,
    snow: type === "snow" ? Math.min(0.3 + amount / 3, 1) : 0,
    wind: [-Math.sin(from) * speed, -Math.cos(from) * speed],
  };
}
