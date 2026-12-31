/**
 * The final picture: the scene in linear half-float colour, blurred by the camera's own
 * motion, with a little bloom, then tone mapped and encoded for the screen.
 *
 * three only tone maps what it draws straight to the canvas, so the scene arrives here
 * linear and the last pass does it for everything, `toneMapped: false` materials included.
 *
 * The blur knows the camera's motion, not that of objects. The ego car, which travels with
 * the camera, is told apart by its box: a pixel whose depth falls inside is left sharp.
 * That needs no stencil, layer or second pass, only `setEgo`.
 */
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/** Exposure time in seconds: a film camera at 24 frames per second. */
const SHUTTER = 1 / 48;
/** Bloom works at 1/4, 1/8, 1/16 and 1/32 of the picture. */
const BLOOM_LEVELS = 4;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DOWN_FRAGMENT = /* glsl */ `
uniform sampler2D source;
uniform vec2 texel;
uniform float threshold;
varying vec2 vUv;

vec4 tap(vec2 offset) {
  vec3 c = min(texture2D(source, vUv + offset * texel).rgb, 40.0);
  float peak = max(c.r, max(c.g, c.b));
  c *= max(peak - threshold, 0.0) / max(peak, 1e-4);
  // Weighting down the brightest taps keeps small distant lamps from flickering.
  return vec4(c, 1.0) / (1.0 + (threshold > 0.0 ? peak : 0.0));
}

void main() {
  vec4 sum = tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
  gl_FragColor = vec4(sum.rgb / sum.a, 1.0);
}
`;

const UP_FRAGMENT = /* glsl */ `
uniform sampler2D source;
uniform vec2 texel;
varying vec2 vUv;

void main() {
  vec3 sum = texture2D(source, vUv).rgb * 4.0;
  sum += texture2D(source, vUv + texel * vec2(-1.0, -1.0)).rgb + texture2D(source, vUv + texel * vec2(1.0, -1.0)).rgb;
  sum += texture2D(source, vUv + texel * vec2(-1.0, 1.0)).rgb + texture2D(source, vUv + texel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(sum / 8.0, 1.0);
}
`;

const FINAL_FRAGMENT = /* glsl */ `
uniform sampler2D color;
uniform sampler2D depth;
uniform sampler2D bloom;
#ifdef USE_AO
uniform sampler2D ao;
#endif
uniform mat4 toPrevious; // clip space now to clip space one frame ago
uniform mat4 toEgo;      // clip space now to the ego car's own frame
uniform vec3 egoMin;
uniform vec3 egoMax;
uniform float shutter;   // exposure as a share of the frame
uniform vec2 size;
varying vec2 vUv;

vec3 clipAt(vec2 uv) {
  return vec3(uv, texture2D(depth, uv).r) * 2.0 - 1.0;
}

bool inEgo(vec3 clip) {
  vec4 p = toEgo * vec4(clip, 1.0);
  vec3 at = p.xyz / p.w;
  return all(greaterThan(at, egoMin)) && all(lessThan(at, egoMax));
}

vec4 shade(vec2 uv) {
  vec4 c = texture2D(color, uv);
  #ifdef USE_AO
  c.rgb *= texture2D(ao, uv).r;
  #endif
  return c;
}

void main() {
  vec4 here = shade(vUv);
  vec3 result = here.rgb;

  if (shutter > 0.0) {
    vec3 clip = clipAt(vUv);
    vec4 before = toPrevious * vec4(clip, 1.0);
    vec2 motion = before.w > 0.0 ? (clip.xy - before.xy / before.w) * 0.5 * shutter * size : vec2(0.0);
    float pixels = length(motion);
    float limit = 0.05 * size.y;
    motion *= min(1.0, limit / max(pixels, 1e-4));

    if (pixels > 0.75 && !inEgo(clip)) {
      float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec4 sum = vec4(result, 1.0) * 0.01; // never empty, even hard against the ego car
      for (int i = 0; i < 8; i++) {
        vec2 uv = vUv + motion / size * ((float(i) + dither) / 8.0 - 0.5);
        if (inEgo(clipAt(uv))) continue;
        vec4 c = shade(uv);
        // Rain and splashes, marked by a lower alpha, are blurred already. Weighting down
        // bright taps keeps the edges of lamps from breaking up into the dither.
        float weight = smoothstep(0.85, 1.0, c.a) / (1.0 + max(c.r, max(c.g, c.b)));
        sum += vec4(c.rgb, 1.0) * weight;
      }
      result = mix(here.rgb, sum.rgb / sum.a, smoothstep(0.85, 1.0, here.a));
    }
  }

  result += texture2D(bloom, vUv).rgb * 0.07;
  gl_FragColor = vec4(result, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });
}

export class MotionBlur {
  /** Depth of the scene, multisampling resolved. Valid from `onSceneDrawn` on. */
  readonly depthTexture = new THREE.DepthTexture(1, 1);
  /** Occlusion in the red channel, multiplied over the scene before blur and tone mapping. */
  ao: THREE.Texture | null = null;
  /** Called between the scene and the final pass: the moment to compute `ao`. */
  onSceneDrawn: (() => void) | null = null;

  private readonly target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,
    depthTexture: this.depthTexture,
  });
  private readonly levels = Array.from(
    { length: BLOOM_LEVELS },
    () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }),
  );
  private readonly down = pass(DOWN_FRAGMENT, {
    source: { value: null },
    texel: { value: new THREE.Vector2() },
    threshold: { value: 0 },
  });
  private readonly up = pass(UP_FRAGMENT, {
    source: { value: null },
    texel: { value: new THREE.Vector2() },
  });
  private readonly final = pass(FINAL_FRAGMENT, {
    color: { value: this.target.texture },
    depth: { value: this.depthTexture },
    bloom: { value: this.levels[0].texture },
    ao: { value: null },
    toPrevious: { value: new THREE.Matrix4() },
    toEgo: { value: new THREE.Matrix4() },
    egoMin: { value: new THREE.Vector3(1, 1, 1) },
    egoMax: { value: new THREE.Vector3(-1, -1, -1) }, // inside out: holds nothing
    shutter: { value: 0 },
    size: { value: new THREE.Vector2() },
  });
  private readonly quad = new FullScreenQuad();
  private readonly previous = new THREE.Matrix4();
  private readonly toWorld = new THREE.Matrix4();
  private hasPrevious = false;
  private ego: THREE.Object3D | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    this.up.blending = THREE.AdditiveBlending;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.setSize(size.x, size.y);
  }

  /** Size of the canvas in device pixels. */
  setSize(width: number, height: number): void {
    this.target.setSize(width, height);
    this.final.uniforms.size.value.set(width, height);
    this.levels.forEach((level, i) => {
      const scale = 4 << i;
      level.setSize(Math.max(1, Math.round(width / scale)), Math.max(1, Math.round(height / scale)));
    });
  }

  /**
   * The car that travels with the camera, and its box in its own frame. Start the box just
   * above the road (z 0.03), or the asphalt under the car stays sharp too.
   */
  setEgo(object: THREE.Object3D, box: THREE.Box3): void {
    this.ego = object;
    this.final.uniforms.egoMin.value.copy(box.min);
    this.final.uniforms.egoMax.value.copy(box.max);
  }

  /** Draw the scene to the canvas. `dt` is the seconds of motion since the last call. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): void {
    const { autoClear } = renderer;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    this.onSceneDrawn?.();
    this.bloom(renderer);

    const { uniforms, defines } = this.final;
    // Multiplied here in double precision, so that far from the origin nothing jitters.
    this.toWorld.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    uniforms.toPrevious.value.multiplyMatrices(this.previous, this.toWorld);
    if (this.ego) uniforms.toEgo.value.copy(this.ego.matrixWorld).invert().multiply(this.toWorld);
    uniforms.shutter.value = this.hasPrevious && dt > 0 ? SHUTTER / dt : 0;
    this.previous.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.hasPrevious = true;

    uniforms.ao.value = this.ao;
    if ("USE_AO" in defines !== (this.ao !== null)) {
      if (this.ao) defines.USE_AO = "";
      else delete defines.USE_AO;
      this.final.needsUpdate = true;
    }
    this.draw(renderer, this.final, null);
    renderer.autoClear = autoClear;
  }

  private bloom(renderer: THREE.WebGLRenderer): void {
    let source = this.target;
    for (const level of this.levels) {
      this.down.uniforms.threshold.value = source === this.target ? 1 : 0;
      this.sample(this.down, source);
      this.draw(renderer, this.down, level);
      source = level;
    }
    renderer.autoClear = false; // each level is added onto the finer one
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      this.sample(this.up, this.levels[i]);
      this.draw(renderer, this.up, this.levels[i - 1]);
    }
  }

  private sample(material: THREE.ShaderMaterial, source: THREE.WebGLRenderTarget): void {
    material.uniforms.source.value = source.texture;
    material.uniforms.texel.value.set(1 / source.width, 1 / source.height);
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  /** Forget the last camera: call on seeks and view changes, or the jump is smeared. */
  reset(): void {
    this.hasPrevious = false;
  }

  dispose(): void {
    this.target.dispose();
    this.depthTexture.dispose();
    for (const level of this.levels) level.dispose();
    for (const material of [this.down, this.up, this.final]) material.dispose();
    this.quad.dispose();
  }
}
