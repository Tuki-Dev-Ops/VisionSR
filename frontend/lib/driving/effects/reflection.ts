/**
 * The wet road: the scene mirrored in the plane z = 0, blended into the road's own material.
 *
 * The mirrored picture is small and has mipmaps. Film and puddles read it at different
 * blur levels, stretched towards the viewer as a rough wet surface does.
 */
import * as THREE from "three";

/** The mirror image is this fraction of the main view's size. */
const SCALE = 0.5;
/** Geometry lower than this is cut from the mirror image: road, paint and ground overlays. */
const CLIP_HEIGHT = 0.04;

const MIRROR_Z = new THREE.Matrix4().makeScale(1, 1, -1);
const MIRROR_X = new THREE.Matrix4().makeScale(-1, 1, 1);

const PARS = /* glsl */ `
uniform sampler2D wetMirror;
uniform float wetAmount;
uniform vec2 wetRain; // time, ripple strength
varying vec4 vWetClip;
varying vec2 vWetGround;

vec3 wetHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}

float wetNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wetHash(i).x, wetHash(i + vec2(1.0, 0.0)).x, f.x),
    mix(wetHash(i + vec2(0.0, 1.0)).x, wetHash(i + 1.0).x, f.x), f.y);
}

/** Slope of the ring of one drop per cell, each cell on its own clock. */
vec2 wetRing(vec2 ground, float size) {
  vec2 cell = floor(ground / size);
  vec3 random = wetHash(cell);
  float clock = wetRain.x * 1.6 + random.z;
  float age = fract(clock);
  vec2 centre = 0.3 + 0.4 * wetHash(cell + floor(clock) * 7.0).xy;
  vec2 away = fract(ground / size) - centre;
  float far = length(away);
  float wave = (far - age * 0.3) * 26.0;
  return away / max(far, 1e-3) * sin(wave) * exp(-wave * wave * 0.12) * (1.0 - age);
}
`;

const BLEND = /* glsl */ `
if (wetAmount > 0.0) {
  float wetDistance = length(vViewPosition);
  vec3 wetUp = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  float wetFacing = clamp(dot(wetUp, vViewPosition / wetDistance), 0.0, 1.0);
  float puddle = smoothstep(0.5, 0.72, wetNoise(vWetGround * 0.35) * 0.7 + wetNoise(vWetGround * 1.7) * 0.3) * wetAmount;

  vec2 slope = (vec2(wetNoise(vWetGround * 9.0), wetNoise(vWetGround * 9.0 + 40.0)) - 0.5) * (1.0 - puddle) * 0.5;
  float ripples = wetRain.y * smoothstep(28.0, 6.0, wetDistance);
  if (ripples > 0.0) {
    slope += (wetRing(vWetGround, 0.42) + wetRing(vWetGround + 3.7, 0.29)) * ripples * (0.4 + 0.6 * puddle);
  }

  // A slope moves the image more up and down than sideways, and less with distance.
  vec2 wetUv = vWetClip.xy / vWetClip.w * 0.5 + 0.5;
  wetUv.x = 1.0 - wetUv.x;
  wetUv += slope * vec2(0.02, 0.05) * min(1.0, 8.0 / wetDistance);
  float lod = mix(3.2, 0.6, puddle);
  float reach = mix(0.05, 0.006, puddle);
  vec3 mirrored = textureLod(wetMirror, wetUv, lod).rgb * 0.4;
  mirrored += textureLod(wetMirror, wetUv + vec2(0.0, reach), lod).rgb * 0.25;
  mirrored += textureLod(wetMirror, wetUv - vec2(0.0, reach), lod).rgb * 0.25;
  mirrored += textureLod(wetMirror, wetUv + vec2(0.0, reach * 2.2), lod + 0.7).rgb * 0.1;

  float fresnel = 0.03 + 0.97 * pow(1.0 - wetFacing, 5.0);
  // Water fills the pores of the asphalt, which darkens it.
  outgoingLight *= mix(1.0, 0.55, wetAmount);
  outgoingLight = mix(outgoingLight, mirrored, fresnel * wetAmount * mix(0.7, 1.0, puddle));
}
`;

export class WetRoad {
  /** What the mirror shows; by default layer 0 only. */
  readonly layers: THREE.Layers;
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  private readonly uniforms = {
    wetMirror: { value: this.target.texture },
    wetAmount: { value: 0 },
    wetRain: { value: new THREE.Vector2() },
  };
  private readonly roads: THREE.Material[] = [];
  private readonly plane = new THREE.Plane();
  private readonly clip = new THREE.Vector4();
  private readonly corner = new THREE.Vector4();

  constructor() {
    this.layers = this.camera.layers;
    this.camera.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
  }

  /** Draw the mirror image for this frame, before the main pass and with its camera. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (this.uniforms.wetAmount.value === 0) return;
    camera.updateMatrixWorld();
    this.aim(camera);

    const target = renderer.getRenderTarget();
    const { autoClear } = renderer;
    const { autoUpdate } = renderer.shadowMap;
    renderer.autoClear = true;
    renderer.shadowMap.autoUpdate = false; // last frame's shadows will do
    // The road reads the mirror image, so it must not be drawn into it.
    for (const road of this.roads) road.visible = false;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(target);
    for (const road of this.roads) road.visible = true;
    renderer.shadowMap.autoUpdate = autoUpdate;
    renderer.autoClear = autoClear;
  }

  /**
   * Put the camera at its mirror image. Mirroring its x axis as well keeps the triangles'
   * winding, and leaves the picture flipped left to right, which the road shader undoes.
   */
  private aim(camera: THREE.PerspectiveCamera): void {
    const mirror = this.camera;
    mirror.matrixWorld.multiplyMatrices(MIRROR_Z, camera.matrixWorld).multiply(MIRROR_X);
    mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert();
    mirror.far = camera.far;
    const projection = mirror.projectionMatrix.copy(camera.projectionMatrix);
    const e = projection.elements;
    e[8] *= -1;

    // Lengyel's oblique near plane: the frustum starts at the road.
    this.plane.normal.set(0, 0, 1);
    this.plane.constant = -CLIP_HEIGHT;
    this.plane.applyMatrix4(mirror.matrixWorldInverse);
    const { normal, constant } = this.plane;
    this.clip.set(normal.x, normal.y, normal.z, constant);
    this.corner.set(
      (Math.sign(normal.x) + e[8]) / e[0],
      (Math.sign(normal.y) + e[9]) / e[5],
      -1,
      (1 + e[10]) / e[14],
    );
    this.clip.multiplyScalar(2 / this.clip.dot(this.corner));
    e[2] = this.clip.x;
    e[6] = this.clip.y;
    e[10] = this.clip.z + 1;
    e[14] = this.clip.w;
    mirror.projectionMatrixInverse.copy(projection).invert();
  }

  /** Make a road material reflect. Call once each, after setting its own `onBeforeCompile`. */
  apply(material: THREE.MeshStandardMaterial): void {
    const compile = material.onBeforeCompile;
    const cacheKey = material.customProgramCacheKey;
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec4 vWetClip;\nvarying vec2 vWetGround;")
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
          vWetClip = gl_Position;
          vWetGround = (modelMatrix * vec4(transformed, 1.0)).xy;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${PARS}`)
        .replace("#include <opaque_fragment>", `${BLEND}\n#include <opaque_fragment>`);
    };
    // three's own key is this wrapper's source, the same for every road: tell them apart.
    material.customProgramCacheKey = () => `${cacheKey.call(material)}|${compile.toString()}|wet`;
    material.needsUpdate = true;
    this.roads.push(material);
  }

  /** How wet the road is, 0 (dry: no mirror pass at all) to 1. */
  setAmount(v: number): void {
    this.uniforms.wetAmount.value = THREE.MathUtils.clamp(v, 0, 1);
  }

  /** Rings of falling drops: seconds, and a strength from 0 to 1. */
  setRipples(time: number, strength: number): void {
    this.uniforms.wetRain.value.set(time % 1000, strength);
  }

  /** Size of the main view in device pixels. */
  setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, Math.round(width * SCALE)), Math.max(1, Math.round(height * SCALE)));
  }

  dispose(): void {
    this.target.dispose();
  }
}
