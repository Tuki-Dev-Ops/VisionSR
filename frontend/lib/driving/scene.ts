/**
 * One drive as a 3D world: streets, city, traffic, weather and light, and the driving
 * system's own view of it all. Metres, x east, y north, z up.
 *
 * The scene knows nothing of the page. `DrivingStage` owns the canvas and the clock; it
 * calls `update` with the state of the world and `render` with a camera.
 */
import * as THREE from "three";
import { apiUrl } from "@/lib/api";
import { City } from "./city.ts";
import { Barriers } from "./barriers.ts";
import type { SlamMap } from "./api.ts";
import { AmbientOcclusion, ContactShadows } from "./effects/occlusion.ts";
import { MotionBlur } from "./effects/motionBlur.ts";
import { Spray, Weather } from "./effects/particles.ts";
import { WetRoad } from "./effects/reflection.ts";
import { SnowCover, Snowfall } from "./effects/snow.ts";
import { TyreTracks } from "./effects/tracks.ts";
import { LightBeams } from "./effects/volumetric.ts";
import type { Lidar } from "./lidar.ts";
import { FrontVision } from "./frontVision.ts";
import { loadMaterials, setCityClip, type SceneMaterials } from "./materials.ts";
import {
  Instances,
  loadCity,
  loadModels,
  modelMaterials,
  setLampStrength,
  type ModelLibrary,
} from "./models.ts";
import { COLORS, Overlays, type OverlayState } from "./overlays.ts";
import { parkedCars, parkingBays, type ParkedCar } from "./parking.ts";
import { WallIndex } from "./planner.ts";
import { buildRoads, KERB, RoadIndex, roadLines, streetscape, type Placement } from "./roads.ts";
import {
  EGO_MODEL,
  SIZES,
  signalState,
  Track,
  type Drive,
  type Frame,
  type SignalState,
} from "./world.ts";

/** The driving system's drawings: main and aerial views only. */
const OVERLAY = 1;
/** Rain, snow and shafts of light: main view only, where the motion blur expects them. */
const AIR = 2;
/** The LiDAR view draws this layer alone. */
const LIDAR = 3;

const EGO_COLOR = "#e4e7ea";
/** Props further than this from the car are left out. */
const PROP_VIEW = 230;
/** People and landmarks use the same explicit world-space budget as the city clip. */
const LANDMARK_VIEW = 350;
const PEOPLE_VIEW = 230;
const LAMP_VIEW = 130;
const LENSES: readonly { state: SignalState | null; y: number; color: number }[] = [
  { state: "red", y: 5.875, color: 0xff3b30 },
  { state: "yellow", y: 5.025, color: 0xffc02e },
  { state: null, y: 4.175, color: 0x2fe08a }, // the left-turn arrow: nothing tells us its phase
  { state: "green", y: 3.325, color: 0x2fe08a },
];
const LENS_OFF = 0x14171b;

export interface Conditions {
  /** Millimetres an hour. */
  rain: number;
  /** 0 to 1: how much falls, and how much lies. */
  snow: number;
  /** Metres per second, east and north. */
  wind: [number, number];
}

export interface SceneState {
  frame: Frame;
  overlay: OverlayState;
  conditions: Conditions;
  mapping: boolean;
  show: Record<
    | "lidar" | "lanes" | "signals" | "traffic" | "people" | "buildings" | "street" | "lights"
    | "reflections" | "occlusion" | "motionBlur" | "satellite",
    boolean
  >;
  dt: number;
}

export class DrivingScene {
  readonly vision = new FrontVision();
  readonly path: Track;
  readonly parked: ParkedCar[];
  readonly barriers: { pose: Placement; length: number; width: number }[];
  readonly walls: WallIndex;
  /** Draws only the point cloud and recognised objects, for the LiDAR panel. */
  readonly lidarCamera = new THREE.PerspectiveCamera(50, 2, 1, 400);

  private readonly scene = new THREE.Scene();
  private readonly world = new THREE.Group();
  private readonly imagery = new Map<number, THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>>();
  private readonly tileLoader = new THREE.TextureLoader();
  private disposed = false;
  private readonly paint = new THREE.Group();
  private readonly city: City;
  private readonly mappedBarriers: Barriers;
  private readonly ego = new THREE.Object3D();
  private readonly instances: Instances;
  private readonly overlays = new Overlays();
  private readonly beams = new LightBeams();
  private readonly spray = new Spray();
  private readonly rain = new Weather();
  private readonly snowfall = new Snowfall();
  private readonly snow = new SnowCover();
  private readonly tracks: TyreTracks;
  private readonly wet = new WetRoad();
  private readonly contact = new ContactShadows();
  private readonly occlusion = new AmbientOcclusion();
  private readonly output: MotionBlur;
  private readonly cloud: THREE.Points;
  private readonly sun = new THREE.DirectionalLight(0xffffff, 0);
  private readonly fill = new THREE.HemisphereLight(0xffffff, 0x2a2d33, 0);
  private readonly fog = new THREE.FogExp2(0x0d1119, 0);
  private readonly lenses: THREE.InstancedMesh;
  private readonly signals: Placement[];
  private readonly lensMatrices: Float32Array;
  private readonly flat: THREE.MeshStandardMaterial[];
  private readonly props: Placement[];
  private readonly shade = new THREE.Color();
  private readonly beamFrom = new THREE.Vector3();
  private readonly beamAlong = new THREE.Vector3();
  private readonly size = new THREE.Vector2();
  private readonly viewer = new THREE.Vector3();
  private slam: { data: SlamMap; group: THREE.Group; cloud: THREE.Points; trails: THREE.Line[] } | null =
    null;
  private night = true;
  private showOcclusion = true;
  private blurred = true;
  private mirrored = true;

  static async load(renderer: THREE.WebGLRenderer, drive: Drive, lidar: Lidar, cancelled = () => false) {
    const [models, materials, city] = await Promise.all([
      loadModels(),
      loadMaterials(renderer),
      loadCity(drive.id, drive.survey),
    ]);
    if (cancelled()) {
      materials.dispose();
      return null;
    }
    return new DrivingScene(renderer, drive, lidar, models, materials, city);
  }

  private constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly drive: Drive,
    private readonly lidar: Lidar,
    models: ModelLibrary,
    private readonly materials: SceneMaterials,
    city: Awaited<ReturnType<typeof loadCity>>,
  ) {
    this.path = new Track(drive.path);
    this.parked = parkedCars(drive);
    this.instances = new Instances(models);
    this.tracks = new TyreTracks(renderer);
    this.output = new MotionBlur(renderer);

    const lines = roadLines(drive);
    const index = new RoadIndex(lines);
    this.props = streetscape(drive, index);
    this.mappedBarriers = new Barriers(drive.barriers);
    this.world.add(this.mappedBarriers);
    this.snow.apply(this.mappedBarriers.surface, "object");
    const footprints = city.length ? city.filter(b => (b.low ?? 0) < SIZES[EGO_MODEL][2])
      .flatMap(b => [b.ring, ...(b.holes ?? [])].map(ring => ({ ring, h: b.h, d: 0 })))
      : drive.buildings;
    this.walls = new WallIndex(footprints, this.mappedBarriers.segments);
    this.barriers = this.props.map((pose) => {
      const [length, width] = models.get(pose.model)!.meta.size;
      // Only the trunk or supporting pole reaches the height of a car.
      if (pose.model === "street-tree") return { pose, length: 0.36, width: 0.36 };
      if (/signal|lamp|camera|sign/.test(pose.model)) return { pose, length: 0.24, width: 0.24 };
      return { pose, length, width };
    });
    const roads = buildRoads(drive, lines, index);
    const marking = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.65 });
    const [white, yellow] = [marking(0xdfe2e6), marking(0xe0a21c)];
    this.flat = [white, yellow];
    this.paint.add(
      new THREE.Mesh(roads.paint, white),
      new THREE.Mesh(roads.centre, yellow),
      this.bays(white),
    );
    const earth = new THREE.PlaneGeometry(4000, 4000, 1, 1);
    const uv = earth.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4000, uv.getY(i) * 4000);
    const ground = new THREE.Mesh(earth, materials.ground);
    ground.position.z = -0.06;
    this.city = new City(city, materials);
    this.world.add(
      ground,
      new THREE.Mesh(roads.road, materials.road),
      new THREE.Mesh(roads.pavement, materials.pavement),
      new THREE.Mesh(roads.kerb, materials.concrete),
      this.paint,
      this.city,
      this.instances.group,
      this.contact.mesh,
    );

    this.signals = this.props.filter((prop) => prop.model === "traffic-signal");
    this.lenses = this.buildLenses();
    this.lensMatrices = new Float32Array(this.lenses.instanceMatrix.array);
    this.world.add(this.lenses);

    // Hooks nest: the wet road wraps the asphalt's own, and snow lies over both.
    this.wet.apply(materials.road);
    this.snow.setTracks(this.tracks);
    this.snow.apply(materials.road, "road");
    this.snow.apply(white, "road");
    this.snow.apply(yellow, "road");
    this.snow.apply(materials.ground, "ground");
    this.snow.apply(materials.pavement, "ground");
    for (const material of [materials.concrete, materials.roof, materials.shop]) {
      this.snow.apply(material, "object");
    }
    this.snow.apply(modelMaterials.detail, "object");
    this.snow.apply(modelMaterials.paint, "object");
    this.snow.apply(modelMaterials.paintFar, "object");
    this.tracks.setLanes(this.drivenLanes());

    const points = new THREE.BufferGeometry();
    points.setAttribute(
      "position",
      new THREE.BufferAttribute(lidar.positions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    this.cloud = new THREE.Points(points, heightColored(0.1));
    this.cloud.frustumCulled = false;

    const [length, width, height] = SIZES[EGO_MODEL];
    this.output.setEgo(
      this.ego,
      new THREE.Box3(
        new THREE.Vector3(-length / 2 - 0.1, -width / 2 - 0.2, 0.03),
        new THREE.Vector3(length / 2 + 0.1, width / 2 + 0.2, height + 0.1),
      ),
    );
    setLayer(this.overlays.group, OVERLAY);
    this.vision.lines.layers.set(OVERLAY);
    this.scene.add(this.vision.lines);
    this.cloud.layers.set(OVERLAY);
    this.cloud.layers.enable(LIDAR);
    for (const object of [this.beams.group, this.rain.object, this.snowfall.mesh, this.spray.object]) {
      setLayer(object, AIR);
    }
    this.lidarCamera.up.set(0, 0, 1);
    this.lidarCamera.layers.set(LIDAR);

    this.scene.fog = this.fog;
    this.scene.environmentRotation.copy(materials.rotation);
    this.scene.backgroundRotation.copy(materials.rotation);
    this.scene.add(
      this.world,
      this.ego,
      this.sun,
      this.fill,
      this.overlays.group,
      this.cloud,
      this.beams.group,
      this.spray.object,
      this.rain.object,
      this.snowfall.mesh,
    );
    this.setNight(true);
  }

  private updateImagery(x: number, y: number) {
    this.drive.imagery?.forEach(({ x: col, y: row, bounds, url: local }, i) => {
      const [west, south, east, north] = bounds;
      const dx = Math.max(west - x, 0, x - east);
      const dy = Math.max(south - y, 0, y - north);
      const visible = dx * dx + dy * dy <= LANDMARK_VIEW ** 2;
      const existing = this.imagery.get(i);
      if (existing) {
        existing.visible = visible && !!existing.material.map;
        return;
      }
      if (!visible) return;
      const material = new THREE.MeshStandardMaterial({ roughness: 1 });
      const tile = new THREE.Mesh(new THREE.PlaneGeometry(east - west, north - south), material);
      tile.position.set((east + west) / 2, (north + south) / 2, -0.035);
      tile.visible = false;
      this.imagery.set(i, tile);
      this.world.add(tile);
      this.snow.apply(material, "ground");
      const url = local ?? apiUrl(`/driving/drives/${encodeURIComponent(this.drive.id)}/imagery/${col}/${row}`);
      this.tileLoader.load(url, (map) => {
        if (this.disposed) return map.dispose();
        map.colorSpace = THREE.SRGBColorSpace;
        material.map = map;
        material.needsUpdate = true;
      }, undefined, () => console.warn("Satellite imagery unavailable", col, row));
    });
  }

  private bays(material: THREE.Material): THREE.InstancedMesh {
    const bays = parkingBays(this.drive);
    // Each bay is its two long sides; the neighbour draws the shared one again, unseen.
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, bays.length * 2);
    const at = new THREE.Object3D();
    bays.forEach(({ center, heading, length, width }, i) => {
      for (const side of [-1, 1]) {
        at.position.set(
          center[0] - (Math.sin(heading) * side * width) / 2,
          center[1] + (Math.cos(heading) * side * width) / 2,
          0.012,
        );
        at.rotation.z = heading;
        at.scale.set(length, 0.1, 1);
        at.updateMatrix();
        mesh.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), at.matrix);
      }
    });
    return mesh;
  }

  private buildLenses(): THREE.InstancedMesh {
    const signals = this.signals;
    const mesh = new THREE.InstancedMesh(
      new THREE.CircleGeometry(0.25, 24).rotateY(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      signals.length * LENSES.length,
    );
    mesh.frustumCulled = false;
    const at = new THREE.Object3D();
    signals.forEach((signal, i) => {
      const [c, s] = [Math.cos(signal.heading), Math.sin(signal.heading)];
      LENSES.forEach(({ y }, k) => {
        at.position.set(signal.x - 0.2 * c - y * s, signal.y - 0.2 * s + y * c, signal.z + 6);
        at.rotation.z = signal.heading;
        at.updateMatrix();
        mesh.setMatrixAt(i * LENSES.length + k, at.matrix);
      });
    });
    return mesh;
  }

  /** Centre lines of the lanes traffic wears into the snow: the ego's road, both ways. */
  private drivenLanes(): Pose2[][] {
    const lanes: Pose2[][] = [];
    for (let lane = 0; lane < this.drive.lanes; lane++) {
      lanes.push(this.offset(this.path, (lane - this.drive.lane_index) * this.drive.lane_width));
    }
    for (const line of this.drive.oncoming) lanes.push(this.offset(new Track(line), 0));
    return lanes;
  }

  private offset(track: Track, right: number): Pose2[] {
    const line: Pose2[] = [];
    for (let s = 0; s <= track.length; s += 4) {
      const { x, y } = track.at(s, right);
      line.push([x, y]);
    }
    return line;
  }

  setNight(night: boolean): void {
    this.night = night;
    const { materials, scene } = this;
    const sky = night ? "night" : "day";
    scene.background = materials.background[sky];
    scene.environment = materials.environment[sky];
    scene.environmentIntensity = scene.backgroundIntensity = materials.intensity[sky];
    materials.setNight(night);
    setLampStrength(night ? 1 : 0.25);
    this.sun.color.setHex(night ? 0x9db4ff : 0xfff1dc);
    this.sun.intensity = night ? 0.25 : 2.2;
    this.sun.position.set(-120, -160, 220);
    this.fill.intensity = night ? 0.25 : 0.5;
    this.fog.color.setHex(night ? 0x0d1119 : 0xc3ccd6);
    this.snowfall.light.setRGB(...((night ? [0.2, 0.22, 0.26] : [0.85, 0.88, 0.93]) as Triple));
  }

  setSlam(data: SlamMap): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(data.points, 3));
    const cloud = new THREE.Points(geometry, heightColored(0.35));
    cloud.frustumCulled = false;
    const trail = (poses: [number, number, number][], color: number) => {
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(
          poses.map(([x, y]) => new THREE.Vector3(x, y, 0.4)),
        ),
        new THREE.LineBasicMaterial({ color, toneMapped: false, fog: false }),
      );
      line.frustumCulled = false;
      return line;
    };
    const trails = [trail(data.estimate, COLORS.estimate), trail(data.odometry, COLORS.odometry)];
    const group = new THREE.Group().add(cloud, ...trails);
    setLayer(group, OVERLAY);
    this.scene.add(group);
    this.slam = { data, group, cloud, trails };
  }

  slamErrorAt(time: number): number | null {
    return this.slam ? this.slam.data.error_m[keyframeAt(this.slam.data, time)] : null;
  }

  /** After a jump in time: nothing seen before the jump explains what is seen after it. */
  cut(): void {
    this.tracks.reset();
    this.output.reset();
  }

  update(state: SceneState, camera: THREE.PerspectiveCamera): void {
    const { frame, show, conditions, dt } = state;
    this.ego.position.set(frame.ego.x, frame.ego.y, 0);
    this.ego.rotation.z = frame.ego.heading;
    this.ego.updateMatrixWorld();

    const mapping = state.mapping && this.slam !== null;
    this.world.visible = !mapping;
    this.beams.group.visible = !mapping && show.lights && this.night;
    this.scene.backgroundIntensity = mapping ? 0 : this.materials.intensity[this.night ? "night" : "day"];
    this.updateSlam(mapping, frame.time);

    this.paint.visible = show.lanes;
    this.city.visible = show.buildings;
    this.mappedBarriers.visible = show.street;
    if (show.street) this.mappedBarriers.cull(frame.ego.x, frame.ego.y, PROP_VIEW);
    this.updateImagery(frame.ego.x, frame.ego.y);
    if (show.buildings) this.city.cull(frame.ego.x, frame.ego.y, LANDMARK_VIEW, show.satellite);
    setCityClip(frame.ego.x, frame.ego.y, LANDMARK_VIEW);
    this.placeEverything(state, camera);
    if (show.signals) this.lightSignals(frame);
    this.lenses.visible = show.signals;

    this.overlays.update(state.overlay);
    this.cloud.visible = show.lidar && !mapping;
    if (this.cloud.visible) {
      this.cloud.geometry.setDrawRange(0, this.lidar.count);
      this.cloud.geometry.getAttribute("position").needsUpdate = true;
    }

    const { rain, snow, wind } = conditions;
    this.showOcclusion = show.occlusion;
    this.contact.mesh.visible = show.occlusion;
    this.blurred = show.motionBlur;
    this.mirrored = show.reflections;
    this.rain.setRain(rain);
    this.rain.setWind(...wind);
    this.rain.update(camera, frame.time, dt);
    this.snow.setAmount(snow);
    this.snowfall.setIntensity(snow);
    this.snowfall.wind.set(wind[0], wind[1], 0);
    this.snowfall.update(camera, dt);
    this.snowfall.setBeam(
      this.beamFrom.set(frame.ego.x, frame.ego.y, 0.7),
      this.beamAlong.set(Math.cos(frame.ego.heading), Math.sin(frame.ego.heading), 0),
      this.shade.setScalar(this.beams.group.visible ? 1.5 : 0),
    );
    if (snow > 0) this.tracks.update(frame.ego.x, frame.ego.y, dt, snow);

    // Dry asphalt at night still has a sheen; rain turns it into a mirror.
    const wetness = rain > 0 ? Math.min(0.7 + rain / 20, 1) : 0;
    this.materials.setWet(wetness);
    this.wet.setAmount(show.reflections && snow === 0 ? Math.max(wetness, this.night ? 0.3 : 0) : 0);
    this.wet.setRipples(frame.time, Math.min(rain / 5, 1));
    this.beams.setStrength(rain > 0 || snow > 0 ? 1.9 : 1);
    this.fog.density = (this.night ? 0.0016 : 0.0009) + Math.min(rain, 20) * 0.00012 + snow * 0.0035;
  }

  private placeEverything(state: SceneState, camera: THREE.Camera): void {
    const { instances, contact, beams, spray, tracks } = this;
    const { frame, show, conditions } = state;
    const { ego } = frame;
    const lit = beams.group.visible;
    const snowing = conditions.snow > 0;
    instances.begin(this.viewer.setFromMatrixPosition(camera.matrixWorld));
    contact.begin();
    beams.begin();
    spray.begin();

    const [length, width] = SIZES[EGO_MODEL];
    const braking = frame.braking;
    instances.add(EGO_MODEL, ego.x, ego.y, 0, ego.heading, EGO_COLOR, braking);
    contact.add(ego.x, ego.y, ego.heading, length * 0.94, width * 0.9, 0.5, 0.85);
    spray.vehicle(ego.x, ego.y, ego.heading, frame.speed, length, width, false);
    if (lit) beams.headlights(ego.x, ego.y, ego.heading, length, width);
    if (snowing) tracks.stamp(ego.x, ego.y, ego.heading, length, width);

    if (show.traffic) {
      for (const car of [...frame.actors, ...frame.oncoming]) {
        const { x, y, heading } = car.pose;
        const distance = Math.hypot(x - ego.x, y - ego.y);
        if (distance > PROP_VIEW) continue;
        instances.add(car.model, x, y, 0, heading, car.color, car.speed < 0.5 || car.braking);
        contact.add(x, y, heading, car.length * 0.94, car.width * 0.9, 0.5, 0.85);
        if (distance < 60) {
          const electric = /ioniq|ev6|ev9|tesla/.test(car.model);
          spray.vehicle(x, y, heading, car.speed, car.length, car.width, !electric);
        }
        if (lit && distance < 90) beams.headlights(x, y, heading, car.length, car.width);
        if (snowing && distance < 32) tracks.stamp(x, y, heading, car.length, car.width);
      }
      for (const car of this.parked) {
        const { x, y, heading } = car.pose;
        if (Math.hypot(x - ego.x, y - ego.y) > PROP_VIEW) continue;
        instances.add(car.model, x, y, 0, heading, car.color, false);
        contact.add(x, y, heading, car.length * 0.94, car.width * 0.9, 0.5, 0.85);
      }
    }
    if (show.people) {
      for (const { pose, stride } of frame.people) {
        if (Math.hypot(pose.x - ego.x, pose.y - ego.y) > PEOPLE_VIEW) continue;
        // Left foot, together, right foot, together.
        const step = [1, 0, 2, 0][Math.floor(stride * 4) % 4];
        instances.add(`pedestrian-${step}`, pose.x, pose.y, KERB * 0.5, pose.heading, null, false);
        contact.add(pose.x, pose.y, pose.heading, 0.5, 0.5, 0.25, 0.6, true);
      }
    }
    for (const prop of this.props) {
      const distance = Math.hypot(prop.x - ego.x, prop.y - ego.y);
      const landmark = prop.z === 0 && prop.model !== "traffic-cone" && prop.model !== "street-tree";
      if (landmark ? !show.buildings || distance > LANDMARK_VIEW : distance > PROP_VIEW) continue;
      if (!landmark && !(prop.model.includes("signal") ? show.signals : show.street)) continue;
      instances.add(prop.model, prop.x, prop.y, prop.z, prop.heading, null, false);
      if (landmark) continue;
      if (distance > 90) {
        // Too far for its contact shadow to show.
      } else if (prop.model === "street-tree") {
        contact.add(prop.x, prop.y, 0, 2.6, 2.6, 1.6, 0.55, true, prop.z);
        contact.add(prop.x, prop.y, 0, 0.48, 0.48, 0.24, 0.68, true, prop.z);
      } else if (prop.model === "bus-shelter" || prop.model === "subway-entrance") {
        contact.add(prop.x, prop.y, prop.heading, 4.4, 1.8, 0.7, 0.6, false, prop.z);
      } else {
        contact.add(prop.x, prop.y, 0, 0.5, 0.5, 0.35, 0.6, true, prop.z);
      }
      if (lit && prop.model === "street-lamp" && distance < LAMP_VIEW) {
        // The head hangs 1.8 m out from the pole, over the road.
        beams.lamp(
          prop.x - 1.8 * Math.sin(prop.heading),
          prop.y + 1.8 * Math.cos(prop.heading),
          prop.z + 9.4,
          9.4,
        );
      }
    }
    instances.end();
    contact.end();
    beams.end();
    spray.end(frame.time, Math.min(conditions.rain / 5, 1));
  }

  private lightSignals({ time, ego }: Frame): void {
    let count = 0;
    const stride = LENSES.length * 16;
    for (let i = 0; i < this.signals.length; i++) {
      const { x, y } = this.signals[i];
      if ((x - ego.x) ** 2 + (y - ego.y) ** 2 > PROP_VIEW ** 2) continue;
      this.lenses.instanceMatrix.array.set(
        this.lensMatrices.subarray(i * stride, (i + 1) * stride), count * 16,
      );
      // Two heads to a stop line, near and far side of the junction.
      const state = signalState(this.drive.route_signals[i >> 1], time);
      LENSES.forEach((lens, k) => {
        const on = lens.state === state;
        this.shade.setHex(on ? lens.color : LENS_OFF);
        if (on) this.shade.multiplyScalar(2.2); // past white, so that it blooms
        this.lenses.setColorAt(count + k, this.shade);
      });
      count += LENSES.length;
    }
    this.lenses.count = count;
    this.lenses.instanceMatrix.needsUpdate = true;
    if (this.lenses.instanceColor) this.lenses.instanceColor.needsUpdate = true;
  }

  private updateSlam(visible: boolean, time: number): void {
    if (!this.slam) return;
    const { data, group, cloud, trails } = this.slam;
    group.visible = visible;
    if (!visible) return;
    const keyframe = keyframeAt(data, time);
    cloud.geometry.setDrawRange(0, data.point_counts[keyframe]);
    for (const trail of trails) trail.geometry.setDrawRange(0, keyframe + 1);
  }

  setSize(): void {
    this.renderer.getDrawingBufferSize(this.size);
    this.output.setSize(this.size.x, this.size.y);
    this.wet.setSize(this.size.x, this.size.y);
  }

  /** The main picture, with everything. `dt` is the time since the last one. */
  render(camera: THREE.PerspectiveCamera, dt: number): void {
    camera.layers.enable(OVERLAY);
    camera.layers.enable(AIR);
    if (this.mirrored) this.wet.render(this.renderer, this.scene, camera);
    if (this.showOcclusion) {
      this.output.onSceneDrawn = () => {
        this.output.ao = this.occlusion.render(
          this.renderer, this.output.depthTexture, camera, this.size.x, this.size.y,
        );
      };
    } else {
      this.output.onSceneDrawn = null;
      this.output.ao = null;
    }
    this.output.render(this.renderer, this.scene, camera, this.blurred ? dt : 0);
  }

  /** A small extra view, straight to the canvas. Wet reflections belong to the main camera. */
  renderView(camera: THREE.PerspectiveCamera, overlays: boolean): void {
    if (overlays) camera.layers.enable(OVERLAY);
    // The SLAM view hides the world; the car's own cameras still see it.
    const mapping = !this.world.visible;
    const { backgroundIntensity } = this.scene;
    if (mapping) {
      this.world.visible = true;
      this.slam!.group.visible = false;
      this.scene.backgroundIntensity = this.materials.intensity[this.night ? "night" : "day"];
    }
    this.renderer.render(this.scene, camera);
    if (mapping) {
      this.world.visible = false;
      this.slam!.group.visible = true;
      this.scene.backgroundIntensity = backgroundIntensity;
    }
  }

  renderLidar(): void {
    const { background, fog } = this.scene;
    this.scene.background = null;
    this.scene.fog = null;
    this.renderer.render(this.scene, this.lidarCamera);
    this.scene.background = background;
    this.scene.fog = fog;
  }

  /** Models are shared between drives and stay loaded; everything else goes. */
  dispose(): void {
    this.disposed = true;
    for (const { material } of this.imagery.values()) {
      material.map?.dispose();
      material.dispose();
    }
    this.instances.dispose();
    this.vision.dispose();
    this.mappedBarriers.dispose();
    for (const part of [
      this.overlays, this.beams, this.spray, this.rain, this.snowfall, this.snow, this.tracks,
      this.wet, this.contact, this.occlusion, this.output, this.materials,
    ]) {
      part.dispose();
    }
    for (const group of [this.world, this.slam?.group]) {
      group?.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) object.geometry.dispose();
      });
    }
    for (const material of this.flat) material.dispose();
    this.cloud.geometry.dispose();
    (this.cloud.material as THREE.Material).dispose();
  }
}

type Pose2 = [number, number];
type Triple = [number, number, number];

function keyframeAt(data: SlamMap, time: number): number {
  let keyframe = 0;
  while (keyframe + 1 < data.times.length && data.times[keyframe + 1] <= time) keyframe++;
  return keyframe;
}

function setLayer(object: THREE.Object3D, layer: number): void {
  object.traverse((child) => child.layers.set(layer));
}

/** Points coloured by height: ground dim, walls blue, roofs pale. */
function heightColored(size: number): THREE.PointsMaterial {
  const material = new THREE.PointsMaterial({ size, toneMapped: false, fog: false });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vHeight;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHeight = position.z;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vHeight;")
      .replace(
        "#include <color_fragment>",
        `vec3 low = vec3(0.05, 0.16, 0.34), middle = vec3(0.1, 0.62, 0.95), high = vec3(0.98, 0.74, 0.32);
        diffuseColor.rgb = vHeight < 2.0
          ? mix(low, middle, smoothstep(0.02, 1.4, vHeight))
          : mix(middle, high, smoothstep(2.0, 16.0, vHeight));`,
      );
  };
  return material;
}
