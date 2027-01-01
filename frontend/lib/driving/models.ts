/**
 * The finished 3D models (`scripts/build_models.py`): loading them, their materials, and
 * drawing many copies. Metres, z up, vehicles face +x, origin on the ground.
 *
 * Vertex colours hold colour times baked ambient occlusion; their alpha holds the surface:
 * roughness / 2, plus 0.5 where it is metal.
 */
import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import type { BuildingVolume } from "./city.ts";

export type ModelPart = "paint" | "glass" | "tail" | "head" | "detail";
export type CityPart = "tower" | "office" | "shop" | "roof";

type Placement = [
  id: string, x: number, y: number, z: number, turn: number,
  sx: number, sy: number, sz: number,
];

export interface ModelMeta {
  id: string;
  folder: "vehicles" | "props" | "parts";
  parts?: Placement[];
  /** Length (x), width (y, without mirrors) and height (z). */
  size: [number, number, number];
  brand?: string;
  name?: string;
  kind?: string;
  /** Colours the vehicle is usually seen in. */
  paints?: number[];
}

type Parts = Map<ModelPart, THREE.BufferGeometry>;

export interface LoadedModel {
  meta: ModelMeta;
  near: Parts;
  far: Parts;
}

export type ModelLibrary = Map<string, LoadedModel>;

/** Within this many metres of the viewer (plus half the model) the detailed level is drawn. */
const NEAR_M = 28;
/** Anything longer than this is a building: its glass is a facade, not a pane. */
const LANDMARK_M = 30;

/** Use the vertex colour without its alpha, which is not opacity here. */
function tintByVertex(material: THREE.MeshStandardMaterial, surface: boolean): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      "diffuseColor.rgb *= vColor.rgb;",
    );
    if (!surface) return;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <roughnessmap_fragment>",
        `float isMetal = step( 0.5, vColor.a );
        float roughnessFactor = 2.0 * vColor.a - isMetal;`,
      )
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = isMetal;");
  };
  material.customProgramCacheKey = () => (surface ? "model-surface" : "model-color");
}

const paint = new THREE.MeshPhysicalMaterial({
  vertexColors: true,
  roughness: 0.42,
  metalness: 0.15,
  clearcoat: 1,
  clearcoatRoughness: 0.05,
});
const paintFar = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 });
const glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06 });
const pane = new THREE.MeshStandardMaterial({
  color: 0x9fb6c4,
  roughness: 0.05,
  transparent: true,
  opacity: 0.28,
  depthWrite: false,
  side: THREE.DoubleSide,
});
const detail = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
const head = new THREE.MeshStandardMaterial({
  color: 0xdde4ee,
  roughness: 0.15,
  emissive: 0xf2f6ff,
});
const tail = new THREE.MeshStandardMaterial({
  color: 0xc4121a,
  roughness: 0.2,
  emissive: 0xff1a1f,
});
// Sheet panels are single-sided surfaces that can be seen from behind.
for (const material of [paint, paintFar, glass]) material.side = THREE.DoubleSide;
for (const material of [paint, paintFar, glass]) tintByVertex(material, false);
tintByVertex(detail, true);
// The instance colour of a tail lamp is how brightly it burns.
tail.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <color_fragment>", "")
    .replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;",
    );
};
tail.customProgramCacheKey = () => "model-tail";

/** Shared by every copy. The scene sets `envMapIntensity` and `emissiveIntensity` on them. */
export const modelMaterials = { paint, paintFar, glass, pane, detail, head, tail };

/** Brightness of the lamps: about 0.4 by day, 2 or more at night (with bloom). */
export function setLampStrength(strength: number): void {
  head.emissiveIntensity = strength;
  tail.emissiveIntensity = strength;
}

/** Every mesh of a packed GLB by its node name, with the node's transform applied. */
async function loadMeshes(url: string): Promise<Map<string, THREE.BufferGeometry>> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.loadAsync(url);
  scene.updateMatrixWorld(true);
  const identity = new THREE.Matrix4();
  const meshes = new Map<string, THREE.BufferGeometry>();
  scene.traverse((item) => {
    if (!(item instanceof THREE.Mesh)) return;
    // The packer hangs the mesh under the named node; three drops dots from `name`.
    let node: THREE.Object3D | null = item;
    while (node && !node.userData.name) node = node.parent;
    const geometry = item.geometry as THREE.BufferGeometry;
    if (!item.matrixWorld.equals(identity)) geometry.applyMatrix4(item.matrixWorld);
    meshes.set(String(node?.userData.name), geometry);
  });
  return meshes;
}

let library: Promise<ModelLibrary> | null = null;

/** All models. Loaded once; a failed load can be tried again. */
export function loadModels(): Promise<ModelLibrary> {
  library ??= fetchModels().catch((error: unknown) => {
    library = null;
    throw error;
  });
  return library;
}

async function fetchModels(): Promise<ModelLibrary> {
  const [meshes, response] = await Promise.all([
    loadMeshes("/driving/models.glb"),
    fetch("/driving/models.json"),
  ]);
  if (!response.ok) throw new Error(`models.json: HTTP ${response.status}`);
  const models: ModelLibrary = new Map();
  for (const meta of (await response.json()) as ModelMeta[]) {
    models.set(meta.id, { meta, near: new Map(), far: new Map() });
  }
  for (const [name, geometry] of meshes) {
    const [id, ...rest] = name.split(".");
    const level = rest.length > 1 ? "far" : "near";
    models.get(id)?.[level].set(rest[rest.length - 1] as ModelPart, geometry);
  }
  return models;
}

/** Static export ships copies of ai/configs/driving/city/*.json.gz. */
export async function loadCity(driveId: string, survey?: import("./world.ts").Drive["survey"]) {
  const city = await baseCity(driveId);
  if (!survey) return city;
  const remove = new Set(survey.remove);
  return city.filter((_, i) => !remove.has(i)).concat(survey.buildings);
}

async function baseCity(driveId: string): Promise<BuildingVolume[]> {
  const response = await fetch(`/driving/city/${encodeURIComponent(driveId)}.json.gz`);
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`City ${driveId}: HTTP ${response.status}`);
  // Some static servers already apply Content-Encoding: gzip.
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(bytes));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}

/** Copies of one model at one level of detail; its parts share the placement buffer. */
class Batch {
  readonly meshes: THREE.InstancedMesh[] = [];
  count = 0;
  private capacity = 8;
  private places = new Float32Array(this.capacity * 16);
  private paints = new Float32Array(this.capacity * 3);
  private lamps = new Float32Array(this.capacity * 3);
  private readonly parts: ModelPart[];

  constructor(parts: Parts, near: boolean, landmark: boolean, prop: boolean) {
    this.parts = [...parts.keys()];
    for (const [part, geometry] of parts) {
      let material: THREE.Material = modelMaterials[part];
      if (part === "paint" && !near) material = paintFar;
      if (part === "glass" && prop && !landmark) material = pane;
      const mesh = new THREE.InstancedMesh(geometry, material, 0);
      mesh.frustumCulled = false;
      mesh.castShadow = material !== pane;
      mesh.receiveShadow = true;
      this.meshes.push(mesh);
    }
    this.bind();
  }

  add(
    x: number,
    y: number,
    z: number,
    heading: number,
    color: THREE.Color,
    lamp: number,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void {
    if (this.count === this.capacity) this.grow();
    const at = this.count * 16;
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    const m = this.places;
    // Column-major local scale followed by rotation about z and translation.
    m[at] = c * sx;
    m[at + 1] = s * sx;
    m[at + 4] = -s * sy;
    m[at + 5] = c * sy;
    m[at + 10] = sz;
    m[at + 12] = x;
    m[at + 13] = y;
    m[at + 14] = z;
    color.toArray(this.paints, this.count * 3);
    this.lamps.fill(lamp, this.count * 3, this.count * 3 + 3);
    this.count++;
  }

  flush(): void {
    for (const mesh of this.meshes) {
      mesh.count = this.count;
      mesh.visible = this.count > 0;
      if (this.count === 0) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private grow(): void {
    this.capacity *= 2;
    const enlarge = (from: Float32Array, size: number) => {
      const to = new Float32Array(this.capacity * size);
      to.set(from);
      return to;
    };
    this.places = enlarge(this.places, 16);
    this.paints = enlarge(this.paints, 3);
    this.lamps = enlarge(this.lamps, 3);
    this.bind();
  }

  private bind(): void {
    for (let i = this.count; i < this.capacity; i++) {
      this.places[i * 16 + 15] = 1;
    }
    const buffer = (values: Float32Array, size: number) => {
      const attribute = new THREE.InstancedBufferAttribute(values, size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      return attribute;
    };
    const places = buffer(this.places, 16);
    this.meshes.forEach((mesh, i) => {
      mesh.dispose(); // frees the buffers it had on the GPU
      mesh.instanceMatrix = places;
      if (this.parts[i] === "paint") mesh.instanceColor = buffer(this.paints, 3);
      if (this.parts[i] === "tail") mesh.instanceColor = buffer(this.lamps, 3);
    });
  }
}

const RUNNING_LAMP = 0.3;
const BRAKE_LAMP = 1.6;
const UNPAINTED = new THREE.Color(0x5b6675);

/**
 * Draws any number of copies of the models. Every frame: `begin`, `add` each one, `end`.
 * Buffers only grow; nothing is allocated once the busiest frame has been seen.
 */
export class Instances {
  readonly group = new THREE.Group();
  private readonly batches = new Map<
    string,
    { near: Batch; far: Batch; reach: number; color: THREE.Color; parts?: Placement[] }
  >();
  private readonly colors = new Map<string, THREE.Color>();
  private readonly viewer = new THREE.Vector3();
  private readonly models: ModelLibrary;

  constructor(models: ModelLibrary) {
    this.models = models;
  }

  begin(viewer: THREE.Vector3): void {
    this.viewer.copy(viewer);
    for (const { near, far } of this.batches.values()) near.count = far.count = 0;
  }

  /** `color` is a CSS colour, or null for the model's usual one. Unknown ids throw. */
  add(
    modelId: string,
    x: number,
    y: number,
    z: number,
    heading: number,
    color: string | null,
    braking: boolean,
  ): void {
    const batch = this.batches.get(modelId) ?? this.open(modelId);
    let tint = batch.color;
    if (color !== null) {
      let known = this.colors.get(color);
      if (!known) this.colors.set(color, (known = new THREE.Color(color)));
      tint = known;
    }
    const { viewer } = this;
    const away = Math.hypot(x - viewer.x, y - viewer.y, z - viewer.z);
    const level = away < batch.reach ? "near" : "far";
    const lamp = braking ? BRAKE_LAMP : RUNNING_LAMP;
    batch[level].add(x, y, z, heading, tint, lamp);
    if (!batch.parts) return;
    // Keep attachments at their parent's LOD, batching across all vehicle types and poses.
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    for (const [id, dx, dy, dz, turn, sx, sy, sz] of batch.parts) {
      const part = this.batches.get(id) ?? this.open(id);
      part[level].add(
        x + c * dx - s * dy, y + s * dx + c * dy, z + dz,
        heading + turn, tint, lamp, sx, sy, sz,
      );
    }
  }

  end(): void {
    for (const { near, far } of this.batches.values()) {
      near.flush();
      far.flush();
    }
  }

  /** Frees the placement buffers. Geometries and materials belong to the library. */
  dispose(): void {
    for (const { near, far } of this.batches.values()) {
      for (const mesh of [...near.meshes, ...far.meshes]) mesh.dispose();
    }
    this.batches.clear();
    this.group.clear();
  }

  private open(modelId: string) {
    const model = this.models.get(modelId);
    if (!model) throw new Error(`no such model: ${modelId}`);
    const { size, folder, paints } = model.meta;
    const longest = Math.max(...size);
    const landmark = longest > LANDMARK_M;
    const prop = folder === "props";
    const batch = {
      parts: model.meta.parts,
      near: new Batch(model.near, true, landmark, prop),
      far: new Batch(model.far, false, landmark, prop),
      reach: NEAR_M + longest / 2,
      color: paints?.length ? new THREE.Color(paints[0]) : UNPAINTED,
    };
    this.batches.set(modelId, batch);
    this.group.add(...batch.near.meshes, ...batch.far.meshes);
    return batch;
  }
}
