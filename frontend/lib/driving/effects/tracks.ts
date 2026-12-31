/**
 * Tyre tracks: a height map of the snow around the ego that vehicles press into, and the
 * normal map derived from it.
 *
 * Both textures wrap: a world point always lands on the same texel, so nothing is copied
 * when the ego moves. Only the strip that scrolls into view is wiped and repainted with the
 * worn lane ruts. A second, coarse map carries those ruts on down the road.
 *
 * Channels of the height map: r pressed depth, g raised edge, b wear by traffic. The lane
 * ruts are an assumption drawn from lane geometry; only `stamp` follows real poses.
 */
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import type { Point } from "../world.ts";

/** 64 m at 2048 texels is 31 mm a texel: seven across a car tyre, four to a tread bar. */
const NEAR = { extent: 64, size: 2048, step: 1 };
/** Metres per texel of the normal map. */
export const TRACK_TEXEL = NEAR.extent / NEAR.size;
const FAR = { extent: 256, size: 1024, step: 8 };

/** Distance between tread bars, coarser than real tread so the map can hold it. */
const TREAD = 0.125;
const LANE_PIECE = 8;
const LANE_WIDTH = 3.2;

/** The snow fills one band of the map at a time, so that no frame pays for all of it. */
const REFILL_BANDS = 16;
const REFILL_STEP = 4 / 255;
/** Seconds of the heaviest snowfall that hide a track. */
const REFILL_SECONDS = 90;

const FLOATS = 12;
const HEADING_STEP = Math.PI / 32;

const STAMP_VERTEX = /* glsl */ `
attribute vec2 copy;
attribute vec4 pose;   // x, y, cos, sin
attribute vec4 shape;  // half length, half width, rut offset, tyre half width
attribute vec4 look;   // tread phase, depth, wear, tread
uniform vec2 centre;
uniform float extent;
uniform float margin;
varying vec2 vLocal;
varying vec2 vRelative;
varying vec4 vShape;
varying vec4 vLook;

void main() {
  vShape = shape;
  vLook = look;
  vec2 relative = pose.xy - centre;
  if (max(abs(relative.x), abs(relative.y)) > extent * 0.5 + shape.x + shape.y) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vLocal = position.xy * (shape.xy + margin);
  vec2 offset = mat2(pose.z, pose.w, -pose.w, pose.z) * vLocal;
  vRelative = relative + offset;
  // A quad over the edge of the texture continues on the other side.
  vec2 wrapped = mod(pose.xy, extent);
  vec2 other = mix(vec2(extent), vec2(-extent), step(extent * 0.5, wrapped));
  gl_Position = vec4((wrapped + offset + copy * other) / extent * 2.0 - 1.0, 0.0, 1.0);
}`;

const STAMP_FRAGMENT = /* glsl */ `
uniform float extent;
varying vec2 vLocal;
varying vec2 vRelative;
varying vec4 vShape;
varying vec4 vLook;

void main() {
  if (max(abs(vRelative.x), abs(vRelative.y)) > extent * 0.5) discard;
  float tread = vLook.w;
  float soft = mix(0.16, 0.025, tread);
  float across = abs(vLocal.y) - vShape.z;
  float off = abs(across);
  float ends = mix(1.0, 1.0 - smoothstep(vShape.x - 0.1, vShape.x, abs(vLocal.x)), tread);
  float inside = 1.0 - smoothstep(vShape.w - soft, vShape.w + soft, off);

  float bar = fract((vLocal.x + vLook.x) / ${TREAD} + off * 4.0);
  float raised = smoothstep(0.5, 0.65, bar) * (1.0 - smoothstep(0.85, 1.0, bar));
  float print = inside * (1.0 - 0.6 * raised * tread);

  float edge = (off - vShape.w - 0.06) / 0.055;
  float rim = exp(-edge * edge) * tread;
  // Traffic wears the ruts most and the rest of the lane a little.
  float wear = inside * 0.65 + (1.0 - smoothstep(vShape.y * 0.55, vShape.y, abs(vLocal.y))) * 0.35;
  gl_FragColor = vec4(vec3(print * vLook.y, rim, wear * vLook.z) * ends, 0.0);
}`;

/** Height differences to a normal map: rg slope, b pressed depth, a wear. */
const BAKE_FRAGMENT = /* glsl */ `
uniform sampler2D heights;

vec4 texel(ivec2 offset) {
  return texelFetch(heights, (ivec2(gl_FragCoord.xy) + offset) & ${NEAR.size - 1}, 0);
}
float height(ivec2 offset) {
  vec4 t = texel(offset);
  return t.g * 0.45 - t.r;
}
void main() {
  vec2 slope = vec2(
    height(ivec2(1, 0)) - height(ivec2(-1, 0)),
    height(ivec2(0, 1)) - height(ivec2(0, -1))
  );
  vec4 here = texel(ivec2(0));
  gl_FragColor = vec4((clamp(slope, -1.0, 1.0) * 127.0 + 128.0) / 255.0, here.r, here.b);
}`;

const FULL_VERTEX = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** A square of the world, kept centred on the ego, stored in a texture that wraps. */
class ScrollingMap {
  readonly target: THREE.WebGLRenderTarget;
  readonly centre = new THREE.Vector2();
  readonly extent: number;
  private readonly size: number;
  private readonly step: number;
  private placed = false;

  constructor({ extent, size, step }: typeof NEAR, mipmaps: boolean) {
    this.extent = extent;
    this.size = size;
    this.step = step;
    this.target = makeTarget(size, mipmaps);
  }

  reset(): void {
    this.placed = false;
  }

  /** Follow the ego, calling `repaint` for every texel rectangle that is new. */
  follow(x: number, y: number, repaint: (x: number, y: number, w: number, h: number) => void): void {
    const nextX = Math.round(x / this.step) * this.step;
    const nextY = Math.round(y / this.step) * this.step;
    const texels = this.size / this.extent;
    const dx = (nextX - this.centre.x) * texels;
    const dy = (nextY - this.centre.y) * texels;
    const { size } = this;
    this.centre.set(nextX, nextY);
    if (!this.placed || Math.abs(dx) >= size || Math.abs(dy) >= size) {
      this.placed = true;
      repaint(0, 0, size, size);
      return;
    }
    if (dx !== 0) {
      const from = nextX * texels + (dx > 0 ? size / 2 - dx : -size / 2);
      wrapSpan(from, Math.abs(dx), size, (start, length) => repaint(start, 0, length, size));
    }
    if (dy !== 0) {
      const from = nextY * texels + (dy > 0 ? size / 2 - dy : -size / 2);
      wrapSpan(from, Math.abs(dy), size, (start, length) => repaint(0, start, size, length));
    }
  }
}

function makeTarget(size: number, mipmaps: boolean): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(size, size, {
    depthBuffer: false,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter,
    magFilter: mipmaps ? THREE.LinearFilter : THREE.NearestFilter,
    generateMipmaps: mipmaps,
    anisotropy: mipmaps ? 4 : 1,
  });
}

/** Split a texel span at the edge of a wrapping texture. */
function wrapSpan(from: number, length: number, size: number, visit: (start: number, length: number) => void): void {
  const start = ((from % size) + size) % size;
  const first = Math.min(length, size - start);
  visit(start, first);
  if (first < length) visit(0, length - first);
}

/** Quads to stamp, each in four copies so that one may straddle the wrap. */
class Stamps {
  readonly geometry = new THREE.InstancedBufferGeometry();
  count = 0;
  private data: Float32Array;
  private buffer!: THREE.InstancedInterleavedBuffer;

  constructor(capacity: number) {
    const position: number[] = [];
    const copy: number[] = [];
    const index: number[] = [];
    for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const base = position.length / 3;
      position.push(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0);
      for (let i = 0; i < 4; i++) copy.push(cx, cy);
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    this.geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    this.geometry.setAttribute("copy", new THREE.Float32BufferAttribute(copy, 2));
    this.geometry.setIndex(index);
    this.data = new Float32Array(capacity * FLOATS);
    this.bind();
  }

  private bind(): void {
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, FLOATS);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ["pose", "shape", "look"].forEach((name, i) =>
      this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)),
    );
  }

  add(
    x: number, y: number, cos: number, sin: number,
    halfLength: number, halfWidth: number, rut: number, tyre: number,
    phase: number, depth: number, wear: number, tread: number,
  ): void {
    const at = this.count * FLOATS;
    if (at === this.data.length) {
      const larger = new Float32Array(this.data.length * 2);
      larger.set(this.data);
      this.data = larger;
      this.geometry.dispose();
      this.bind();
    }
    const { data } = this;
    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = cos;
    data[at + 3] = sin;
    data[at + 4] = halfLength;
    data[at + 5] = halfWidth;
    data[at + 6] = rut;
    data[at + 7] = tyre;
    data[at + 8] = phase;
    data[at + 9] = depth;
    data[at + 10] = wear;
    data[at + 11] = tread;
    this.count++;
  }

  upload(): void {
    this.geometry.instanceCount = this.count;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * FLOATS);
    this.buffer.needsUpdate = true;
  }
}

export class TyreTracks {
  /** What SnowCover reads. `*View` is centre x, centre y, 1 / extent. */
  readonly uniforms;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly near = new ScrollingMap(NEAR, false);
  private readonly far = new ScrollingMap(FAR, true);
  private readonly normals = makeTarget(NEAR.size, true);
  private readonly wheels = new Stamps(64);
  private readonly lanes = new Stamps(256);
  private readonly press: THREE.ShaderMaterial;
  private readonly bakeStamps: THREE.ShaderMaterial;
  private readonly wipe: FullScreenQuad;
  private readonly bake: FullScreenQuad;
  private readonly mesh: THREE.Mesh;
  private readonly camera = new THREE.Camera();
  private band = 0;
  private refillDue = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    // The deepest print wins, so stamping a standing car every frame changes nothing.
    this.press = new THREE.ShaderMaterial({
      vertexShader: STAMP_VERTEX,
      fragmentShader: STAMP_FRAGMENT,
      uniforms: { centre: { value: null }, extent: { value: 0 }, margin: { value: 0 } },
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
    });
    this.bakeStamps = new THREE.ShaderMaterial({
      vertexShader: STAMP_VERTEX,
      fragmentShader: BAKE_FRAGMENT,
      uniforms: {
        centre: { value: this.near.centre },
        extent: { value: NEAR.extent },
        margin: { value: (2 * NEAR.extent) / NEAR.size },
        heights: { value: this.near.target.texture },
      },
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.wipe = new FullScreenQuad(
      new THREE.ShaderMaterial({
        vertexShader: FULL_VERTEX,
        fragmentShader: "uniform float amount; void main() { gl_FragColor = vec4(amount); }",
        uniforms: { amount: { value: 1 } },
        blending: THREE.CustomBlending,
        blendEquation: THREE.ReverseSubtractEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.bake = new FullScreenQuad(
      new THREE.ShaderMaterial({
        vertexShader: FULL_VERTEX,
        fragmentShader: BAKE_FRAGMENT,
        uniforms: { heights: { value: this.near.target.texture } },
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh = new THREE.Mesh(this.wheels.geometry, this.press);
    this.mesh.frustumCulled = false;
    this.uniforms = {
      snowTracks: { value: this.normals.texture },
      snowTracksView: { value: new THREE.Vector3(0, 0, 1 / NEAR.extent) },
      snowRuts: { value: this.far.target.texture },
      snowRutsView: { value: new THREE.Vector3(0, 0, 1 / FAR.extent) },
    };
    // Mip storage is allocated here; afterwards levels are built once per update.
    renderer.initRenderTarget(this.normals);
    renderer.initRenderTarget(this.far.target);
  }

  /** Centre line of every driven lane near the route: traffic has worn ruts along them. */
  setLanes(lines: readonly (readonly Point[])[], width = LANE_WIDTH): void {
    this.lanes.count = 0;
    for (const line of lines) {
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1];
        const [bx, by] = line[i];
        const length = Math.hypot(bx - ax, by - ay);
        if (length < 0.01) continue;
        const pieces = Math.ceil(length / LANE_PIECE);
        for (let k = 0; k < pieces; k++) {
          const t = (k + 0.5) / pieces;
          this.lanes.add(
            ax + (bx - ax) * t, ay + (by - ay) * t, (bx - ax) / length, (by - ay) / length,
            length / pieces / 2 + 0.05, width / 2, 0.8, 0.3, 0, 0.6, 1, 0,
          );
        }
      }
    }
    this.lanes.upload();
    this.reset();
  }

  /** Forget every print, after a seek. The next update repaints the lane ruts. */
  reset(): void {
    this.near.reset();
    this.far.reset();
    this.wheels.count = 0;
  }

  /**
   * Press one vehicle into the snow: centre of the body, heading, body length and width.
   * The print spans both axles, so frames up to a wheelbase apart still join up.
   */
  stamp(x: number, y: number, heading: number, length: number, width: number): void {
    const twoWheeler = width < 1.1;
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    // Tread must not slide between frames. Distance along a rounded heading gives nearly
    // the same phase from one frame to the next without remembering the vehicle.
    const rounded = Math.round(heading / HEADING_STEP) * HEADING_STEP;
    const phase = (x * Math.cos(rounded) + y * Math.sin(rounded)) % TREAD;
    this.wheels.add(
      x, y, cos, sin,
      length * 0.29 + 0.1, width / 2 + 0.2, twoWheeler ? 0 : width * 0.43, Math.max(0.06, width * 0.062),
      phase, 1, 0, 1,
    );
  }

  /** Once a frame, after the stamps. `snowfall` from 0 to 1 fills the prints in again. */
  update(x: number, y: number, dt: number, snowfall: number): void {
    const { renderer, normals } = this;
    const target = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    normals.texture.generateMipmaps = false;
    let changed = false;

    this.far.follow(x, y, (px, py, w, h) => this.repaint(this.far, 1, px, py, w, h));
    this.near.follow(x, y, (px, py, w, h) => {
      this.repaint(this.near, 1, px, py, w, h);
      this.bakeArea(px, py, w, h);
      changed = true;
    });

    this.refillDue += (dt * snowfall * REFILL_BANDS) / (REFILL_STEP * REFILL_SECONDS);
    if (this.refillDue >= 1) {
      this.refillDue = Math.min(this.refillDue - 1, 1);
      const height = NEAR.size / REFILL_BANDS;
      this.repaint(this.near, REFILL_STEP, 0, this.band * height, NEAR.size, height);
      this.bakeArea(0, this.band * height, NEAR.size, height);
      this.band = (this.band + 1) % REFILL_BANDS;
      changed = true;
    }

    if (this.wheels.count > 0) {
      this.wheels.upload();
      this.draw(this.near, this.wheels);
      this.mesh.material = this.bakeStamps;
      normals.scissorTest = false;
      normals.texture.generateMipmaps = true;
      renderer.setRenderTarget(normals);
      renderer.render(this.mesh, this.camera);
      this.wheels.count = 0;
    } else if (changed) {
      normals.texture.generateMipmaps = true;
      this.bakeArea(0, 0, 1, 1);
    }

    this.uniforms.snowTracksView.value.set(this.near.centre.x, this.near.centre.y, 1 / NEAR.extent);
    this.uniforms.snowRutsView.value.set(this.far.centre.x, this.far.centre.y, 1 / FAR.extent);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(target);
  }

  /** Take `amount` of the prints away in a texel rectangle and put the lane ruts back. */
  private repaint(map: ScrollingMap, amount: number, x: number, y: number, w: number, h: number): void {
    map.target.scissorTest = true;
    map.target.scissor.set(x, y, w, h);
    this.renderer.setRenderTarget(map.target);
    (this.wipe.material as THREE.ShaderMaterial).uniforms.amount.value = amount;
    this.wipe.render(this.renderer);
    if (this.lanes.count > 0) this.draw(map, this.lanes);
    map.target.scissorTest = false;
  }

  private draw(map: ScrollingMap, stamps: Stamps): void {
    const { uniforms } = this.press;
    uniforms.centre.value = map.centre;
    uniforms.extent.value = map.extent;
    this.press.uniformsNeedUpdate = true;
    this.mesh.geometry = stamps.geometry;
    this.mesh.material = this.press;
    this.renderer.setRenderTarget(map.target);
    this.renderer.render(this.mesh, this.camera);
  }

  private bakeArea(x: number, y: number, w: number, h: number): void {
    this.normals.scissorTest = true;
    this.normals.scissor.set(x, y, w, h);
    this.renderer.setRenderTarget(this.normals);
    this.bake.render(this.renderer);
  }

  dispose(): void {
    this.near.target.dispose();
    this.far.target.dispose();
    this.normals.dispose();
    this.wheels.geometry.dispose();
    this.lanes.geometry.dispose();
    this.press.dispose();
    this.bakeStamps.dispose();
    for (const quad of [this.wipe, this.bake]) {
      (quad.material as THREE.Material).dispose();
      quad.dispose();
    }
  }
}
