import type { Part, Section, Vec2, Vec3, Vehicle } from "../kit.ts";

const AXLES = [1.52, -1.37] as const;
const WHEEL = 0.36;
const ARCH = 0.425;
const SILL = 0.27;

/** Piecewise-linear lookup in a table sorted by its first column. */
const at = (table: readonly Vec2[], x: number): number => {
  const i = table.findIndex(([key]) => key >= x);
  if (i === 0) return table[0][1];
  if (i < 0) return table[table.length - 1][1];
  const [[x0, v0], [x1, v1]] = [table[i - 1], table[i]];
  return v0 + ((v1 - v0) * (x - x0)) / (x1 - x0);
};

/** Half width of the body along the car. */
const HALF: readonly Vec2[] = [
  [-2.395, 0.7], [-2.33, 0.8], [-2.27, 0.85], [-2.0, 0.915], [-1.37, 0.957], [-0.7, 0.945],
  [0.6, 0.94], [1.52, 0.95], [1.95, 0.905], [2.18, 0.82], [2.32, 0.68], [2.395, 0.46],
];
/** Bumper, tailgate, beltline, bonnet, nose. */
const DECK: readonly Vec2[] = [
  [-2.395, 0.7], [-2.33, 0.76], [-2.27, 1.08], [-2.0, 1.1], [-1.37, 1.07], [0.6, 1.02],
  [1.15, 1.0], [1.52, 0.955], [1.95, 0.86], [2.18, 0.785], [2.32, 0.725], [2.395, 0.67],
];

const ring = (x: number): Vec2[] => {
  const [half, deck] = [at(HALF, x), at(DECK, x)];
  const reach = Math.min(...AXLES.map((axle) => Math.abs(x - axle)));
  const arch = reach < ARCH ? WHEEL + Math.sqrt(ARCH ** 2 - reach ** 2) : 0;
  const bumper = Math.abs(x) > 2.3 ? 0.06 : 0;
  const sill = Math.max(SILL + bumper, arch);
  return [
    [half * 0.95, sill],
    [half * 0.99, Math.max(0.36, sill + 0.015)],
    [half, Math.max(0.56, sill + 0.03)],
    [half * 0.975, deck - 0.09],
    [half * 0.93, deck - 0.03],
    [half * 0.82, deck],
    [half * 0.4, deck + 0.018],
  ];
};

/** Where the flank is at a given height, for laying lamps and seams on it. */
const flank = (x: number, z: number): number => {
  const byHeight = ring(x).slice(0, 5).map(([y, height]): Vec2 => [height, y]);
  return at(byHeight, z);
};

/** Cabin stations: x, base height, half width at the base, roof edge half width, roof edge height. */
const CABIN = [
  [1.22, 0.97, 0.8, 0.77, 0.99],
  [0.7, 0.98, 0.87, 0.69, 1.27],
  [0.2, 0.99, 0.88, 0.62, 1.505],
  [-0.35, 1.0, 0.885, 0.6, 1.585],
  [-0.95, 1.02, 0.885, 0.6, 1.572],
  [-1.45, 1.04, 0.87, 0.6, 1.495],
  [-1.85, 1.05, 0.84, 0.62, 1.36],
  [-2.24, 1.06, 0.77, 0.68, 1.13],
] as const;
/** How far up the side glass the painted frame starts; zero is a solid rear pillar. */
const FRAME = [0.1, 0.8, 0.87, 0.89, 0.87, 0.75, 0, 0] as const;

export const teslaModelY: Vehicle = {
  id: "tesla-modely",
  brand: "Tesla",
  name: "Model Y (Juniper)",
  kind: "suv",
  size: [4.79, 1.92, 1.625],
  paints: [0xf2f3f4, 0x17181b, 0x5b6067, 0x1f3a68, 0x9c1a24],
  build(kit) {
    const arches = AXLES.flatMap((axle) =>
      [-1, -0.92, -0.7, -0.38, 0, 0.38, 0.7, 0.92, 1].map((k) => axle + k * ARCH),
    );
    const stations = [...HALF.map(([x]) => x), 1.15, ...arches]
      .filter((x, i, all) => all.indexOf(x) === i)
      .sort((a, b) => a - b);
    kit.loft("paint", stations.map((x) => ({ x, ring: ring(x) })));
    // Dark core: floor and the inside of the wheel wells.
    kit.box("trim", [4.1, 1.38, 0.5], [0, 0, 0.42]);
    kit.boxes("trim", [1.98, 0.12, 0.13], [0.075, 0.865, 0.245]);

    // The roof is one sheet of glass from bonnet to tailgate.
    kit.loft(
      "glass",
      [...CABIN].reverse().map(([x, z0, base, top, z1]): Section => {
        const crown = Math.min(0.04, (z1 - z0) * 0.12);
        return { x, ring: [[base, z0], [top, z1], [top * 0.55, z1 + crown]] };
      }),
    );
    const frame = CABIN.map(([x, z0, base, top, z1], i): [Vec3, Vec3, Vec3] => [
      [x, base + (top - base) * FRAME[i] + 0.012, z0 + (z1 - z0) * FRAME[i]],
      [x, top + 0.012, z1 + 0.012],
      [x, top - 0.06, z1 + 0.018],
    ]);
    for (let i = 1; i < frame.length; i++) {
      const [a, b] = [frame[i - 1], frame[i]];
      kit.panels("paint", [a[0], b[0], b[1], a[1]]);
      kit.panels("paint", [a[1], b[1], b[2], a[2]]);
    }

    /** Strip that follows the bodywork round a corner; `xs` runs from the middle outwards. */
    const wrap = (part: Part, xs: readonly number[], z0: number, z1: number, out = 0.012) => {
      const lift = Math.sign(xs[0]) * out;
      const edge = xs.map((x): [Vec3, Vec3] => [
        [x + lift, flank(x, z0) + out, z0],
        [x + lift, flank(x, z1) + out, z1],
      ]);
      for (let i = 1; i < edge.length; i++) {
        kit.panels(part, [edge[i - 1][0], edge[i][0], edge[i][1], edge[i - 1][1]]);
      }
      const [low, high] = edge[0];
      kit.panel(part, [low, high, [high[0], -high[1], z1], [low[0], -low[1], z0]]);
    };

    // Nose: thin light bar over a closed face, the real lamps in dark pockets below it.
    // The dark gap around the bar keeps it readable on a white car.
    wrap("trim", [2.395, 2.32, 2.18, 2.0], 0.575, 0.65);
    wrap("head", [2.395, 2.32, 2.18, 2.03], 0.592, 0.633, 0.024);
    kit.panels("trim", [
      [2.345, 0.665, 0.42], [2.2, 0.835, 0.42], [2.2, 0.835, 0.55], [2.345, 0.665, 0.55],
    ]);
    kit.panels("head", [
      [2.35, 0.685, 0.47], [2.23, 0.825, 0.47], [2.23, 0.825, 0.525], [2.35, 0.685, 0.525],
    ]);
    kit.box("trim", [0.1, 1.16, 0.11], [2.36, 0, 0.375]);
    kit.box("trim", [0.3, 1.3, 0.1], [2.18, 0, 0.27]);

    // Tail: full-width bar under the ducktail, dark lower bumper.
    wrap("tail", [-2.31, -2.27, -2.12, -2.0], 0.925, 0.978);
    kit.box("trim", [0.05, 1.5, 0.05], [-2.3, 0, 0.89]);
    kit.loft("paint", [
      { x: -2.37, ring: [[0.66, 1.105], [0.64, 1.135]] },
      { x: -2.27, ring: [[0.79, 1.06], [0.75, 1.125]] },
      { x: -2.08, ring: [[0.8, 1.06], [0.74, 1.11]] },
    ]);
    kit.box("trim", [0.12, 1.3, 0.17], [-2.345, 0, 0.375]);
    kit.box("trim", [0.3, 1.3, 0.1], [-2.18, 0, 0.27]);
    kit.box("white", [0.04, 0.52, 0.11], [-2.395, 0, 0.6]);

    // Door gaps and flush handles.
    for (const x of [0.98, -0.12, -0.9]) {
      const line = [0.34, 0.56, at(DECK, x) - 0.09, at(DECK, x) - 0.03];
      for (let i = 1; i < line.length; i++) {
        const [z0, z1] = [line[i - 1], line[i]];
        const [y0, y1] = [flank(x, z0) + 0.01, flank(x, z1) + 0.01];
        kit.panels("trim", [[x, y0, z0], [x - 0.012, y0, z0], [x - 0.012, y1, z1], [x, y1, z1]]);
      }
    }
    for (const x of [0.03, -0.75]) kit.boxes("trim", [0.2, 0.02, 0.022], [x, 0.935, 0.86]);
    kit.boxes("paint", [0.15, 0.2, 0.12], [0.72, 1.0, 1.1]);
    kit.wheels(AXLES, 0.84, WHEEL);
  },
};
