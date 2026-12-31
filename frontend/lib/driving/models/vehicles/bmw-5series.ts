import type { Section, Vec2, Vec3, Vehicle } from "../kit.ts";

/** Linear interpolation in a table whose first column descends or ascends. */
const sample = (table: readonly (readonly number[])[], x: number): number[] => {
  const rows = [...table].sort((a, b) => a[0] - b[0]);
  const i = Math.min(Math.max(rows.findIndex((row) => row[0] >= x), 1), rows.length - 1);
  const [a, b] = [rows[i - 1], rows[i]];
  const t = Math.min(Math.max((x - a[0]) / (b[0] - a[0]), 0), 1);
  return a.map((v, k) => v + (b[k] - v) * t);
};

/** x, half width, sill, belt, rise of the centre above the belt. */
const BODY = [
  [-2.51, 0.77, 0.4, 0.98, 0.01],
  [-2.46, 0.85, 0.32, 1.07, 0.02],
  [-2.28, 0.9, 0.27, 1.07, 0.03],
  [-1.9, 0.93, 0.22, 1.05, 0.03],
  [-1.355, 0.95, 0.2, 1.01, 0.03],
  [0, 0.945, 0.19, 0.97, 0.03],
  [1.0, 0.945, 0.19, 0.95, 0.04],
  [1.64, 0.945, 0.2, 0.9, 0.06],
  [2.05, 0.92, 0.21, 0.845, 0.065],
  [2.32, 0.85, 0.22, 0.79, 0.055],
  [2.44, 0.76, 0.24, 0.755, 0.045],
  [2.5, 0.62, 0.28, 0.725, 0.03],
];

const AXLES = [1.64, -1.355];
const WHEEL = 0.355;
/** Outline of a wheel arch: distance from the axle, height of the opening. */
const ARCH: readonly Vec2[] = [
  [-0.41, 0], [-0.385, 0.46], [-0.27, 0.645], [-0.1, 0.735],
  [0.1, 0.735], [0.27, 0.645], [0.385, 0.46], [0.41, 0],
];

const slice = (x: number, opening = 0): Section => {
  const [, half, sill, belt, crown] = sample(BODY, x);
  const low = Math.max(sill, opening);
  return {
    x,
    ring: [
      [half * 0.92, low],
      [half, low + 0.03],
      [half, Math.max(0.62, low + 0.04)],
      [half * 0.975, belt - 0.05],
      [half * 0.88, belt],
      [half * 0.4, belt + crown],
    ],
  };
};

/** x, half width at the belt, half width at the roof, foot, top. */
const CABIN = [
  [-1.92, 0.7, 0.66, 1.03, 1.075],
  [-1.6, 0.76, 0.63, 1.0, 1.23],
  [-1.12, 0.795, 0.6, 0.98, 1.415],
  [-0.65, 0.81, 0.61, 0.96, 1.475],
  [-0.15, 0.82, 0.62, 0.94, 1.49],
  [0.25, 0.82, 0.61, 0.93, 1.445],
  [1.12, 0.77, 0.7, 0.91, 0.965],
];

export const bmw5series: Vehicle = {
  id: "bmw-5series",
  brand: "BMW",
  name: "5 Series (G60)",
  kind: "sedan",
  size: [5.06, 1.9, 1.515],
  paints: [0xeef0f2, 0x15171a, 0x6d737b, 0x24364f],
  build(kit) {
    const arches = AXLES.flatMap((axle) => ARCH.map(([d, z]) => slice(axle + d, z)));
    const plain = BODY.filter(([x]) => AXLES.every((axle) => Math.abs(x - axle) > 0.42));
    kit.loft("paint", [...arches, ...plain.map(([x]) => slice(x))].sort((a, b) => a.x - b.x));
    // Closes the wheel wells, which would otherwise be a tunnel through the car.
    for (const x of AXLES) kit.box("trim", [0.84, 1.36, 0.55], [x, 0, 0.5]);

    kit.loft("glass", CABIN.map(([x, base, top, z0, z1]) => ({ x, ring: [[base, z0], [top, z1]] })));
    kit.loft("paint", [-1.17, -0.65, -0.15, 0.25].map((x) => {
      const [, , top, , z] = sample(CABIN, x);
      return { x, ring: [[top + 0.026, z - 0.035], [top + 0.006, z + 0.016], [0.3, z + 0.025]] };
    }));

    /** Point on the side glass, lifted clear of it. */
    const glass = (x: number, z: number): Vec3 => {
      const [, base, top, z0, z1] = sample(CABIN, x);
      return [x, base + ((top - base) * (z - z0)) / (z1 - z0) + 0.014, z];
    };
    // C-pillar, in convex pieces that meet at the Hofmeister kink: the window edge turns
    // forward below it.
    const kink = glass(-1.5, 1.14);
    kit.panels("paint", [kink, glass(-1.27, 1.0), glass(-1.6, 1.0), glass(-1.6, 1.09)]);
    kit.panels("paint", [glass(-1.6, 1.0), glass(-1.9, 1.05), glass(-1.6, 1.228)]);
    kit.panels("paint", [
      kink,
      glass(-1.6, 1.09),
      glass(-1.6, 1.228),
      glass(-1.12, 1.413),
      glass(-0.98, 1.4),
    ]);
    kit.panels("paint", [glass(1.1, 0.95), glass(0.25, 1.44), glass(0.17, 1.42), glass(0.96, 0.94)]);
    kit.panels("trim", [glass(-0.22, 0.98), glass(-0.12, 0.98), glass(-0.17, 1.46), glass(-0.25, 1.46)]);

    /** Point on the flank, lifted clear of it. */
    const flank = (x: number, z: number): Vec3 => {
      const [, half, , belt] = sample(BODY, x);
      const t = Math.max(0, (z - 0.62) / (belt - 0.67));
      return [x, half * (1 - 0.025 * t) + 0.011, z];
    };
    for (const x of [1.0, -0.14]) {
      kit.panels("trim", [flank(x, 0.3), flank(x + 0.014, 0.3), flank(x + 0.014, 0.62), flank(x, 0.62)]);
      kit.panels("trim", [flank(x, 0.62), flank(x + 0.014, 0.62), flank(x + 0.014, 0.9), flank(x, 0.9)]);
    }
    for (const x of [0.06, -1.0]) {
      kit.panels("trim", [flank(x, 0.79), flank(x + 0.2, 0.79), flank(x + 0.2, 0.815), flank(x, 0.815)]);
    }
    kit.panels("trim", [flank(1.2, 0.23), flank(1.2, 0.3), flank(-0.92, 0.3), flank(-0.92, 0.23)]);

    // Lamps are strips that follow the plan view of the nose or the tail: y along, x looked up.
    const NOSE = [[0, 2.5], [0.62, 2.5], [0.76, 2.44], [0.85, 2.32], [0.9, 2.12]];
    const TAIL = [[0, -2.51], [0.77, -2.51], [0.85, -2.46], [0.9, -2.28], [0.915, -2.09]];
    const strip = (
      part: "trim" | "head" | "tail",
      plan: number[][],
      lift: number,
      low: readonly Vec2[],
      high: readonly Vec2[],
    ) => {
      const point = ([y, z]: Vec2): Vec3 => [
        sample(plan, y)[1] + Math.sign(plan[0][1]) * lift, y + (y > 0.6 ? lift : 0), z,
      ];
      for (let i = 1; i < low.length; i++) {
        kit.panels(part, [point(low[i - 1]), point(low[i]), point(high[i]), point(high[i - 1])]);
      }
    };
    strip("trim", NOSE, 0.014,
      [[0.44, 0.565], [0.62, 0.56], [0.76, 0.565], [0.85, 0.6]],
      [[0.44, 0.665], [0.62, 0.675], [0.76, 0.69], [0.85, 0.7]]);
    for (const y of [0.5, 0.68]) {
      strip("head", NOSE, 0.028, [[y, 0.545], [y + 0.06, 0.545]], [[y + 0.03, 0.685], [y + 0.09, 0.685]]);
    }
    strip("trim", TAIL, 0.012,
      [[0.36, 0.83], [0.77, 0.81], [0.85, 0.81], [0.9, 0.85]],
      [[0.36, 0.925], [0.77, 0.94], [0.85, 0.95], [0.9, 0.955]]);
    strip("tail", TAIL, 0.024,
      [[0.34, 0.885], [0.77, 0.895], [0.85, 0.9], [0.9, 0.91]],
      [[0.34, 0.93], [0.77, 0.945], [0.85, 0.955], [0.9, 0.96]]);
    strip("tail", TAIL, 0.024, [[0.66, 0.805], [0.77, 0.805], [0.85, 0.81]], [[0.7, 0.895], [0.77, 0.895], [0.85, 0.9]]);

    // Kidneys: a bright frame, a dark opening on it, then the slats.
    const kidney = (grow: number, x: number): Vec3[] => [
      [x, 0.045 - grow, 0.5 - grow],
      [x, 0.09, 0.44 - grow],
      [x, 0.33, 0.45 - grow],
      [x, 0.4 + grow, 0.55],
      [x, 0.38 + grow, 0.68 + grow],
      [x, 0.09, 0.7 + grow],
      [x, 0.045 - grow, 0.67 + grow],
    ];
    kit.panels("chrome", kidney(0.022, 2.514));
    kit.panels("trim", kidney(0, 2.526));
    for (const y of [0.11, 0.18, 0.25, 0.32]) kit.boxes("grey", [0.012, 0.012, 0.22], [2.53, y, 0.57]);
    kit.box("trim", [0.05, 1.1, 0.13], [2.49, 0, 0.345]);
    kit.boxes("trim", [0.1, 0.05, 0.16], [2.44, 0.735, 0.4]);

    kit.box("white", [0.02, 0.5, 0.09], [2.52, 0, 0.345]);

    kit.box("trim", [0.06, 1.36, 0.15], [-2.495, 0, 0.455]);
    kit.boxes("trim", [0.04, 0.05, 0.16], [-2.5, 0.72, 0.6]);
    kit.box("trim", [0.02, 0.6, 0.17], [-2.51, 0, 0.73]);
    kit.box("white", [0.02, 0.52, 0.11], [-2.522, 0, 0.73]);

    kit.boxes("paint", [0.15, 0.2, 0.12], [0.76, 0.99, 1.05]);
    kit.boxes("trim", [0.1, 0.14, 0.04], [0.76, 0.88, 0.975]);
    kit.wheels(AXLES, 0.82, WHEEL);
    // Dark gaps between five spokes.
    for (const axle of AXLES) {
      for (let k = 0; k < 5; k++) {
        const rim = (radius: number, turn: number): Vec3 => {
          const angle = ((k + turn) * 2 * Math.PI) / 5;
          return [axle + radius * Math.sin(angle), 0.955, WHEEL + radius * Math.cos(angle)];
        };
        kit.panels("trim", [rim(0.085, 0), rim(0.205, -0.27), rim(0.205, 0.27)]);
      }
    }
  },
};
