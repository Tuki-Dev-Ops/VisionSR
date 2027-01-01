/**
 * Winter: snow lying on existing materials, and snow falling.
 *
 * The cover is procedural. World-space noise shapes drifts and decides where snow holds, its
 * analytic derivatives bend the normal, and tyre tracks come in as a normal map from
 * `TyreTracks`. How much snow lies is a setting, not a measurement.
 */
import * as THREE from "three";
import { TRACK_TEXEL, type TyreTracks } from "./tracks.ts";

export type SnowKind = "ground" | "road" | "object";

const VERTEX_HEAD = /* glsl */ `
varying vec3 vSnowPosition;
`;

/** Ground is textured by world position. Objects carry their snow along, so they use their own. */
const VERTEX_BODY = /* glsl */ `
{
  mat4 snowMatrix = modelMatrix;
  #ifdef USE_BATCHING
    snowMatrix = snowMatrix * batchingMatrix;
  #endif
  #ifdef USE_INSTANCING
    snowMatrix = snowMatrix * instanceMatrix;
  #endif
  #ifdef SNOW_OBJECT
    vSnowPosition = transformed * vec3(length(snowMatrix[0].xyz), length(snowMatrix[1].xyz), length(snowMatrix[2].xyz));
  #else
    vSnowPosition = (snowMatrix * vec4(transformed, 1.0)).xyz;
  #endif
}
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vSnowPosition;
uniform float snowAmount;

// Integer hash: stays random kilometres from the origin, where sin() hashes band.
uint snowHash(uvec3 p) {
  p = p * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint h = p.x ^ p.y ^ p.z;
  h = (h ^ (h >> 15)) * 2246822519u;
  return h ^ (h >> 13);
}
float snowRandom(ivec3 p) {
  return float(snowHash(uvec3(p)) >> 8) / 16777215.0;
}

/** Value noise from 0 to 1 with its gradient: x value, yz derivatives. */
vec3 snowNoise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = p - cell;
  ivec3 i = ivec3(cell, 0);
  float a = snowRandom(i);
  float b = snowRandom(i + ivec3(1, 0, 0));
  float c = snowRandom(i + ivec3(0, 1, 0));
  float d = snowRandom(i + ivec3(1, 1, 0));
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y,
    du * (vec2(b - a, c - a) + k * u.yx));
}
`;

const OBJECT_HEAD = /* glsl */ `
float snowNoise3(vec3 p) {
  vec3 cell = floor(p);
  vec3 f = p - cell;
  f = f * f * (3.0 - 2.0 * f);
  ivec3 i = ivec3(cell);
  vec4 low = vec4(snowRandom(i), snowRandom(i + ivec3(1, 0, 0)),
    snowRandom(i + ivec3(0, 1, 0)), snowRandom(i + ivec3(1, 1, 0)));
  vec4 high = vec4(snowRandom(i + ivec3(0, 0, 1)), snowRandom(i + ivec3(1, 0, 1)),
    snowRandom(i + ivec3(0, 1, 1)), snowRandom(i + ivec3(1, 1, 1)));
  vec4 z = mix(low, high, f.z);
  vec2 y = mix(z.xy, z.zw, f.y);
  return mix(y.x, y.y, f.x);
}
`;

const OBJECT_BODY = /* glsl */ `
float snowCover = 0.0;
if (snowAmount > 0.0) {
  float snowUp = inverseTransformDirection(nonPerturbedNormal, viewMatrix).z;
  float grain = snowNoise3(vSnowPosition * 1.7) * 0.6 + snowNoise3(vSnowPosition * 6.1) * 0.4;
  float lie = snowUp + (grain - 0.5) * 0.45 - (1.0 - snowAmount) * 0.5;
  snowCover = smoothstep(0.46, 0.62, lie);
  // The layer has thickness: bend the normal down over its edge.
  float height = snowCover * 0.05 + grain * 0.03 * snowCover;
  vec3 px = dFdx(-vViewPosition);
  vec3 py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, normal);
  vec3 r2 = cross(normal, px);
  float det = dot(px, r1);
  vec3 bend = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
  vec3 bent = abs(det) * normal - bend;
  if (snowCover > 0.0 && dot(bent, bent) > 0.0) normal = normalize(mix(normal, normalize(bent), 0.7));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.79, 0.84) * (0.9 + 0.15 * grain), snowCover);
  roughnessFactor = mix(roughnessFactor, 0.88, snowCover);
  metalnessFactor *= 1.0 - snowCover;
  totalEmissiveRadiance *= 1.0 - snowCover;
}
`;

const GROUND_HEAD = /* glsl */ `
uniform sampler2D snowTracks;
uniform vec3 snowTracksView;
uniform sampler2D snowRuts;
uniform vec3 snowRutsView;
`;

const GROUND_BODY = /* glsl */ `
float snowCover = 0.0;
float snowSparkle = 0.0;
{
  vec2 at = vSnowPosition.xy;
  float pixel = max(length(dFdx(at)), length(dFdy(at)));
  // Both maps wrap, so their coordinates are continuous and mip selection is safe.
  vec4 print = texture2D(snowTracks, at * snowTracksView.z);
  vec4 ruts = texture2D(snowRuts, at * snowRutsView.z);
  if (snowAmount > 0.0) {
    vec2 fromNear = abs(at - snowTracksView.xy) * snowTracksView.z;
    vec2 fromFar = abs(at - snowRutsView.xy) * snowRutsView.z;
    float near = 1.0 - smoothstep(0.42, 0.49, max(fromNear.x, fromNear.y));
    float far = 1.0 - smoothstep(0.4, 0.49, max(fromFar.x, fromFar.y));
    float pressed = mix(ruts.r * far, print.b, near);
    float wear = mix(ruts.b * far, print.a, near);

    // Drifts lie across the wind, each octave turned so the lattice does not show.
    const mat2 WIND = mat2(0.8, 0.6, -0.6, 0.8);
    const mat2 STRETCH = mat2(0.55, 0.0, 0.0, 1.5);
    mat2 m1 = STRETCH * WIND * 0.16;
    mat2 m2 = WIND * WIND * 0.6;
    mat2 m3 = WIND * 2.3;
    vec3 n1 = snowNoise(m1 * at);
    vec3 n2 = snowNoise(m2 * at);
    vec3 n3 = snowNoise(m3 * at);
    float fineFade = 1.0 - smoothstep(0.03, 0.12, pixel);
    mat2 m4 = WIND * WIND * WIND * 9.0;
    vec3 n4 = fineFade > 0.0 ? mix(vec3(0.5, 0.0, 0.0), snowNoise(m4 * at), fineFade) : vec3(0.5, 0.0, 0.0);
    float shape = n1.x * 0.5 + n2.x * 0.3 + n3.x * 0.2;

    float depth = snowAmount * SNOW_DEPTH;
    vec2 slope = (n1.yz * m1 * 0.5 + n2.yz * m2 * 0.17 + n3.yz * m3 * 0.045) * depth * 5.0
      + n4.yz * m4 * 0.0028;

    // Traffic keeps lanes thin; a fresh print stays white, a worn rut goes to slush.
    float dirt = clamp(wear * (0.6 + 0.8 * n2.x + 0.5 * (n3.x - 0.5)), 0.0, 1.0);
    float level = snowAmount * 1.7 - (1.0 - shape) * 0.75 
      - wear * SNOW_THIN * (0.55 + 0.5 * n2.x + 0.4 * n3.x) - (n4.x - 0.5) * (0.12 + 0.16 * wear)
      - max(pressed - 0.6, 0.0) * wear * 1.4;
    snowCover = smoothstep(0.0, 0.3 + 0.5 * wear, level);

    // Tracks: the normal map holds height differences over two texels of a unit-deep print.
    vec2 rut = (print.rg * 255.0 - 128.0) / 127.0;
    slope += rut * near * (SNOW_PRINT / (2.0 * ${TRACK_TEXEL})) * snowAmount;

    vec3 white = vec3(0.76, 0.79, 0.84) * (0.88 + 0.2 * shape);
    vec3 slush = vec3(0.27, 0.27, 0.28) * (0.65 + 0.4 * n3.x + 0.4 * n4.x);
    vec3 colour = mix(white, slush, dirt * 0.9) * (1.0 - 0.5 * pressed * (1.0 - 0.6 * wear));
    float rough = mix(0.9, 0.42, dirt);

    // Sparkle: a few crystals catch the light, each from its own direction, so they twinkle
    // as the camera moves. Lit further down by whatever lights the snow.
    float size = 0.01 * exp2(ceil(log2(max(pixel * 1.3 / 0.01, 1.0))));
    ivec3 crystal = ivec3(floor(at / size), 7);
    if (size < 0.1 && snowRandom(crystal) > 0.99) {
      vec3 facing = vec3(snowRandom(crystal + ivec3(0, 0, 1)), snowRandom(crystal + ivec3(0, 0, 2)), 0.5) - 0.5;
      float turn = dot(facing, normalize(vViewPosition)) * 60.0 + facing.x * 40.0;
      snowSparkle = smoothstep(0.8, 1.0, sin(turn)) * snowCover * (1.0 - dirt) * 4.0;
    }

    vec3 up = inverseTransformDirection(normal, viewMatrix);
    vec3 snowNormal = normalize(vec3(up.xy - slope * up.z, up.z));
    normal = normalize(mix(normal, normalize((viewMatrix * vec4(snowNormal, 0.0)).xyz), snowCover));
    diffuseColor.rgb = mix(diffuseColor.rgb, colour, snowCover);
    roughnessFactor = mix(roughnessFactor, rough, snowCover);
    metalnessFactor *= 1.0 - snowCover;
    totalEmissiveRadiance *= 1.0 - snowCover;
  }
}
`;

const AFTER_LIGHT_SETUP = /* glsl */ `
#ifdef USE_CLEARCOAT
  material.clearcoat *= 1.0 - snowCover;
#endif
`;

const SPARKLE = /* glsl */ `
reflectedLight.directSpecular += reflectedLight.directDiffuse * snowSparkle;
`;

const LIGHTS_END = "#include <lights_fragment_end>";
const LIGHT_SETUP = "#include <lights_physical_fragment>";

/** Metres of snow, thinning by traffic, and depth of a tyre print, per kind of ground. */
const GROUND_DEFINES = {
  ground: "#define SNOW_DEPTH 0.3\n#define SNOW_THIN 0.3\n#define SNOW_PRINT 0.08\n",
  road: "#define SNOW_DEPTH 0.07\n#define SNOW_THIN 0.9\n#define SNOW_PRINT 0.09\n",
};

interface Covered {
  material: THREE.MeshStandardMaterial;
  hook: THREE.Material["onBeforeCompile"];
  key: THREE.Material["customProgramCacheKey"];
}

// During a route change two scenes may temporarily share the vehicle library.
const owners = new WeakMap<THREE.MeshStandardMaterial, SnowCover>();

/** Puts snow on materials that already exist. One instance serves the whole scene. */
export class SnowCover {
  private readonly blank = new THREE.DataTexture(new Uint8Array([128, 128, 0, 0]), 1, 1);
  private readonly amount = { value: 0 };
  private readonly tracks = {
    snowTracks: { value: this.blank as THREE.Texture },
    snowTracksView: { value: new THREE.Vector3() },
    snowRuts: { value: this.blank as THREE.Texture },
    snowRutsView: { value: new THREE.Vector3() },
  };
  private readonly covered = new Map<THREE.MeshStandardMaterial, Covered>();

  constructor() {
    this.blank.needsUpdate = true;
  }

  /**
   * Call once per material, after any other hook is set: an existing `onBeforeCompile` runs
   * first and snow is laid over its result. Keep glass out: windscreens would turn white.
   */
  apply(material: THREE.MeshStandardMaterial, kind: SnowKind): void {
    if (this.covered.has(material)) return;
    owners.get(material)?.release(material);
    owners.set(material, this);
    const hook = material.onBeforeCompile;
    const key = material.customProgramCacheKey;
    // The default key is the hook's source, so read it while the old hook is still in place.
    const before = key.call(material);
    this.covered.set(material, { material, hook, key });

    const isObject = kind === "object";
    const define = isObject ? "#define SNOW_OBJECT\n" : GROUND_DEFINES[kind];
    material.onBeforeCompile = (shader, renderer) => {
      hook.call(material, shader, renderer);
      if (!shader.fragmentShader.includes(LIGHT_SETUP)) {
        console.warn(`SnowCover: "${material.name}" has no ${LIGHT_SETUP}, left bare`);
        return;
      }
      shader.uniforms.snowAmount = this.amount;
      if (!isObject) Object.assign(shader.uniforms, this.tracks);
      shader.vertexShader = (define + VERTEX_HEAD + shader.vertexShader).replace(
        "#include <project_vertex>",
        `#include <project_vertex>\n${VERTEX_BODY}`,
      );
      shader.fragmentShader = (define + shader.fragmentShader)
        .replace("void main() {", `${FRAGMENT_HEAD}${isObject ? OBJECT_HEAD : GROUND_HEAD}\nvoid main() {`)
        .replace(
          LIGHT_SETUP,
          `${isObject ? OBJECT_BODY : GROUND_BODY}\n${LIGHT_SETUP}\n${AFTER_LIGHT_SETUP}`,
        )
        .replace(LIGHTS_END, isObject ? LIGHTS_END : `${LIGHTS_END}\n${SPARKLE}`);
    };
    material.customProgramCacheKey = () => `${before}|snow:${kind}`;
    material.needsUpdate = true;
  }

  /** 0 bare, 0.3 a dusting, 1 deep winter. At 0 the shader skips all of it. */
  setAmount(v: number): void {
    this.amount.value = THREE.MathUtils.clamp(v, 0, 1);
  }

  /** Read tyre prints and lane ruts from here on. The uniforms are shared, so once is enough. */
  setTracks(tracks: TyreTracks): void {
    this.tracks.snowTracks.value = tracks.uniforms.snowTracks.value;
    this.tracks.snowRuts.value = tracks.uniforms.snowRuts.value;
    this.tracks.snowTracksView.value = tracks.uniforms.snowTracksView.value;
    this.tracks.snowRutsView.value = tracks.uniforms.snowRutsView.value;
  }

  private release(material: THREE.MeshStandardMaterial): void {
    const { hook, key } = this.covered.get(material)!;
    material.onBeforeCompile = hook;
    material.customProgramCacheKey = key;
    material.needsUpdate = true;
    owners.delete(material);
    this.covered.delete(material);
  }

  dispose(): void {
    for (const material of this.covered.keys()) this.release(material);
    this.blank.dispose();
  }
}

/* ---------------------------------------------------------------- falling snow */

const FLAKES = 9000;
/** Side of the box of flakes that wraps around the camera, in metres. */
const BOX = 36;

const FLAKE_VERTEX = /* glsl */ `
attribute vec4 seed;
uniform vec3 drift;
uniform vec3 motion;
uniform float time;
uniform vec3 light;
uniform vec3 beamFrom;
uniform vec3 beamAlong;
uniform vec3 beamLight;
varying vec2 vCorner;
varying vec4 vLight;

void main() {
  vec3 turbulence = vec3(
    sin(time * 0.9 + seed.x * 40.0 + seed.z * 9.0),
    sin(time * 0.7 + seed.y * 40.0 + seed.x * 9.0),
    sin(time * 1.3 + seed.w * 40.0) * 0.4
  ) * (0.15 + 0.35 * seed.w);
  vec3 speed = vec3(1.0, 1.0, 0.75 + 0.5 * seed.w);
  // The box wraps in world space, so flakes stay put while the camera moves through them.
  vec3 relative = mod(seed.xyz * ${BOX}.0 + drift * speed + turbulence - cameraPosition, ${BOX}.0) - ${BOX / 2}.0;
  vec3 world = cameraPosition + relative;
  vec4 view = viewMatrix * vec4(world, 1.0);
  float away = length(relative);

  // A quad along the flake's path during one exposure, never thinner than about a pixel.
  float size = max(0.009 + 0.016 * seed.w * seed.w, away * 0.0017);
  vec2 streak = (viewMatrix * vec4(motion, 0.0)).xy;
  float run = length(streak);
  vec2 along = run > 0.0001 ? streak / run : vec2(1.0, 0.0);
  view.xy += along * position.x * (size + run * 0.5) + vec2(-along.y, along.x) * position.y * size;
  gl_Position = projectionMatrix * view;
  vCorner = position.xy;

  vec3 fromBeam = world - beamFrom;
  float ahead = dot(fromBeam, beamAlong);
  float off = length(fromBeam - beamAlong * ahead) / max(ahead * 0.32 + 0.4, 0.01);
  float lit = step(0.0, ahead) * (1.0 - smoothstep(0.4, 1.0, off)) / (1.0 + ahead * ahead * 0.012);
  float fade = smoothstep(0.5, 1.6, away) * (1.0 - smoothstep(${BOX * 0.32}, ${(BOX * 0.5).toFixed(2)}, away));
  // A streak spreads the same light over more of the picture.
  vLight = vec4(light + beamLight * lit, fade * sqrt(size / (size + run * 0.5)));
}`;

const FLAKE_FRAGMENT = /* glsl */ `
varying vec2 vCorner;
varying vec4 vLight;
void main() {
  float r = dot(vCorner, vCorner);
  float alpha = (1.0 - smoothstep(0.15, 1.0, r)) * vLight.a * 0.9;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vLight.rgb, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Flakes around the camera, moved entirely on the GPU. Not drawn at intensity 0. */
export class Snowfall {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** Wind in m/s, world frame. */
  readonly wind = new THREE.Vector3(1.6, 0.7, 0);
  /** Linear colour of a flake under the ambient light: bright by day, dim by night. */
  readonly light = new THREE.Color(0.85, 0.88, 0.93);
  private readonly last = new THREE.Vector3();
  private readonly position = new THREE.Vector3();
  private seen = false;

  constructor() {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(FLAKES * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geometry.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4));
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        vertexShader: FLAKE_VERTEX,
        fragmentShader: FLAKE_FRAGMENT,
        uniforms: {
          drift: { value: new THREE.Vector3() },
          motion: { value: new THREE.Vector3() },
          time: { value: 0 },
          light: { value: this.light },
          beamFrom: { value: new THREE.Vector3() },
          beamAlong: { value: new THREE.Vector3(1, 0, 0) },
          beamLight: { value: new THREE.Color(0, 0, 0) },
        },
        transparent: true,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }

  /** 0 off, 1 heavy. */
  setIntensity(v: number): void {
    this.mesh.visible = v > 0;
    this.mesh.geometry.instanceCount = Math.round(FLAKES * Math.min(v, 1));
  }

  /** Headlamps that light up flakes: lamp position, unit direction, linear colour (black is off). */
  setBeam(from: THREE.Vector3, along: THREE.Vector3, colour: THREE.Color): void {
    const { uniforms } = this.mesh.material;
    uniforms.beamFrom.value.copy(from);
    uniforms.beamAlong.value.copy(along);
    uniforms.beamLight.value.copy(colour);
  }

  /** Once a frame with the camera that will draw it. `dt` of 0 freezes the flakes. */
  update(camera: THREE.Camera, dt: number): void {
    if (!this.mesh.visible) {
      this.seen = false;
      return;
    }
    const { uniforms } = this.mesh.material;
    const drift = uniforms.drift.value as THREE.Vector3;
    const motion = uniforms.motion.value as THREE.Vector3;
    const position = this.position.setFromMatrixPosition(camera.matrixWorld);
    uniforms.time.value += dt;
    drift.addScaledVector(this.wind, dt);
    drift.z -= 1.3 * dt;
    motion.set(0, 0, 0);
    if (this.seen && dt > 0) {
      // Path of a flake across the picture in a 1/120 s exposure, camera motion included.
      motion.subVectors(this.last, position).divideScalar(dt);
      if (motion.length() > 60) motion.set(0, 0, 0);
      motion.add(this.wind).multiplyScalar(1 / 120);
      motion.z -= 1.3 / 120;
    }
    this.last.copy(position);
    this.seen = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
