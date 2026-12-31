import type { Kit, Part, Section, Vec2, Vec3, Vehicle } from "../kit.ts";

const AXLES = [1.52, -1.355] as const;
const WHEEL = 0.334;
const ARCH = 0.372;

/** Row for a given x, blended from the rows (sorted by x, column 0) either side of it. */
const at = (rows: readonly (readonly number[])[], x: number): number[] => {
  const i = Math.max(1, rows.findIndex((row) => row[0] >= x));
  const [a, b] = [rows[i - 1], rows[i]];
  const t = (x - a[0]) / (b[0] - a[0]);
  return a.map((v, k) => v + (b[k] - v) * t);
};

/** x, half width, sill, shoulder, centre of the bonnet or boot lid. */
const BODY = [
  [-2.36, 0.64, 0.36, 0.71, 0.75],
  [-2.3, 0.79, 0.3, 0.99, 1.07],
  [-2.22, 0.845, 0.26, 1.015, 1.1],
  [-1.9, 0.9, 0.2, 1.005, 1.075],
  [-1.355, 0.925, 0.17, 0.98, 1.03],
  [0, 0.925, 0.17, 0.925, 0.97],
  [1.1, 0.92, 0.17, 0.865, 0.93],
  [1.52, 0.915, 0.17, 0.81, 0.875],
  [2.0, 0.86, 0.18, 0.71, 0.775],
  [2.2, 0.785, 0.2, 0.64, 0.7],
  [2.31, 0.68, 0.23, 0.555, 0.615],
  [2.36, 0.52, 0.28, 0.46, 0.5],
];

const body = (x: number): Section => {
  const [, half, sill, belt, crown] = at(BODY, x);
  const rise = belt - sill;
  const ring: Vec2[] = [
    [half * 0.84, sill],
    [half * 0.97, sill + 0.07],
    [half, sill + rise * 0.48],
    [half * 0.985, sill + rise * 0.76],
    [half * 0.95, belt - 0.03],
    [half * 0.87, belt],
    [half * 0.5, belt + (crown - belt) * 0.72],
    [half * 0.15, crown],
  ];
  const axle = AXLES.find((a) => Math.abs(x - a) <= ARCH);
  if (axle === undefined) return { x, ring };
  const arch = WHEEL + Math.sqrt(Math.max(0, ARCH ** 2 - (x - axle) ** 2));
  // The small step per point keeps the flattened faces from collapsing to zero area.
  return { x, ring: ring.map(([y, z], k) => [y, Math.max(z, arch + k * 0.002)]) };
};

/** x, then y and z of: window sill, window top, roof edge; then z of the roof centre. */
const CABIN = [
  [-2.0, 0.68, 0.96, 0.62, 0.98, 0.56, 1.0, 1.03],
  [-1.88, 0.73, 0.97, 0.63, 1.03, 0.57, 1.07, 1.105],
  [-1.55, 0.77, 0.97, 0.625, 1.15, 0.555, 1.2, 1.24],
  [-1.2, 0.785, 0.96, 0.605, 1.255, 0.53, 1.305, 1.345],
  [-0.85, 0.79, 0.94, 0.59, 1.325, 0.515, 1.37, 1.41],
  [-0.45, 0.79, 0.92, 0.585, 1.36, 0.51, 1.4, 1.438],
  [-0.1, 0.79, 0.91, 0.59, 1.35, 0.52, 1.395, 1.434],
  [0.25, 0.785, 0.89, 0.61, 1.285, 0.55, 1.33, 1.375],
  [0.6, 0.775, 0.87, 0.66, 1.15, 0.61, 1.19, 1.245],
  [1.0, 0.74, 0.85, 0.71, 0.95, 0.67, 0.985, 1.05],
  [1.28, 0.68, 0.82, 0.67, 0.84, 0.64, 0.86, 0.9],
];

const cabin = (x: number): Section => {
  const [, y0, z0, y1, z1, y2, z2, crown] = at(CABIN, x);
  return { x, ring: [[y0, z0], [y1, z1], [y2, z2], [y2 * 0.4, crown]] };
};

/** Point on a skin, `t` counted in ring points, lifted clear of it so overlays do not flicker. */
const on = (skin: (x: number) => Section, x: number, t: number, lift = 0.012): Vec3 => {
  const { ring } = skin(x);
  const k = Math.min(Math.floor(t), ring.length - 2);
  const [[y0, z0], [y1, z1]] = [ring[k], ring[k + 1]];
  const length = Math.hypot(y1 - y0, z1 - z0);
  return [
    x,
    y0 + (y1 - y0) * (t - k) + ((z1 - z0) / length) * lift,
    z0 + (z1 - z0) * (t - k) + ((y0 - y1) / length) * lift,
  ];
};

/** Band laid along a skin on both sides; each stop is x, lower t, upper t. */
const band = (
  kit: Kit,
  part: Part,
  skin: (x: number) => Section,
  stops: readonly Vec3[],
  lift = 0.012,
) => {
  for (let i = 1; i < stops.length; i++) {
    const [[xa, a0, a1], [xb, b0, b1]] = [stops[i - 1], stops[i]];
    kit.panels(part, [
      on(skin, xa, a0, lift),
      on(skin, xb, b0, lift),
      on(skin, xb, b1, lift),
      on(skin, xa, a1, lift),
    ]);
  }
};

export const teslaModel3: Vehicle = {
  id: "tesla-model3",
  brand: "Tesla",
  name: "Model 3 (Highland)",
  kind: "sedan",
  size: [4.72, 1.85, 1.44],
  paints: [0xf2f3f4, 0x15171a, 0x5a5f66, 0x1f3f7a, 0xa3151f],
  build(kit) {
    const arches = AXLES.flatMap((a) =>
      [-0.376, -0.37, -0.31, -0.18, 0, 0.18, 0.31, 0.37, 0.376].map((d) => a + d),
    );
    const stations = [...new Set([...BODY.map(([x]) => x), ...arches])].sort((a, b) => a - b);
    kit.loft("paint", stations.map(body));
    // Fills the wheel wells, which would otherwise be open from one side to the other.
    for (const x of AXLES) kit.box("trim", [0.74, 1.28, 0.5], [x, 0, 0.465]);

    kit.loft("glass", CABIN.map(([x]) => cabin(x)));
    // One painted arch from bonnet to boot is the only bodywork above the windows.
    band(kit, "paint", cabin, CABIN.slice(1).map(([x]) => [x, 1, 2]));
    band(kit, "paint", cabin, [[-1.88, 0, 1], [-1.55, 0, 1]], 0.03);
    kit.panels("paint", [on(cabin, -1.55, 0, 0.03), on(cabin, -1.2, 1), on(cabin, -1.55, 1, 0.03)]);

    // The dark housing keeps the slim lamps readable on a white car.
    band(kit, "trim", body, [
      [2.33, 3.6, 5.5],
      [2.2, 3.3, 5.35],
      [2.0, 3.6, 5.0],
      [1.8, 4.3, 4.5],
    ], 0.02);
    band(kit, "head", body, [
      [2.32, 4.4, 5.35],
      [2.2, 4.2, 5.15],
      [2.0, 4.1, 4.8],
      [1.88, 4.3, 4.5],
    ], 0.036);
    kit.box("trim", [0.06, 1.0, 0.07], [2.34, 0, 0.3]);
    kit.box("white", [0.03, 0.5, 0.1], [2.36, 0, 0.41]);

    // C-shaped tail lamps: an upright at the corner with two arms reaching inwards.
    kit.boxes("trim", [0.05, 0.32, 0.12], [-2.31, 0.57, 0.88]);
    kit.boxes("tail", [0.06, 0.36, 0.035], [-2.315, 0.57, 0.945]);
    kit.boxes("tail", [0.06, 0.28, 0.035], [-2.325, 0.6, 0.815]);
    kit.boxes("tail", [0.07, 0.06, 0.165], [-2.3, 0.75, 0.88]);
    kit.box("white", [0.03, 0.5, 0.11], [-2.36, 0, 0.66]);
    kit.box("trim", [0.08, 1.16, 0.13], [-2.33, 0, 0.4]);

    kit.boxes("trim", [0.06, 0.14, 0.04], [0.72, 0.84, 0.93]);
    kit.boxes("paint", [0.13, 0.2, 0.12], [0.72, 0.97, 0.99]);
    kit.wheels(AXLES, 0.785, WHEEL, 0.235);
  },
};
