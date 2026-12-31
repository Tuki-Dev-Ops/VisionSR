import type { Section, Vec2, Vec3, Vehicle } from "../kit.ts";

const AXLES = [1.49, -1.41] as const;
const WHEEL = 0.365;
const ARCH = 0.42;

/** x, half width, sill, deck: the plan and side view of the lower body, tail to nose. */
const PLAN: readonly (readonly [number, number, number, number])[] = [
  [-2.34, 0.74, 0.44, 1.03],
  [-2.27, 0.83, 0.34, 1.09],
  [-2.05, 0.905, 0.27, 1.09],
  [-1.4, 0.94, 0.22, 1.06],
  [-0.5, 0.925, 0.2, 1.0],
  [0.6, 0.925, 0.2, 1.0],
  [1.15, 0.93, 0.21, 0.99],
  [1.6, 0.93, 0.22, 0.92],
  [2.0, 0.89, 0.24, 0.83],
  [2.2, 0.8, 0.26, 0.76],
  [2.3, 0.68, 0.29, 0.7],
  [2.34, 0.56, 0.33, 0.65],
];

function plan(x: number): [half: number, sill: number, deck: number] {
  const i = Math.min(Math.max(PLAN.findIndex((row) => row[0] >= x), 1), PLAN.length - 1);
  const [a, b] = [PLAN[i - 1], PLAN[i]];
  const t = Math.min(Math.max((x - a[0]) / (b[0] - a[0]), 0), 1);
  const mix = (k: 1 | 2 | 3) => a[k] + (b[k] - a[k]) * t;
  return [mix(1), mix(2), mix(3)];
}

/** Outline of the body at x, with the wheel arches cut out of its lower edge. */
function outline(x: number): Vec2[] {
  const [half, sill, deck] = plan(x);
  let floor = sill;
  for (const axle of AXLES) {
    const d = Math.abs(x - axle);
    if (d <= ARCH) floor = Math.max(floor, WHEEL + Math.sqrt(ARCH * ARCH - d * d));
  }
  const at = (t: number) => sill + (deck - sill) * t;
  const ring: Vec2[] = [
    [half * 0.93, sill],
    [half * 0.98, at(0.16)],
    [half, at(0.45)],
    [half * 0.98, at(0.72)],
    [half * 0.92, at(0.95)],
    [half * 0.76, deck],
    [half * 0.4, deck + 0.018],
  ];
  // Squeezed upwards, never on top of each other: that would leave empty triangles.
  return ring.map(([y, z], k) => [y, Math.max(z, floor + k * 0.012)]);
}

/** A point just off the bodywork at x and height z. */
function skin(x: number, z: number, off = 0.012): Vec3 {
  const ring = outline(x);
  let y = ring[0][0];
  for (let k = 1; k < ring.length; k++) {
    const [a, b] = [ring[k - 1], ring[k]];
    if (z >= a[1]) y = a[0] + (b[0] - a[0]) * Math.min((z - a[1]) / (b[1] - a[1]), 1);
  }
  return [x + (Math.abs(x) > 1.95 ? Math.sign(x) * off : 0), y + off, z];
}

export const kiaEv6: Vehicle = {
  id: "kia-ev6",
  brand: "Kia",
  name: "EV6 (facelift)",
  kind: "suv",
  size: [4.695, 1.88, 1.55],
  paints: [0xeef0f1, 0x5d6268, 0x17191c, 0x23415f, 0x8c2024],
  build(kit) {
    const stations = [
      ...PLAN.map(([x]) => x).filter((x) => AXLES.every((axle) => Math.abs(x - axle) > ARCH + 0.02)),
      ...AXLES.flatMap((axle) =>
        [0, 0.2, 0.35, ARCH, ARCH + 0.004].flatMap((d) => (d ? [axle - d, axle + d] : [axle])),
      ),
    ].sort((a, b) => a - b);
    kit.loft("paint", stations.map((x) => ({ x, ring: outline(x) })));
    // Floor and wheel wells, seen through the arches.
    kit.box("trim", [3.8, 1.36, 0.58], [0.04, 0, 0.5]);

    /** Band wrapped over both flanks; each stop is x, lower z, upper z. */
    const band = (part: "trim" | "head" | "tail", stops: readonly Vec3[], off?: number) => {
      for (let i = 1; i < stops.length; i++) {
        const [a, b] = [stops[i - 1], stops[i]];
        kit.panels(part, [skin(a[0], a[1], off), skin(b[0], b[1], off), skin(b[0], b[2], off), skin(a[0], a[2], off)]);
      }
    };

    // Coupe-like cabin: fast windscreen, roof falling from the front seats to the tail.
    const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
      x,
      ring: [
        [base, z0],
        [top + (base - top) * 0.18, z0 + (z1 - z0) * 0.84],
        [top, z1],
      ],
    });
    kit.loft("glass", [
      cabin(-2.16, 0.66, 0.6, 1.04, 1.11),
      cabin(-1.65, 0.78, 0.58, 1.02, 1.37),
      cabin(-0.8, 0.83, 0.6, 0.98, 1.48),
      cabin(-0.05, 0.83, 0.6, 0.96, 1.525),
      cabin(0.4, 0.83, 0.59, 0.96, 1.48),
      cabin(1.28, 0.76, 0.66, 0.95, 0.995),
    ]);
    const roof = (x: number, half: number, z: number): Section => ({
      x,
      ring: [
        [half, z - 0.05],
        [half - 0.03, z - 0.01],
        [half * 0.6, z],
      ],
    });
    kit.loft("paint", [
      roof(-1.88, 0.61, 1.385),
      roof(-1.55, 0.645, 1.44),
      roof(-0.8, 0.665, 1.51),
      roof(-0.05, 0.665, 1.55),
      roof(0.42, 0.64, 1.5),
    ]);
    // Rear pillar sweeping into the haunch, and the windscreen pillar.
    kit.panels("paint", [
      [-1.22, 0.67, 1.43],
      [-1.78, 0.625, 1.36],
      [-2.16, 0.7, 1.08],
      [-1.5, 0.835, 1.04],
    ]);
    kit.panels("paint", [
      [0.42, 0.64, 1.47],
      [0.34, 0.67, 1.43],
      [1.16, 0.8, 0.98],
      [1.27, 0.765, 1.0],
    ]);
    
    // Black cladding: sills climbing into the rear arch, and a lip round each wheel.
    band("trim", [[-0.98, 0.23, 0.345], [-0.5, 0.21, 0.328], [0.6, 0.21, 0.328], [1.06, 0.22, 0.335]], 0.018);
    band("trim", [[-0.98, 0.345, 0.48], [-0.5, 0.328, 0.35]], 0.018);
    for (const axle of AXLES) {
      const lip = (radius: number, k: number): Vec3 => {
        const angle = (Math.PI * k) / 8;
        const x = axle + Math.cos(angle) * radius;
        const z = WHEEL + Math.sin(angle) * radius;
        return [x, plan(x)[0] + 0.014, z];
      };
      for (let k = 0; k < 8; k++) {
        kit.panels("trim", [lip(ARCH - 0.025, k), lip(ARCH - 0.025, k + 1), lip(ARCH + 0.045, k + 1), lip(ARCH + 0.045, k)]);
        const [a, b] = [lip(ARCH - 0.025, k), lip(ARCH - 0.025, k + 1)];
        kit.panels("trim", [a, b, [b[0], 0.66, b[2]], [a[0], 0.66, a[2]]]);
      }
    }
    // Shut lines.
    for (const x of [0.92, -0.3]) {
      const heights = [0.37, 0.56, 0.78, 0.95];
      for (let i = 1; i < heights.length; i++) band("trim", [[x, heights[i - 1], heights[i]], [x + 0.016, heights[i - 1], heights[i]]]);
    }

    // Star-map lamps: in along the bonnet edge, out to the corner, then a kink down the bumper.
    band("trim", [[1.98, 0.64, 0.77], [2.2, 0.5, 0.72], [2.3, 0.5, 0.67], [2.34, 0.52, 0.63]], 0.014);
    band("head", [[1.9, 0.765, 0.805], [2.2, 0.665, 0.72], [2.3, 0.61, 0.67], [2.34, 0.57, 0.63]], 0.03);
    kit.panels("head", [skin(2.08, 0.73, 0.03), skin(2.16, 0.7, 0.03), skin(2.29, 0.5, 0.03), skin(2.22, 0.47, 0.03)]);
    kit.panels("head", [skin(2.22, 0.47, 0.03), skin(2.29, 0.5, 0.03), skin(2.22, 0.34, 0.03), skin(2.17, 0.34, 0.03)]);
    // Low, wide intake; the nose above it stays closed.
    kit.box("trim", [0.05, 1.06, 0.15], [2.33, 0, 0.415]);
    kit.box("chrome", [0.05, 0.8, 0.025], [2.335, 0, 0.325]);
    kit.box("white", [0.02, 0.5, 0.11], [2.36, 0, 0.5]);

    // One lamp from arch to arch, climbing the haunches and crossing under the spoiler lip.
    band("tail", [[-1.84, 0.64, 0.67], [-2.0, 0.78, 0.83], [-2.16, 0.9, 0.96], [-2.27, 0.95, 1.01], [-2.34, 0.96, 1.02]], 0.018);
    kit.box("tail", [0.04, 1.42, 0.06], [-2.34, 0, 0.99]);
    kit.box("paint", [0.1, 1.44, 0.03], [-2.31, 0, 1.065]);
    kit.box("trim", [0.05, 1.36, 0.2], [-2.335, 0, 0.55]);
    kit.box("chrome", [0.05, 1.0, 0.03], [-2.34, 0, 0.47]);
    kit.box("white", [0.02, 0.5, 0.11], [-2.365, 0, 0.57]);

    kit.boxes("paint", [0.13, 0.2, 0.12], [0.86, 0.98, 1.05]);
    kit.boxes("trim", [0.08, 0.14, 0.04], [0.86, 0.88, 0.99]);
    kit.wheels(AXLES, 0.815, WHEEL, 0.24);
  },
};
