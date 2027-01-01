/**
 * Ambient occlusion: soft dark contact under everything that stands on the ground.
 *
 * `ContactShadows` is analytic decals and is cheap enough to leave on. `AmbientOcclusion`
 * finds creases in the depth buffer at half resolution.
 */
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/* ---------------------------------------------------------------- contact decals */

const DECAL_FLOATS = 9;

const DECAL_VERTEX = /* glsl */ `
attribute vec4 pose;   // x, y, cos, sin
attribute float baseZ;
attribute vec4 shape;  // half length, half width, softness, strength (negative when round)
varying vec2 vLocal;
varying vec4 vShape;
void main() {
  vShape = shape;
  vLocal = position.xy * (shape.xy + shape.z * 1.6);
  vec2 at = pose.xy + mat2(pose.z, pose.w, -pose.w, pose.z) * vLocal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(at, baseZ, 1.0);
}`;

const DECAL_FRAGMENT = /* glsl */ `
varying vec2 vLocal;
varying vec4 vShape;

/** A blurred edge, close to the integral of a Gaussian. */
vec2 edge(vec2 x) {
  return smoothstep(-1.6, 1.6, x);
}
void main() {
  float cover;
  if (vShape.w < 0.0) {
    float r = length(vLocal / vShape.xy) * min(vShape.x, vShape.y);
    cover = 1.0 - edge(vec2((r - min(vShape.x, vShape.y)) / vShape.z)).x;
  } else {
    // A blurred box is the product of two blurred spans.
    vec2 span = edge((vLocal + vShape.xy) / vShape.z) - edge((vLocal - vShape.xy) / vShape.z);
    cover = span.x * span.y;
  }
  gl_FragColor = vec4(0.0, 0.0, 0.0, cover * abs(vShape.w));
}`;

/**
 * All contact shadows in one draw call. Refill every frame between `begin` and `end`.
 * Lies in the plane z = 0 of `mesh`: raise the mesh a little over the road.
 */
export class ContactShadows {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private data: Float32Array;
  private buffer!: THREE.InstancedInterleavedBuffer;
  private count = 0;

  constructor(capacity = 512) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        vertexShader: DECAL_VERTEX,
        fragmentShader: DECAL_FRAGMENT,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.position.z = 0.02;
    this.data = new Float32Array(capacity * DECAL_FLOATS);
    this.bind();
  }

  private bind(): void {
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, DECAL_FLOATS);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const { geometry } = this.mesh;
    geometry.setAttribute("pose", new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    geometry.setAttribute("shape", new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    geometry.setAttribute("baseZ", new THREE.InterleavedBufferAttribute(this.buffer, 1, 8));
  }

  begin(): void {
    this.count = 0;
  }

  /**
   * Footprint in metres. `softness` is how far the edge blurs, `strength` the darkness
   * right underneath, 0 to 1. A wall is a thin box along it.
   */
  add(
    x: number, y: number, heading: number, length: number, width: number,
    softness: number, strength: number, round = false, baseZ = 0,
  ): void {
    const at = this.count * DECAL_FLOATS;
    if (at === this.data.length) {
      const larger = new Float32Array(this.data.length * 2);
      larger.set(this.data);
      this.data = larger;
      this.mesh.geometry.dispose();
      this.bind();
    }
    const { data } = this;
    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = Math.cos(heading);
    data[at + 3] = Math.sin(heading);
    data[at + 4] = length / 2;
    data[at + 5] = width / 2;
    data[at + 6] = softness;
    data[at + 7] = round ? -strength : strength;
    data[at + 8] = baseZ;
    this.count++;
  }

  end(): void {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * DECAL_FLOATS);
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/* ---------------------------------------------------------------- screen space */

const FULL_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/**
 * Horizon search after GTAO (Jimenez 2016): in two slices through the pixel, how far up does
 * the depth buffer block the sky on either side.
 */
const HORIZON_FRAGMENT = /* glsl */ `
uniform highp sampler2D depth;
uniform mat4 inverseProjection;
uniform vec2 texel;       // of the full-size depth
uniform float pixelScale; // full-size pixels per metre at one metre
uniform float radius;
varying vec2 vUv;

vec3 viewAt(vec2 uv) {
  vec4 p = inverseProjection * vec4(vec3(uv, textureLod(depth, uv, 0.0).r) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  if (textureLod(depth, vUv, 0.0).r >= 1.0) {
    gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
    return;
  }
  vec3 p = viewAt(vUv);
  // Normal from the nearer neighbour on each axis, so edges do not smear it.
  vec3 right = viewAt(vUv + vec2(texel.x, 0.0)) - p;
  vec3 left = p - viewAt(vUv - vec2(texel.x, 0.0));
  vec3 above = viewAt(vUv + vec2(0.0, texel.y)) - p;
  vec3 below = p - viewAt(vUv - vec2(0.0, texel.y));
  vec3 normal = normalize(cross(
    abs(right.z) < abs(left.z) ? right : left,
    abs(above.z) < abs(below.z) ? above : below
  ));
  vec3 eye = normalize(-p);

  ivec2 cell = ivec2(gl_FragCoord.xy) & 3;
  float turn = float((cell.x * 4 + cell.y * 7 + cell.x * cell.y) & 15) / 16.0;
  float jitter = float((cell.x * 5 + cell.y * 9 + 3) & 15) / 16.0;
  float reach = min(radius * pixelScale / -p.z, 90.0);
  float open = 0.0;
  for (int s = 0; s < 2; s++) {
    float angle = (float(s) + turn) * 1.5707963;
    vec2 along = vec2(cos(angle), sin(angle));
    vec3 slice = vec3(along, 0.0);
    vec3 ortho = slice - eye * dot(slice, eye);
    vec3 axis = normalize(cross(ortho, eye));
    vec3 flatNormal = normal - axis * dot(normal, axis);
    float weight = max(length(flatNormal), 0.0001);
    float bend = sign(dot(ortho, flatNormal)) * acos(clamp(dot(flatNormal, eye) / weight, -1.0, 1.0));
    // Start from the tangent plane: with nothing in the way the sky is fully open.
    vec2 horizon = vec2(cos(bend - 1.5707963), cos(bend + 1.5707963));
    vec2 low = horizon;
    for (int k = 0; k < 4; k++) {
      float t = (float(k) + jitter) / 4.0;
      vec2 off = along * (1.5 + t * t * reach) * texel;
      for (int side = 0; side < 2; side++) {
        vec3 d = viewAt(vUv + (side == 0 ? -off : off)) - p;
        float far = length(d);
        float fade = clamp(1.6 - 1.6 * far / radius, 0.0, 1.0);
        horizon[side] = max(horizon[side], mix(low[side], dot(d, eye) / max(far, 0.0001), fade));
      }
    }
    vec2 h = vec2(-acos(clamp(horizon.x, -1.0, 1.0)), acos(clamp(horizon.y, -1.0, 1.0)));
    h = bend + clamp(h - bend, -1.5707963, 1.5707963);
    vec2 arc = -cos(2.0 * h - bend) + cos(bend) + 2.0 * h * sin(bend);
    open += weight * 0.25 * (arc.x + arc.y);
  }
  float ao = clamp(open * 0.5, 0.0, 1.0);
  // Far away the search is under a pixel and depth is coarse.
  ao = mix(ao, 1.0, smoothstep(60.0, 110.0, -p.z));
  float z = min(-p.z / 200.0, 0.999);
  gl_FragColor = vec4(ao, fract(z * vec2(1.0, 255.0)) - vec2(fract(z * 255.0) / 255.0, 0.0), 1.0);
}`;

/** 4 x 4 blur that covers the 4 x 4 noise pattern and stops at depth edges. */
const BLUR_FRAGMENT = /* glsl */ `
uniform sampler2D source;
varying vec2 vUv;
float distanceOf(vec4 t) { return (t.g + t.b / 255.0) * 200.0; }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(source, 0) - 1;
  vec4 here = texelFetch(source, at, 0);
  float z = distanceOf(here);
  float sum = 0.0;
  float total = 0.0;
  for (int y = -2; y < 2; y++) {
    for (int x = -2; x < 2; x++) {
      vec4 t = texelFetch(source, clamp(at + ivec2(x, y), ivec2(0), last), 0);
      float w = max(0.001, 1.0 - abs(distanceOf(t) - z) / (0.15 + z * 0.04));
      sum += t.r * w;
      total += w;
    }
  }
  gl_FragColor = vec4(sum / total, here.gb, 1.0);
}`;

/**
 * Half-resolution ambient occlusion from depth alone.
 *
 * In the final pass multiply linear colour, before tone mapping and before fog or beams:
 * `colour.rgb *= mix(1.0, texture(ao, uv).r, strength)`, uv from 0 to 1 over the picture.
 * Red is openness, 1 is unblocked; green and blue hold distance for the blur, ignore them.
 * Needs a perspective camera and an ordinary depth texture, neither logarithmic nor reversed.
 */
export class AmbientOcclusion {
  /** How far a surface can darken another, in metres. */
  radius = 1.6;
  private readonly raw = makeHalfTarget();
  private readonly smooth = makeHalfTarget();
  private readonly horizon: FullScreenQuad;
  private readonly blur: FullScreenQuad;
  private readonly uniforms = {
    depth: { value: null as THREE.Texture | null },
    inverseProjection: { value: new THREE.Matrix4() },
    texel: { value: new THREE.Vector2() },
    pixelScale: { value: 1 },
    radius: { value: 1 },
  };

  constructor() {
    this.horizon = new FullScreenQuad(
      new THREE.ShaderMaterial({
        vertexShader: FULL_VERTEX,
        fragmentShader: HORIZON_FRAGMENT,
        uniforms: this.uniforms,
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.blur = new FullScreenQuad(
      new THREE.ShaderMaterial({
        vertexShader: FULL_VERTEX,
        fragmentShader: BLUR_FRAGMENT,
        uniforms: { source: { value: this.raw.texture } },
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
      }),
    );
  }

  /** `width` and `height` are those of the depth texture, in device pixels. */
  render(
    renderer: THREE.WebGLRenderer, depthTexture: THREE.Texture, camera: THREE.PerspectiveCamera,
    width: number, height: number,
  ): THREE.Texture {
    const w = Math.ceil(width / 2);
    const h = Math.ceil(height / 2);
    this.raw.setSize(w, h);
    this.smooth.setSize(w, h);
    const { uniforms } = this;
    uniforms.depth.value = depthTexture;
    uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
    uniforms.texel.value.set(1 / width, 1 / height);
    uniforms.pixelScale.value = (camera.projectionMatrix.elements[5] * height) / 2;
    uniforms.radius.value = this.radius;

    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(this.raw);
    this.horizon.render(renderer);
    renderer.setRenderTarget(this.smooth);
    this.blur.render(renderer);
    renderer.setRenderTarget(target);
    return this.smooth.texture;
  }

  dispose(): void {
    this.raw.dispose();
    this.smooth.dispose();
    for (const quad of [this.horizon, this.blur]) {
      (quad.material as THREE.Material).dispose();
      quad.dispose();
    }
  }
}

function makeHalfTarget(): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
}
