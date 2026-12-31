/**
 * Rain, its splashes, and the spray and exhaust behind vehicles. No particle is simulated
 * on the CPU: each is a function of time in the vertex shader, so seeking costs nothing.
 */
import * as THREE from "three";

const DROPS = 7000;
const SPLASHES = 700;
/** Rain falls in a box of this size (metres) that follows the camera. */
const BOX = new THREE.Vector3(36, 36, 16);
const FALL_SPEED = 8.5;
/** Rain this heavy (mm/h) uses every drop. */
const HEAVY = 30;

const RAIN_VERTEX = /* glsl */ `
attribute vec4 seed;
uniform vec3 box;
uniform vec3 fallen;
uniform vec3 streak;
uniform float pixel; // size of a pixel one metre away
varying float vAcross;
varying float vAlpha;

void main() {
  vec3 low = cameraPosition - box * 0.5;
  vec3 head = low + mod(seed.xyz * box + fallen - low, box);
  vec3 tail = head - streak * (0.7 + 0.6 * seed.w);
  vec3 at = mix(head, tail, position.y);
  float far = distance(head, cameraPosition);

  // Thinner than a pixel, a streak fades instead of shimmering.
  float width = 0.0035;
  float drawn = max(width, 1.2 * pixel * far);
  vec3 side = normalize(cross(streak, at - cameraPosition));
  vAcross = position.x;
  vAlpha = (width / drawn) * (1.0 - position.y * 0.8) * step(0.0, at.z);
  vAlpha *= smoothstep(0.6, 2.0, far) * smoothstep(0.5, 0.35, far / box.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(at + side * position.x * drawn, 1.0);
}
`;

const RAIN_FRAGMENT = /* glsl */ `
varying float vAcross;
varying float vAlpha;

void main() {
  gl_FragColor = vec4(vec3(0.62, 0.7, 0.8), vAlpha * (1.0 - vAcross * vAcross) * 0.6);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const HASH = /* glsl */ `
vec4 hash(float a, float b) {
  vec4 p = fract(vec4(a, b, a, b) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p += dot(p, p.wzxy + 33.33);
  return fract((p.xxyz + p.yzzw) * p.zywx);
}
`;

const SPLASH_VERTEX = /* glsl */ `
uniform vec3 box;
uniform float time;
varying vec2 vPlace;
varying float vAge;
varying float vAlpha;
${HASH}
void main() {
  float id = float(gl_InstanceID);
  float clock = time * 4.0 + hash(id, 1.0).x;
  vAge = fract(clock);
  vec4 random = hash(id, mod(floor(clock), 997.0));
  vec2 low = cameraPosition.xy - box.xy * 0.5;
  vec2 at = low + mod(random.xy * box.xy - low, box.xy);
  float far = distance(at, cameraPosition.xy);
  vPlace = position.xy;
  vAlpha = (1.0 - vAge) * smoothstep(0.5, 0.3, far / box.x);
  float size = 0.025 + 0.045 * random.z;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 world = vec3(at, 0.02) + right * position.x * size + vec3(0.0, 0.0, position.y * size * 1.2);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const SPLASH_FRAGMENT = /* glsl */ `
varying vec2 vPlace;
varying float vAge;
varying float vAlpha;

void main() {
  // A low crown of water that widens and sinks: brightest at its rim, soft everywhere.
  float x = vPlace.x / (0.4 + 0.6 * vAge);
  float rim = (0.25 + 0.6 * x * x) * (1.0 - vAge * 0.6);
  float crown = smoothstep(rim + 0.25, rim, vPlace.y) * (0.3 + 0.7 * smoothstep(0.0, rim, vPlace.y));
  gl_FragColor = vec4(vec3(0.62, 0.7, 0.8), crown * smoothstep(1.0, 0.6, abs(x)) * vAlpha * 0.3);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function overlay(vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Marks its pixels by lowering the picture's alpha, which nothing else does. `MotionBlur`
 * keeps marked pixels as they are: a streak already is blurred, and by its own motion.
 */
function preblurred(material: THREE.ShaderMaterial): THREE.ShaderMaterial {
  material.blending = THREE.CustomBlending;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  return material;
}

/** A quad from (-1, 0) to (1, 1), repeated `count` times. */
function quads(count: number, low = 0): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-1, low, 0, 1, low, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = count;
  return geometry;
}

function drawn(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; // placed in the shader
  mesh.renderOrder = 20;
  return mesh;
}

export class Weather {
  readonly object = new THREE.Group();
  private readonly drops = quads(0);
  private readonly splashes = quads(0);
  private readonly uniforms = {
    box: { value: BOX },
    fallen: { value: new THREE.Vector3() },
    streak: { value: new THREE.Vector3(0, 0, -0.2) },
    pixel: { value: 0.002 },
    time: { value: 0 },
  };
  private readonly materials = [
    preblurred(overlay(RAIN_VERTEX, RAIN_FRAGMENT, this.uniforms)),
    preblurred(overlay(SPLASH_VERTEX, SPLASH_FRAGMENT, this.uniforms)),
  ];
  private readonly wind = new THREE.Vector2();
  private readonly eye = new THREE.Vector3();
  private readonly lastEye = new THREE.Vector3();
  private readonly drift = new THREE.Vector3();

  constructor() {
    const seed = new Float32Array(DROPS * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    this.drops.setAttribute("seed", new THREE.InstancedBufferAttribute(seed, 4));
    const rain = drawn(this.drops, this.materials[0]);
    const viewport = new THREE.Vector4();
    rain.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getCurrentViewport(viewport);
      this.uniforms.pixel.value = 2 / (camera.projectionMatrix.elements[5] * viewport.w);
    };
    this.object.add(rain, drawn(this.splashes, this.materials[1]));
    this.setRain(0);
  }

  /** Advance to `time` (s), `dt` after the last call; both stand still while paused. */
  update(camera: THREE.Camera, time: number, dt: number): void {
    if (!this.object.visible) return;
    const { fallen, streak } = this.uniforms;
    this.uniforms.time.value = time % 1000;

    this.eye.setFromMatrixPosition(camera.matrixWorld);
    if (dt > 0) {
      // Rain slants towards a moving camera. A jump of the camera is a cut, not motion.
      const speed = this.eye.distanceTo(this.lastEye) / dt;
      if (speed < 60) {
        this.lastEye.sub(this.eye).divideScalar(dt);
        this.drift.lerp(this.lastEye, 1 - Math.exp(-6 * dt));
      }
      fallen.value.x = (fallen.value.x + this.wind.x * dt) % BOX.x;
      fallen.value.y = (fallen.value.y + this.wind.y * dt) % BOX.y;
      fallen.value.z = (fallen.value.z - FALL_SPEED * dt) % BOX.z;
      streak.value.set(this.wind.x, this.wind.y, -FALL_SPEED).add(this.drift).multiplyScalar(1 / 48);
    }
    this.lastEye.copy(this.eye);
  }

  /** Rain rate in mm/h. At 0 nothing is drawn or updated. */
  setRain(mmPerHour: number): void {
    const share = Math.min(Math.max(mmPerHour, 0) / HEAVY, 1) ** 0.6;
    this.object.visible = share > 0;
    this.drops.instanceCount = Math.ceil(DROPS * share);
    this.splashes.instanceCount = Math.ceil(SPLASHES * share);
  }

  /** Wind in m/s along east and north. */
  setWind(vx: number, vy: number): void {
    this.wind.set(vx, vy);
  }

  dispose(): void {
    this.drops.dispose();
    this.splashes.dispose();
    for (const material of this.materials) material.dispose();
  }
}

/* ------------------------------------------------------------------- spray */

const VEHICLES = 48;
/** Puffs per vehicle; the last few come from the tailpipe. */
const PUFFS = 72;
const PIPE_PUFFS = 8;

const SPRAY_VERTEX = /* glsl */ `
attribute vec4 pose; // xy, heading vector
attribute vec4 body; // speed, length, width, 1 with an exhaust
uniform float time;
uniform float wet;
varying vec2 vPlace;
varying float vAlpha;
${HASH}
void main() {
  int puff = gl_InstanceID % ${PUFFS};
  bool pipe = puff >= ${PUFFS - PIPE_PUFFS};
  float id = float(gl_InstanceID);
  float speed = body.x;
  float life = pipe ? 0.9 : 0.5;
  float clock = time / life + hash(id, 3.0).x;
  float age = fract(clock);
  vec4 random = hash(id, mod(floor(clock), 997.0));

  // Thrown backwards with part of the vehicle's speed, then left behind by it.
  float behind = body.y * (pipe ? 0.5 : 0.34) + (0.4 + speed * age * life * (0.45 + 0.4 * random.x));
  float side = pipe
    ? body.z * 0.3
    : (puff % 2 == 0 ? -0.42 : 0.42) * body.z + (random.y - 0.5) * (0.3 + 2.0 * age);
  float up = pipe ? 0.3 + age * 0.5 : 0.1 + (random.z * 1.1 + 0.25) * age * min(speed / 14.0, 1.3);
  float size = (pipe ? 0.08 : 0.14) + age * (pipe ? 0.35 : 1.0);
  vec2 back = -pose.zw;
  vec3 world = vec3(pose.xy + back * behind + vec2(back.y, -back.x) * side, max(up, size * 0.5));

  float visible = pipe
    ? 0.10 * body.w * smoothstep(12.0, 2.0, speed)
    : 0.075 * wet * smoothstep(4.0, 16.0, speed);
  vAlpha = visible * smoothstep(0.0, 0.1, age) * (1.0 - age) * (1.0 - age);
  vPlace = position.xy;
  vec4 view = viewMatrix * vec4(world, 1.0);
  view.xy += position.xy * size;
  vAlpha *= smoothstep(1.5, 7.0, -view.z);
  gl_Position = vAlpha > 0.0 ? projectionMatrix * view : vec4(0.0, 0.0, 2.0, 1.0);
}
`;

const SPRAY_FRAGMENT = /* glsl */ `
varying vec2 vPlace;
varying float vAlpha;

void main() {
  float soft = max(1.0 - dot(vPlace, vPlace), 0.0);
  gl_FragColor = vec4(vec3(0.42, 0.46, 0.52), vAlpha * soft * soft);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Water thrown up by tyres on a wet road, and exhaust at low speed, from a fixed pool. */
export class Spray {
  readonly object: THREE.Mesh;
  private readonly geometry = quads(0, -1);
  private readonly uniforms = { time: { value: 0 }, wet: { value: 0 } };
  private readonly material = overlay(SPRAY_VERTEX, SPRAY_FRAGMENT, this.uniforms);
  // One entry per vehicle, shared by all its puffs.
  private readonly pose = new THREE.InstancedBufferAttribute(new Float32Array(VEHICLES * 4), 4, false, PUFFS);
  private readonly body = new THREE.InstancedBufferAttribute(new Float32Array(VEHICLES * 4), 4, false, PUFFS);
  private count = 0;

  constructor() {
    this.geometry.setAttribute("pose", this.pose.setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute("body", this.body.setUsage(THREE.DynamicDrawUsage));
    this.object = drawn(this.geometry, this.material);
  }

  /** Follow with one `vehicle` call each, nearest first, then `end`. */
  begin(): void {
    this.count = 0;
  }

  /** A vehicle centred on (x, y) at `speed` m/s. Leave `exhaust` false for electric cars. */
  vehicle(x: number, y: number, heading: number, speed: number, length: number, width: number, exhaust: boolean): void {
    if (this.count === VEHICLES) return;
    this.pose.setXYZW(this.count, x, y, Math.cos(heading), Math.sin(heading));
    this.body.setXYZW(this.count++, speed, length, width, exhaust ? 1 : 0);
  }

  /** `wet` is how much water lies on the road, 0 to 1. */
  end(time: number, wet: number): void {
    this.uniforms.time.value = time % 1000;
    this.uniforms.wet.value = wet;
    this.geometry.instanceCount = this.count * PUFFS;
    this.pose.needsUpdate = true;
    this.body.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
