/**
 * PBR materials, night-time window lights and sky lighting for the road scene.
 * The files come from scripts/build_textures.py. Every mesh needs UVs in metres.
 */
import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

const BASE = "/driving/textures/";

export interface SceneMaterials {
  road: THREE.MeshStandardMaterial;
  pavement: THREE.MeshStandardMaterial;
  ground: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  /** tower, office, shop and roof expect vertex colours (the city meshes). */
  tower: THREE.MeshStandardMaterial;
  office: THREE.MeshStandardMaterial;
  shop: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  /** Prefiltered sky light, for scene.environment. */
  environment: { night: THREE.Texture; day: THREE.Texture };
  /** The same skies as equirectangular pictures, for scene.background. */
  background: { night: THREE.Texture; day: THREE.Texture };
  /** Stands the y-up skies up in this z-up world: scene.environmentRotation and backgroundRotation. */
  rotation: THREE.Euler;
  /** Suggested scene.environmentIntensity and backgroundIntensity. */
  intensity: { night: number; day: number };
  /** Switches the window and shop lights; the caller picks the matching sky. */
  setNight(night: boolean): void;
  /** 0 is dry asphalt, 1 is soaked: darker and much smoother, with puddles. */
  setWet(amount: number): void;
  dispose(): void;
}

const cityClip = {
  center: { value: new THREE.Vector2() },
  radius: { value: 350 },
};

/** Keep the city GLB as shared meshes, but discard pixels outside the active drive window. */
function clipCity(material: THREE.MeshStandardMaterial): void {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    shader.uniforms.uCityCenter = cityClip.center;
    shader.uniforms.uCityRadius = cityClip.radius;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vCityPosition;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvCityPosition = (modelMatrix * vec4(transformed, 1.0)).xy;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec2 vCityPosition;\nuniform vec2 uCityCenter;\nuniform float uCityRadius;",
      )
      .replace(
        "#include <color_fragment>",
        "if (distance(vCityPosition, uCityCenter) > uCityRadius) discard;\n#include <color_fragment>",
      );
  };
  material.customProgramCacheKey = () => `city-clip-${material.uuid}`;
}

export function setCityClip(x: number, y: number, radius = 350): void {
  cityClip.center.value.set(x, y);
  cityClip.radius.value = radius;
}

const HASH = /* glsl */ `
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}`;

/** World-anchored blotches so that a few metres of asphalt or paving do not visibly repeat. */
function weathered(material: THREE.MeshStandardMaterial, wet: { value: number }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWet = wet;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGround;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xy;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec2 vGround;
uniform float uWet;${HASH}
float blotch(vec2 p) {
  vec2 i = floor(p), f = smoothstep(0.0, 1.0, fract(p));
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0)), f.x), f.y);
}`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
float wear = blotch(vGround / 6.0) * 0.6 + blotch(vGround / 23.0) * 0.4;
diffuseColor.rgb *= 0.78 + 0.44 * wear;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
roughnessFactor *= 1.0 - uWet * 0.75 * (1.0 - smoothstep(0.38, 0.55, wear));`,
      );
  };
}

/**
 * Breaks up the repeating window pattern: each floor of each wall slides the lit windows
 * along by whole bays, then every room draws its own brightness and warmth.
 */
function litWindows(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nflat varying float vWall;${HASH}`)
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
vec3 wallNormal = normalize(mat3(modelMatrix) * objectNormal);
vec2 wallAt = (modelMatrix * vec4(transformed, 1.0)).xy;
vWall = hash12(floor(vec2(dot(wallNormal.xy, wallAt), wallNormal.x * 8.0 + wallNormal.y * 29.0) + 0.5));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nflat varying float vWall;${HASH}`)
      .replace(
        "#include <emissivemap_fragment>",
        `float storey = floor(vEmissiveMapUv.y * FLOORS);
float slide = floor(hash12(vec2(storey, vWall * 97.0)) * BAYS) / BAYS;
float room = hash12(vec2(floor(vEmissiveMapUv.x * BAYS) + vWall * 311.0, storey));
// The shop tile repeats upwards on low buildings: fewer lights above the ground floor.
float share = FLOORS == 1.0 && storey < 0.0 ? 0.15 : LIT_SHARE;
vec3 glow = textureGrad(emissiveMap, vEmissiveMapUv + vec2(slide, 0.0),
                        dFdx(vEmissiveMapUv), dFdy(vEmissiveMapUv)).rgb;
vec3 warmth = mix(vec3(1.12, 0.96, 0.8), vec3(0.85, 0.96, 1.15), fract(room * 7.0));
totalEmissiveRadiance *= glow * warmth * step(room, share) * (0.5 + fract(room * 13.0));`,
      );
  };
}

export async function loadMaterials(renderer: THREE.WebGLRenderer): Promise<SceneMaterials> {
  const textures: THREE.Texture[] = [];
  const loader = new THREE.TextureLoader();
  const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  // flipY is off because glTF UVs run downwards; normalScale.y below makes up for it.
  async function texture(name: string, width: number, height: number, srgb = false) {
    const map = await loader.loadAsync(`${BASE}${name}.webp`);
    map.flipY = false;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = anisotropy;
    map.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    map.repeat.set(1 / width, 1 / height);
    textures.push(map);
    return map;
  }

  async function surface(name: string, width: number, height: number) {
    const [map, normalMap, orm] = await Promise.all([
      texture(`${name}_color`, width, height, true),
      texture(`${name}_normal`, width, height),
      texture(`${name}_orm`, width, height),
    ]);
    return {
      map,
      normalMap,
      normalScale: new THREE.Vector2(1, -1),
      aoMap: orm,
      roughnessMap: orm,
      metalnessMap: orm,
      roughness: 1,
      metalness: 1,
    };
  }

  /** `base` is a height in metres where a floor starts, so that windows line up with it. */
  async function facade(name: string, height: number, base: number, bays: number, floors: number) {
    const [maps, emissiveMap] = await Promise.all([
      surface(name, 12, height),
      texture(`${name}_emissive`, 12, height, true),
    ]);
    // City UVs are (metres along the wall, 1 - metres up).
    for (const map of [maps.map, maps.normalMap, maps.aoMap, emissiveMap]) {
      map.offset.y = (base - 1) / height;
    }
    const material = new THREE.MeshStandardMaterial({
      ...maps,
      emissiveMap,
      emissive: 0xffffff,
      vertexColors: true,
    });
    Object.assign(material.defines!, {
      BAYS: bays.toFixed(1),
      FLOORS: floors.toFixed(1),
      LIT_SHARE: floors === 1 ? "1.0" : "0.6",
    });
    litWindows(material);
    return material;
  }

  const hdr = new HDRLoader();
  async function sky(name: string) {
    const map = await hdr.loadAsync(`${BASE}${name}.hdr`);
    map.mapping = THREE.EquirectangularReflectionMapping;
    textures.push(map);
    return map;
  }

  const [asphalt, paving, soil, concreteMaps, tower, office, shop, night, day] = await Promise.all([
    surface("asphalt", 4, 4),
    surface("pavement", 1.9, 1.9),
    surface("ground", 2.5, 2.5),
    surface("concrete", 2.7, 2.7),
    facade("tower", 13.6, 5, 8, 4),
    facade("office", 13.6, 5, 4, 4),
    facade("shop", 5, 0, 4, 1),
    sky("night"),
    sky("day"),
  ]);

  const wet = { value: 0 };
  const road = new THREE.MeshStandardMaterial({ ...asphalt, color: 0x808080 });
  const pavement = new THREE.MeshStandardMaterial({ ...paving, color: 0xb8b4ae });
  const ground = new THREE.MeshStandardMaterial({ ...soil, color: 0x8c9482 });
  weathered(road, wet);
  weathered(pavement, { value: 0 });
  weathered(ground, { value: 0 });
  const concrete = new THREE.MeshStandardMaterial(concreteMaps);
  const roof = new THREE.MeshStandardMaterial({ ...concreteMaps, color: 0x8c8c8c, vertexColors: true });

  const pmrem = new THREE.PMREMGenerator(renderer);
  const filtered = { night: pmrem.fromEquirectangular(night), day: pmrem.fromEquirectangular(day) };
  pmrem.dispose();

  const materials = { road, pavement, ground, concrete, tower, office, shop, roof };
  for (const material of [tower, office, shop, roof]) clipCity(material);
  const setNight = (on: boolean) => {
    tower.emissiveIntensity = office.emissiveIntensity = on ? 1.1 : 0;
    shop.emissiveIntensity = on ? 1.3 : 0;
  };
  setNight(true);

  return {
    ...materials,
    environment: { night: filtered.night.texture, day: filtered.day.texture },
    background: { night, day },
    rotation: new THREE.Euler(Math.PI / 2, 0, 0),
    intensity: { night: 0.5, day: 1 },
    setNight,
    setWet(amount) {
      const t = THREE.MathUtils.clamp(amount, 0, 1);
      wet.value = t;
      road.color.setHex(0x808080).multiplyScalar(1 - 0.6 * t);
      road.roughness = 1 - 0.65 * t;
      road.normalScale.set(1 - 0.75 * t, -(1 - 0.75 * t));
    },
    dispose() {
      for (const map of textures) map.dispose();
      for (const material of Object.values(materials)) material.dispose();
      filtered.night.dispose();
      filtered.day.dispose();
    },
  };
}
