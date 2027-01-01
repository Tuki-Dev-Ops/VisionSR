/**
 * Light made visible: a shaft of lit air for every headlight and street lamp, and the pool
 * each throws on the road. Two instanced draw calls whatever the number of lights.
 *
 * A shaft is not marched. The fragment shader intersects the view ray with the cone and
 * integrates inverse-square scattering over the chord in closed form, so its edges fade by
 * themselves where the chord gets short, and it ends exactly at the ground.
 *
 * Both shaders add linear light. Drawn straight to the canvas instead of through
 * `MotionBlur` it is added unencoded, which is dimmer but does not burn out.
 */
import * as THREE from "three";

const SIDES = 16;
/** Cones drawn at once; lights past this are left out for the frame. */
const CAPACITY = 1024;

const HEADLIGHT = { height: 0.66, reach: 42, slope: -0.013, spread: 0.09 };
/** Tangent of the half angle of a street lamp's shaft. */
const LAMP_SPREAD = 0.62;

const CONE_VERTEX = /* glsl */ `
attribute vec4 apex; // xyz, reach
attribute vec4 aim;  // direction, tangent of the half angle
flat varying vec4 vApex;
flat varying vec4 vAim;
varying vec3 vWorld;

void main() {
  vApex = apex;
  vAim = aim;
  vec3 u = normalize(abs(aim.z) > 0.9 ? cross(aim.xyz, vec3(1.0, 0.0, 0.0)) : cross(aim.xyz, vec3(0.0, 0.0, 1.0)));
  vec3 v = cross(aim.xyz, u);
  vec3 axis = apex.xyz + aim.xyz * position.z * apex.w;
  float radius = position.z * apex.w * aim.w;
  vWorld = axis + (u * position.x + v * position.y) * radius;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const CONE_FRAGMENT = /* glsl */ `
uniform mat4 projectionMatrix;
uniform float strength;
flat varying vec4 vApex;
flat varying vec4 vAim;
varying vec3 vWorld;

void main() {
  vec3 o = cameraPosition - vApex.xyz;
  vec3 r = normalize(vWorld - cameraPosition);
  float reach = vApex.w;
  float od = dot(o, vAim.xyz);
  float rd = dot(r, vAim.xyz);

  // The chord [t0, t1] of the ray inside the cone.
  float m = 1.0 + vAim.w * vAim.w;
  float a = rd * rd * m - 1.0;
  a = abs(a) < 1e-5 ? 1e-5 : a;
  float b = od * rd * m - dot(o, r);
  float c = od * od * m - dot(o, o);
  float root = b * b - a * c;
  if (root <= 0.0) discard;
  root = sqrt(root);
  float first = (-b + root) / a;
  float second = (-b - root) / a;
  float t0 = 0.0;
  float t1 = 1e4;
  if (a < 0.0) { t0 = max(t0, first); t1 = second; }
  else if (rd > 0.0) t0 = max(t0, first);
  else t1 = second;

  // Cut it at the lamp, at the end of its reach and at the road.
  float safe = abs(rd) < 1e-5 ? 1e-5 : rd;
  float start = -od / safe;
  float end = (reach - od) / safe;
  t0 = max(t0, min(start, end));
  t1 = min(t1, max(start, end));
  float road = -cameraPosition.z / (abs(r.z) < 1e-5 ? 1e-5 : r.z);
  if (cameraPosition.z < 0.0) t0 = max(t0, road);
  else if (r.z < 0.0) t1 = min(t1, road);
  if (t1 <= t0) discard;

  // The inside of the cone is what gets drawn, so that it survives the camera entering it,
  // but it is depth tested where the ray enters: cars inside a shaft are lit by it.
  vec4 entry = projectionMatrix * (viewMatrix * vec4(cameraPosition + r * t0, 1.0));
  gl_FragDepth = entry.w > 0.0 ? clamp(entry.z / entry.w * 0.5 + 0.5, 0.0, 1.0) : 0.0;

  // Integral of 1 / (distance^2 + core^2) along the chord. A headlight is focused, so its
  // light falls off later than that of a lamp.
  bool lamp = vAim.z < -0.5; // only street lamps point down
  float core = (lamp ? 0.05 : 0.22) * reach;
  float nearest = -dot(o, r);
  float h = sqrt(max(dot(o, o) - nearest * nearest, 0.0) + core * core);
  float light = (atan((t1 - nearest) / h) - atan((t0 - nearest) / h)) * core / h;

  vec3 middle = o + r * 0.5 * (t0 + t1);
  float along = dot(middle, vAim.xyz);
  float off = (dot(middle, middle) - along * along) / max(along * along * vAim.w * vAim.w, 1e-6);
  float edge = clamp(1.0 - off, 0.0, 1.0);
  light *= edge * edge * pow(clamp(1.0 - along / reach, 0.0, 1.0), 1.2);
  // Down the axis the chord is the whole shaft and would white out the view.
  light *= 1.0 - 0.85 * pow(abs(rd), 30.0);
  light *= exp(-0.006 * t0);

  vec3 color = lamp ? vec3(1.0, 0.72, 0.42) * 0.55 : vec3(0.8, 0.9, 1.0) * 3.2;
  gl_FragColor = vec4(color * light * strength, 0.0);
}
`;

const POOL_VERTEX = /* glsl */ `
attribute vec4 pool;  // xy, heading vector; a zero heading marks a street lamp
attribute vec2 extent; // length (or lamp height), half width of the vehicle
flat varying vec3 vShape;
varying vec2 vPlace;

void main() {
  bool lamp = dot(pool.zw, pool.zw) < 0.5;
  vShape = vec3(extent, lamp ? 1.0 : 0.0);
  vec2 along = lamp ? vec2(1.0, 0.0) : pool.zw;
  // Metres ahead of and beside the light.
  vPlace = lamp
    ? position.xy * extent.x * 1.7
    : vec2((position.x * 0.5 + 0.5) * extent.x, position.y * (extent.y + extent.x * 0.22));
  vec2 ground = pool.xy + along * vPlace.x + vec2(-along.y, along.x) * vPlace.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(ground, 0.03, 1.0);
}
`;

const POOL_FRAGMENT = /* glsl */ `
flat varying vec3 vShape;
varying vec2 vPlace;

void main() {
  vec3 color;
  if (vShape.z > 0.5) {
    // Inverse square and two cosines, from a lamp vShape.x metres up.
    float q = dot(vPlace, vPlace) / (vShape.x * vShape.x);
    float rim = clamp(1.0 - q / 2.89, 0.0, 1.0);
    color = vec3(1.0, 0.72, 0.42) * 0.12 * rim * rim / ((1.0 + q) * (1.0 + q));
  } else {
    float x = vPlace.x / vShape.x;
    float side = vPlace.y / (vShape.y + vPlace.x * 0.2);
    float beam = smoothstep(0.02, 0.16, x) * pow(1.0 - x, 2.0) * exp(-2.5 * side * side);
    color = vec3(0.85, 0.93, 1.0) * 0.22 * beam * (1.0 - smoothstep(0.8, 1.0, abs(side) * 0.7));
  }
  gl_FragColor = vec4(color, 0.0);
}
`;

/** An open cone along +z with unit radius at z = 1, closed at the wide end, facing inwards. */
function coneGeometry(): THREE.InstancedBufferGeometry {
  const position = [0, 0, 0, 0, 0, 1];
  const index: number[] = [];
  const radius = 1 / Math.cos(Math.PI / SIDES); // the flat sides must enclose the round cone
  for (let i = 0; i < SIDES; i++) {
    const angle = (i / SIDES) * 2 * Math.PI;
    position.push(Math.cos(angle) * radius, Math.sin(angle) * radius, 1);
    const a = i + 2;
    const b = ((i + 1) % SIDES) + 2;
    index.push(0, a, b, 1, b, a);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

function instanced(geometry: THREE.InstancedBufferGeometry, name: string, size: number) {
  const attribute = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * size), size);
  attribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute(name, attribute);
  return attribute;
}

export class LightBeams {
  readonly group = new THREE.Group();
  private readonly cones = coneGeometry();
  private readonly pools = new THREE.InstancedBufferGeometry();
  private readonly strength = { value: 1 };
  private readonly apex = instanced(this.cones, "apex", 4);
  private readonly aim = instanced(this.cones, "aim", 4);
  private readonly pool = instanced(this.pools, "pool", 4);
  private readonly extent = instanced(this.pools, "extent", 2);
  private readonly materials: THREE.ShaderMaterial[];
  private coneCount = 0;
  private poolCount = 0;

  constructor() {
    this.pools.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    this.pools.setIndex([0, 1, 2, 0, 2, 3]);

    const additive = {
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true, // light adds colour and leaves the picture's alpha alone
      transparent: true,
      depthWrite: false,
    };
    this.materials = [
      new THREE.ShaderMaterial({
        ...additive,
        vertexShader: POOL_VERTEX,
        fragmentShader: POOL_FRAGMENT,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      new THREE.ShaderMaterial({
        ...additive,
        vertexShader: CONE_VERTEX,
        fragmentShader: CONE_FRAGMENT,
        uniforms: { strength: this.strength },
      }),
    ];
    [this.pools, this.cones].forEach((geometry, i) => {
      const mesh = new THREE.Mesh(geometry, this.materials[i]);
      mesh.frustumCulled = false;
      mesh.renderOrder = 10 + i; // over the road paint and the zones drawn on it
      this.group.add(mesh);
    });
    this.end();
  }

  /** Forget last frame's lights. Follow with `headlights` and `lamp` calls, then `end`. */
  begin(): void {
    this.coneCount = 0;
    this.poolCount = 0;
  }

  /** Both headlights of a vehicle centred on (x, y). */
  headlights(x: number, y: number, heading: number, length: number, width: number): void {
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const { height, reach, slope, spread } = HEADLIGHT;
    const flat = Math.sqrt(1 - slope * slope);
    const nose = length / 2 - 0.1;
    for (let side = -1; side <= 1; side += 2) {
      const out = side * 0.36 * width;
      this.cone(x + cos * nose - sin * out, y + sin * nose + cos * out, height, reach);
      this.aim.setXYZW(this.coneCount - 1, cos * flat, sin * flat, slope, spread);
    }
    if (this.poolCount === CAPACITY) return;
    this.pool.setXYZW(this.poolCount, x + cos * nose, y + sin * nose, cos, sin);
    this.extent.setXY(this.poolCount++, reach, width / 2);
  }

  /** A street lamp at (x, y, z) shining straight down over `reach` metres. */
  lamp(x: number, y: number, z: number, reach: number): void {
    this.cone(x, y, z, reach);
    this.aim.setXYZW(this.coneCount - 1, 0, 0, -1, LAMP_SPREAD);
    if (this.poolCount === CAPACITY) return;
    this.pool.setXYZW(this.poolCount, x, y, 0, 0);
    this.extent.setXY(this.poolCount++, z, 0);
  }

  private cone(x: number, y: number, z: number, reach: number): void {
    // Past capacity the last cone is overwritten rather than the buffer overrun.
    if (this.coneCount < CAPACITY) this.coneCount++;
    this.apex.setXYZW(this.coneCount - 1, x, y, z, reach);
  }

  end(): void {
    this.cones.instanceCount = this.coneCount;
    this.pools.instanceCount = this.poolCount;
    this.apex.needsUpdate = true;
    this.aim.needsUpdate = true;
    this.pool.needsUpdate = true;
    this.extent.needsUpdate = true;
  }

  /** Haze in the air: 1 is a clear night, about 2 rain, 3 fog, 0 hides the shafts. */
  setStrength(v: number): void {
    this.strength.value = v;
    this.group.children[1].visible = v > 0;
  }

  dispose(): void {
    this.cones.dispose();
    this.pools.dispose();
    for (const material of this.materials) material.dispose();
  }
}
