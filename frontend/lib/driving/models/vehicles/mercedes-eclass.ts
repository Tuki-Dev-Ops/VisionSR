import type { Kit, Part, Section, Vec2, Vec3, Vehicle } from "../kit.ts";

const AXLES = [1.615, -1.346] as const;

/** Straight lines through `table`, whose first column rises. */
const along = (table: readonly Vec2[], at: number): number => {
  const next = table.findIndex(([key]) => key >= at);
  if (next === 0) return table[0][1];
  if (next < 0) return table[table.length - 1][1];
  const [[a, from], [b, to]] = [table[next - 1], table[next]];
  return from + ((to - from) * (at - a)) / (b - a);
};

/** Bumpers seen from above: distance from the centre line, then how far out they reach. */
const NOSE: readonly Vec2[] = [
  [0, 2.42], [0.4, 2.405], [0.62, 2.35], [0.76, 2.26], [0.86, 2.12], [0.92, 1.95],
];
const STERN: readonly Vec2[] = [
  [0, 2.43], [0.45, 2.42], [0.68, 2.375], [0.8, 2.29], [0.88, 2.14], [0.92, 1.95],
];
const nose = (y: number, z: number, out: number): Vec3 => [
  along(NOSE, Math.abs(y)) - 0.8 * Math.max(0, z - 0.5) ** 2 + out, y, z,
];
const stern = (y: number, z: number, out: number): Vec3 => [
  -along(STERN, Math.abs(y)) + 0.1 * Math.max(0, z - 0.7) - out, y, z,
];

/** A raised piece that follows a bumper. Each slice is y, lower edge, upper edge. */
const strip = (
  kit: Kit, part: Part, face: typeof nose, slices: readonly Vec3[], out: number, depth = 0.07,
): void => {
  const front: Vec3[][] = slices.map(([y, low, high]) => [face(y, low, out), face(y, high, out)]);
  const back: Vec3[][] = slices.map(([y, low, high]) => [
    face(y, low, out - depth), face(y, high, out - depth),
  ]);
  for (let i = 1; i < slices.length; i++) {
    const [f, g, b, c] = [front[i - 1], front[i], back[i - 1], back[i]];
    kit.panel(part, [f[0], g[0], g[1], f[1]]);
    kit.panel(part, [f[1], g[1], c[1], b[1]]);
    kit.panel(part, [b[0], c[0], g[0], f[0]]);
  }
  for (const i of [0, slices.length - 1]) {
    kit.panel(part, [front[i][0], front[i][1], back[i][1], back[i][0]]);
  }
};
const both = (slices: readonly Vec3[]): Vec3[][] => [
  [...slices], slices.map(([y, low, high]): Vec3 => [-y, low, high]),
];
/** Slices given from the centre outwards, completed to the full width. */
const across = (slices: readonly Vec3[]): Vec3[] => [
  ...[...slices].reverse().map(([y, low, high]): Vec3 => [-y, low, high]), ...slices,
];

/** Height of the shoulder, tail to nose. */
const DECK: readonly Vec2[] = [
  [-2.42, 0.98], [-2.29, 1.03], [-1.9, 1.04], [-1.2, 1.015], [0, 0.98], [1.1, 0.945],
  [1.7, 0.885], [1.95, 0.85], [2.12, 0.82], [2.26, 0.785], [2.35, 0.75], [2.405, 0.7],
];

const body = (x: number, half: number, low: number): Section => {
  const deck = along(DECK, x);
  return {
    x,
    ring: [
      [half * 0.94, low],
      [half * 0.985, low + 0.04],
      [half, Math.max(0.62, low + 0.07)],
      [half * 0.975, deck - 0.09],
      [half * 0.92, deck - 0.03],
      [half * 0.78, deck],
      [half * 0.4, deck + 0.022],
    ],
  };
};

const arch = (axle: number): Section[] =>
  [[-0.4, 0.2], [-0.385, 0.45], [-0.28, 0.63], [-0.1, 0.72], [0.1, 0.72], [0.28, 0.63],
    [0.385, 0.45], [0.4, 0.2]].map(([dx, low]) => body(axle + dx, 0.94, low));

/** Greenhouse, tail to windscreen: x, half width at the foot, half width on top, top. */
const CABIN: readonly (readonly [number, number, number, number])[] = [
  [-1.93, 0.7, 0.68, 1.05],
  [-1.6, 0.8, 0.665, 1.2],
  [-1.2, 0.835, 0.63, 1.355],
  [-0.9, 0.845, 0.61, 1.418],
  [-0.4, 0.855, 0.61, 1.455],
  [0, 0.855, 0.61, 1.45],
  [0.32, 0.85, 0.61, 1.405],
  [0.75, 0.835, 0.67, 1.19],
  [1.16, 0.79, 0.74, 0.96],
];
/** A point on the side glass; `up` is 0 at the foot and 1 at the roof. */
const side = (x: number, up: number, out = 0.012): Vec3 => {
  const column = (k: 1 | 2 | 3) => along(CABIN.map((row): Vec2 => [row[0], row[k]]), x);
  const foot = along(DECK, x) - 0.03;
  return [x, column(1) + (column(2) - column(1)) * up + out, foot + (column(3) - foot) * up];
};

export const mercedesEclass: Vehicle = {
  id: "mercedes-eclass",
  brand: "Mercedes-Benz",
  name: "E-Class (W214)",
  kind: "sedan",
  size: [4.95, 1.88, 1.475],
  paints: [0xf2f3f4, 0x121417, 0x9a9fa6, 0x4a4f57, 0x1f2c44],
  build(kit) {
    kit.loft("paint", [
      body(-2.42, 0.45, 0.4),
      body(-2.375, 0.68, 0.33),
      body(-2.29, 0.8, 0.28),
      body(-2.14, 0.88, 0.25),
      body(-1.95, 0.92, 0.22),
      ...arch(AXLES[1]),
      body(0, 0.93, 0.19),
      ...arch(AXLES[0]),
      body(2.12, 0.86, 0.22),
      body(2.26, 0.76, 0.23),
      body(2.35, 0.62, 0.24),
      body(2.405, 0.4, 0.25),
    ]);
    // Fills the space between the wheel arches.
    kit.box("trim", [4.1, 1.3, 0.5], [0, 0, 0.51]);

    kit.loft("glass", CABIN.map(([x, foot, top, z]): Section => ({
      x, ring: [[foot, along(DECK, x) - 0.03], [top, z], [top * 0.6, z + 0.012]],
    })));
    kit.loft("paint", [
      [-1.12, 1.375], [-0.9, 1.418], [-0.4, 1.455], [0, 1.45], [0.27, 1.413],
    ].map(([x, z]): Section => ({
      x, ring: [[0.64, z - 0.035], [0.628, z - 0.005], [0.57, z + 0.016], [0.36, z + 0.02]],
    })));
    // Windscreen and rear pillars, then the dark centre pillar.
    for (const pillar of [
      [[0.25, 0.9], [0.32, 0.88], [0.75, 0.72], [1.14, 0]],
      [[-1.92, 0], [-1.6, 0], [-1.4, 0], [-1.2, 0.55], [-0.9, 0.9]],
    ]) {
      for (let i = 1; i < pillar.length; i++) {
        const [[a, low], [b, next]] = [pillar[i - 1], pillar[i]];
        kit.panels("paint", [side(a, low), side(b, next), side(b, 1), side(a, 1)]);
      }
    }
    kit.panels("trim", [side(-0.3, 0), side(-0.2, 0), side(-0.23, 0.92), side(-0.3, 0.92)]);
    // Bright line under the windows.
    for (const [from, to] of [[-1.36, -0.4], [-0.4, 0.4], [0.4, 1.0]]) {
      kit.panels("chrome", [
        side(from, 0.02, 0.022), side(to, 0.02, 0.022), side(to, 0.1, 0.022), side(from, 0.1, 0.022),
      ]);
    }
    // Door gaps and handles.
    for (const x of [-0.78, -0.25, 0.86]) {
      const low = x < -0.7 ? 0.62 : 0.3;
      kit.panels("trim", [
        [x, 0.945, low], [x + 0.014, 0.945, low], [x + 0.014, 0.945, 0.66],
        [x + 0.014, 0.928, 0.87], [x, 0.928, 0.87], [x, 0.945, 0.66],
      ]);
    }
    kit.boxes("chrome", [0.2, 0.02, 0.022], [-0.6, 0.922, 0.85]);
    kit.boxes("chrome", [0.2, 0.02, 0.022], [0.05, 0.922, 0.83]);
    kit.boxes("trim", [2.0, 0.05, 0.07], [0.13, 0.9, 0.2]);
    kit.boxes("paint", [0.13, 0.2, 0.12], [0.78, 0.97, 1.04]);
    kit.boxes("trim", [0.1, 0.12, 0.04], [0.78, 0.9, 0.965]);

    // Gloss black mask from lamp to lamp, with the rounded grille standing out of it.
    strip(kit, "glass", nose, across([[0.3, 0.37, 0.765], [0.5, 0.39, 0.76], [0.6, 0.5, 0.75]]), 0.016);
    strip(kit, "chrome", nose, across([
      [0.2, 0.395, 0.752], [0.36, 0.405, 0.748], [0.45, 0.44, 0.735], [0.5, 0.51, 0.7], [0.515, 0.58, 0.64],
    ]), 0.03);
    strip(kit, "trim", nose, across([
      [0.2, 0.417, 0.73], [0.35, 0.427, 0.727], [0.43, 0.458, 0.712], [0.475, 0.52, 0.685], [0.488, 0.58, 0.64],
    ]), 0.042);
    for (let row = 0; row < 5; row++) {
      for (let k = 0; k < 9 - (row % 2); k++) {
        const y = (k - (8 - (row % 2)) / 2) * 0.1;
        const z = 0.465 + row * 0.053;
        if (Math.abs(y) > 0.36 && row === 0) continue;
        kit.panel("chrome", [
          nose(y - 0.018, z, 0.052), nose(y, z - 0.014, 0.052),
          nose(y + 0.018, z, 0.052), nose(y, z + 0.014, 0.052),
        ]);
      }
    }
    // Lamps: the lower edge rises and falls twice.
    const lens: Vec3[] = [
      [0.57, 0.63, 0.735], [0.61, 0.585, 0.747], [0.655, 0.573, 0.757], [0.7, 0.618, 0.763],
      [0.75, 0.583, 0.765], [0.8, 0.59, 0.763], [0.85, 0.645, 0.757], [0.885, 0.7, 0.75],
    ];
    const housing = lens.map(([y, low, high]): Vec3 => [y, low - 0.022, high + 0.01]);
    for (const lamp of both(housing)) strip(kit, "glass", nose, lamp, 0.018);
    for (const lamp of both(lens)) strip(kit, "head", nose, lamp, 0.032);
    for (const [from, to] of [[0.6, 0.675], [0.725, 0.8]]) {
      for (const eye of both([[from, 0.622, 0.69], [to, 0.622, 0.69]])) {
        strip(kit, "glass", nose, eye, 0.042, 0.03);
      }
    }
    // Lower bumper.
    strip(kit, "trim", nose, across([[0.4, 0.25, 0.345], [0.56, 0.25, 0.335]]), 0.015);
    strip(kit, "chrome", nose, across([[0.4, 0.225, 0.243], [0.62, 0.225, 0.243], [0.76, 0.23, 0.248]]), 0.025);
    for (const intake of both([[0.64, 0.29, 0.44], [0.76, 0.28, 0.47], [0.84, 0.3, 0.46]])) {
      strip(kit, "trim", nose, intake, 0.015);
    }

    // Two-piece tail lamps: one half on the boot lid, one on the wing.
    for (const lamp of both([[0.34, 0.835, 0.9], [0.5, 0.79, 0.915], [0.628, 0.775, 0.925]])) {
      strip(kit, "tail", stern, lamp, 0.03);
    }
    for (const lamp of both([
      [0.655, 0.773, 0.926], [0.76, 0.765, 0.935], [0.85, 0.78, 0.94], [0.9, 0.82, 0.94],
    ])) strip(kit, "tail", stern, lamp, 0.03);
    strip(kit, "chrome", stern, across([[0.45, 0.925, 0.943], [0.63, 0.935, 0.95]]), 0.025);
    strip(kit, "trim", stern, across([[0.29, 0.635, 0.785]]), 0.012);
    strip(kit, "white", stern, across([[0.26, 0.655, 0.765]]), 0.024);
    strip(kit, "trim", stern, across([[0.45, 0.27, 0.42], [0.68, 0.27, 0.42], [0.78, 0.29, 0.4]]), 0.02);
    strip(kit, "chrome", stern, across([[0.45, 0.3, 0.32], [0.66, 0.3, 0.32]]), 0.035);
    kit.wheels(AXLES, 0.8, 0.345, 0.24);
  },
};
