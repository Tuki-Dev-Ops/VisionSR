import type { Section, Vec2, Vec3, Vehicle } from "../kit.ts";

const AXLES = [1.6, -1.355] as const;
const TYRE = 0.385;
const ARCH = 0.45;

/** Piecewise linear lookup; `points` ascend in x. */
const at = (points: readonly Vec2[], x: number): number => {
  const i = points.findIndex(([px]) => px >= x);
  if (i < 0) return points[points.length - 1][1];
  if (i === 0) return points[0][1];
  const [[x0, v0], [x1, v1]] = [points[i - 1], points[i]];
  return v0 + ((v1 - v0) * (x - x0)) / (x1 - x0);
};

/** Half width of the body: narrow nose and tail, broad haunches, a slight waist at the doors. */
const HALF: readonly Vec2[] = [
  [-2.47, 0.74], [-2.4, 0.87], [-2.22, 0.945], [-1.9, 0.975], [-1.36, 0.98], [-0.7, 0.96],
  [0.3, 0.955], [1.2, 0.97], [1.7, 0.97], [2.06, 0.95], [2.25, 0.9], [2.4, 0.8], [2.47, 0.64],
];
/** Height of the belt line and the bonnet edge. */
const DECK: readonly Vec2[] = [
  [-2.47, 1.05], [-2.4, 1.11], [-2.2, 1.12], [-1.36, 1.1], [0, 1.08], [1.1, 1.1],
  [1.6, 1.09], [2.06, 1.06], [2.3, 1.03], [2.42, 0.99], [2.47, 0.94],
];
const SILL: readonly Vec2[] = [[-2.47, 0.36], [-1.9, 0.26], [0, 0.24], [2.06, 0.24], [2.47, 0.28]];

/** Lower body slice; the underside follows the wheel arches, so they are real openings. */
const slice = (x: number): Section => {
  const [half, deck] = [at(HALF, x), at(DECK, x)];
  const reach = Math.min(...AXLES.map((axle) => Math.abs(x - axle)));
  const low = reach <= ARCH + 1e-6
    ? TYRE + Math.sqrt(Math.max(0, ARCH ** 2 - reach ** 2))
    : at(SILL, x);
  return {
    x,
    ring: [
      [half - 0.04, low],
      [half, Math.max(low + 0.025, 0.5)],
      [half, deck - 0.15],
      [half - 0.035, deck - 0.07],
      [half - 0.13, deck],
      [0.36, deck + 0.035],
    ],
  };
};

/** Cabin sections: x, half width at the belt, half width at the roof, roof height. */
const CABIN = [
  [-2.36, 0.78, 0.74, 1.13],
  [-1.97, 0.83, 0.63, 1.54],
  [-1.1, 0.86, 0.66, 1.63],
  [-0.3, 0.865, 0.68, 1.665],
  [0.25, 0.86, 0.67, 1.63],
  [1.12, 0.82, 0.76, 1.11],
] as const;
const BELT = 1.02;
const column = (k: 1 | 2 | 3, x: number) => at(CABIN.map((row): Vec2 => [row[0], row[k]]), x);
/** Point just outside the side glass. */
const onGlass = (x: number, z: number, lift = 0.014): Vec3 => {
  const [base, top, roof] = [column(1, x), column(2, x), column(3, x)];
  return [x, base + ((top - base) * (z - BELT)) / (roof - BELT) + lift, z];
};

export const genesisGv80: Vehicle = {
  id: "genesis-gv80",
  brand: "Genesis",
  name: "GV80",
  kind: "suv",
  size: [4.94, 1.975, 1.715],
  paints: [0xf0f0ee, 0x15171a, 0x6f757c, 0x2f4038],
  build(kit) {
    const arches = AXLES.flatMap((axle) =>
      [-0.455, -0.45, -0.39, -0.22, 0, 0.22, 0.39, 0.45, 0.455].map((d) => axle + d),
    );
    const stations = [-2.47, -2.4, -2.22, -1.9, 0.3, 2.25, 2.4, 2.47, ...arches];
    kit.loft("paint", stations.sort((a, b) => a - b).map(slice));
    // Closes the view through the arches from one side to the other.
    kit.box("trim", [4.3, 1.38, 0.58], [0, 0, 0.58]);

    kit.loft("glass", CABIN.map(([x, base, top, z]) => ({ x, ring: [[base, BELT], [top, z]] })));
    kit.loft("paint", [-2.16, -1.97, -1.1, -0.3, 0.25, 0.36].map((x) => {
      // The spoiler carries the roof line on past the top of the rear window.
      const z = x < -1.97 ? 1.515 : column(3, x);
      const top = x < -1.97 ? 0.6 : column(2, x);
      const thin = x < -1.97 ? 0.01 : 0.035;
      return { x, ring: [[top + 0.015, z - thin], [top - 0.02, z + 0.02], [0.3, z + 0.04]] };
    }));
    kit.panel("glass", [[0.2, 0.42, 1.69], [0.2, -0.42, 1.69], [-0.3, -0.42, 1.714], [-0.3, 0.42, 1.714]]);
    kit.panel("glass", [[-0.36, 0.42, 1.712], [-0.36, -0.42, 1.712], [-1.05, -0.42, 1.684], [-1.05, 0.42, 1.684]]);

    // Pillars.
    kit.panels("paint", [onGlass(1.08, 1.1), onGlass(0.98, 1.1), onGlass(0.22, 1.59), onGlass(0.27, 1.61)]);
    kit.panels("trim", [onGlass(0.03, 1.08), onGlass(-0.07, 1.08), onGlass(-0.13, 1.6), onGlass(-0.05, 1.6)]);
    kit.panels("trim", [onGlass(-1.0, 1.08), onGlass(-1.06, 1.08), onGlass(-1.0, 1.59), onGlass(-0.95, 1.59)]);
    kit.panels("paint", [onGlass(-1.76, 1.08), onGlass(-1.97, 1.08), onGlass(-1.97, 1.53), onGlass(-1.45, 1.575)]);
    kit.panels("paint", [onGlass(-1.97, 1.08), onGlass(-2.34, 1.09), onGlass(-2.32, 1.15), onGlass(-1.97, 1.53)]);
    // Bright line over the side windows, falling with the roof.
    const line = [0.2, -0.3, -1.1, -1.47];
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const z = (x: number) => column(3, x) - 0.045;
      kit.panels("chrome", [
        onGlass(a, z(a) - 0.022, 0.024), onGlass(b, z(b) - 0.022, 0.024),
        onGlass(b, z(b), 0.024), onGlass(a, z(a), 0.024),
      ]);
    }

    /** Band wrapped round the bodywork through the given x positions, `lift` proud of it. */
    const band = (part: "trim" | "head" | "tail" | "chrome", xs: readonly number[], z0: number, z1: number, lift: number) => {
      const p = (x: number): Vec2 => {
        const end = Math.max(0, Math.abs(x) - 2.06) / 0.41;
        return [x + Math.sign(x) * lift * end, at(HALF, x) + lift];
      };
      for (let i = 1; i < xs.length; i++) {
        const [a, b] = [p(xs[i - 1]), p(xs[i])];
        kit.panels(part, [[...a, z0], [...b, z0], [...b, z1], [...a, z1]]);
      }
    };
    // Two lines per corner, front and rear, are the Genesis signature.
    const nose = [2.1, 2.25, 2.4, 2.47];
    const rump = [-1.95, -2.22, -2.4, -2.47];
    for (const z of [0.7, 0.805]) {
      band("trim", nose, z - 0.014, z + 0.064, 0.01);
      band("head", nose, z, z + 0.05, 0.022);
      kit.boxes("head", [0.02, 0.1, 0.05], [2.484, 0.6, z + 0.025]);
    }
    for (const z of [0.79, 0.895]) {
      band("trim", rump, z - 0.012, z + 0.06, 0.01);
      band("tail", rump, z, z + 0.048, 0.022);
      kit.boxes("tail", [0.02, 0.24, 0.048], [-2.484, 0.63, z + 0.024]);
    }
    // The same pair repeats behind the front wheel.
    kit.boxes("chrome", [0.2, 0.02, 0.018], [1.02, 0.968, 0.8]);
    kit.boxes("chrome", [0.2, 0.02, 0.018], [1.02, 0.968, 0.75]);

    // Crest grille: a shield, broad at the shoulders and pointed below.
    const crest = (part: "chrome" | "trim", x: number, inset: number) => {
      const half: Vec2[] = [[0.44, 0.9], [0.53, 0.75], [0.41, 0.5], [0.08, 0.325]];
      const s = 1 - inset / 0.5;
      const right = half.map(([y, z]): Vec3 => [x, y * s, 0.62 + (z - 0.62) * (1 - inset / 0.26)]);
      kit.panel(part, [...right, ...right.map(([a, y, z]): Vec3 => [a, -y, z]).reverse()]);
    };
    crest("chrome", 2.482, 0);
    crest("trim", 2.494, 0.024);
    for (let row = 0; row < 9; row++) {
      const z = 0.4 + row * 0.056;
      const edge = z < 0.5 ? 0.08 + (z - 0.325) * 1.89 : z < 0.75 ? 0.41 + (z - 0.5) * 0.48 : 0.53 - (z - 0.75) * 0.6;
      for (let y = (row % 2) * 0.06; y < edge - 0.07; y += 0.12) {
        const stud = (c: number) =>
          kit.panel("grey", [[2.505, c - 0.028, z], [2.505, c, z - 0.016], [2.505, c + 0.028, z], [2.505, c, z + 0.016]]);
        stud(y);
        if (y > 0) stud(-y);
      }
    }
    kit.box("white", [0.02, 0.5, 0.11], [2.515, 0, 0.44]);
    // Lower intakes and skid plate.
    kit.boxes("trim", [0.03, 0.2, 0.13], [2.47, 0.52, 0.44]);
    kit.box("chrome", [0.04, 0.8, 0.035], [2.465, 0, 0.3]);

    // Tail: plate recess, dark diffuser, twin outlets.
    kit.box("trim", [0.03, 0.62, 0.16], [-2.468, 0, 0.7]);
    kit.box("white", [0.03, 0.5, 0.11], [-2.482, 0, 0.7]);
    kit.box("trim", [0.05, 1.42, 0.15], [-2.46, 0, 0.42]);
    kit.boxes("chrome", [0.04, 0.24, 0.08], [-2.482, 0.5, 0.42]);
    kit.box("chrome", [0.02, 1.0, 0.018], [-2.478, 0, 0.985]);

    // Flanks: sill, bright lower line, shut lines, handles.
    kit.boxes("trim", [1.95, 0.05, 0.1], [0.12, 0.925, 0.27]);
    kit.boxes("chrome", [1.85, 0.03, 0.022], [0.12, 0.945, 0.39]);
    for (const x of [1.0, -0.02, -0.98]) {
      kit.panels("trim", [
        [x - 0.006, at(HALF, x) + 0.01, 0.45], [x + 0.006, at(HALF, x) + 0.01, 0.45],
        [x + 0.006, at(HALF, x) + 0.01, 0.95], [x - 0.006, at(HALF, x) + 0.01, 0.95],
      ]);
    }
    kit.boxes("chrome", [0.2, 0.03, 0.025], [0.14, 0.965, 0.9]);
    kit.boxes("chrome", [0.2, 0.03, 0.025], [-0.82, 0.97, 0.91]);
    kit.boxes("trim", [0.08, 0.16, 0.04], [0.78, 0.92, 1.11]);
    kit.boxes("paint", [0.15, 0.2, 0.14], [0.78, 1.05, 1.17]);

    // 22-inch wheels: thin sidewall, dark dish, five split spokes.
    for (const x of AXLES) {
      for (const side of [-1, 1]) {
        kit.cylinder("tyre", TYRE, 0.26, [x, side * 0.85, TYRE], "y", 18);
        kit.cylinder("chrome", 0.3, 0.27, [x, side * 0.85, TYRE], "y", 14);
        kit.cylinder("trim", 0.275, 0.28, [x, side * 0.85, TYRE], "y", 14);
        const face = side * 0.996;
        for (let k = 0; k < 10; k++) {
          const angle = (Math.floor(k / 2) * 2 * Math.PI) / 5 + (k % 2 ? 0.17 : -0.17);
          const [c, s] = [Math.cos(angle), Math.sin(angle)];
          const spoke = (r: number, t: number): Vec3 => [x + r * c - t * s, face, TYRE + r * s + t * c];
          kit.panel("chrome", [spoke(0.03, -0.02), spoke(0.285, -0.016), spoke(0.285, 0.016), spoke(0.03, 0.02)]);
        }
      }
    }
  },
};
