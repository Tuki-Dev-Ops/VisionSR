import type { Section, Vec3, Vehicle } from "../kit.ts";

const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.86, sill],
    [half * 0.98, sill + 0.12],
    [half, (sill + deck) / 2],
    [half * 0.95, deck - 0.05],
    [half * 0.8, deck],
  ],
});

const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

export const hyundaiTucson: Vehicle = {
  id: "hyundai-tucson",
  brand: "Hyundai",
  name: "Tucson (NX4)",
  kind: "suv",
  size: [4.64, 1.865, 1.665],
  paints: [0xf2f3f4, 0x17191c, 0xa7acb3, 0x555b57, 0x24384f],
  build(kit) {
    kit.loft("paint", [
      slice(-2.3, 0.8, 0.46, 1.05),
      slice(-2.18, 0.88, 0.32, 1.14),
      slice(-1.4, 0.905, 0.26, 1.13),
      slice(-0.3, 0.895, 0.24, 1.07),
      slice(0.9, 0.9, 0.24, 1.03),
      slice(1.85, 0.9, 0.26, 0.96),
      slice(2.18, 0.87, 0.28, 0.9),
      slice(2.3, 0.8, 0.32, 0.83),
    ]);

    kit.loft("glass", [
      cabin(-2.22, 0.76, 0.73, 1.12, 1.15),
      cabin(-1.8, 0.82, 0.64, 1.11, 1.55),
      cabin(-0.6, 0.85, 0.66, 1.06, 1.63),
      cabin(0.2, 0.85, 0.65, 1.03, 1.58),
      cabin(1.15, 0.81, 0.77, 0.99, 1.02),
    ]);
    kit.loft("paint", [
      cabin(-1.9, 0.65, 0.58, 1.53, 1.57),
      cabin(-0.6, 0.675, 0.6, 1.615, 1.65),
      cabin(0.25, 0.66, 0.57, 1.565, 1.6),
    ]);
    // C-pillar, B-pillar, A-pillar.
    kit.panels("paint", [
      [-2.2, 0.79, 1.13],
      [-1.5, 0.87, 1.1],
      [-1.75, 0.67, 1.55],
      [-1.95, 0.69, 1.45],
    ]);
    kit.panels("trim", [
      [-0.55, 0.866, 1.07],
      [-0.72, 0.868, 1.07],
      [-0.72, 0.677, 1.62],
      [-0.55, 0.677, 1.62],
    ]);
    kit.panels("paint", [
      [1.17, 0.825, 1.01],
      [1.05, 0.835, 1.01],
      [0.14, 0.672, 1.575],
      [0.26, 0.668, 1.57],
    ]);
    // Chrome arc over the side windows, widening down into the C-pillar.
    kit.panels("chrome", [
      [0.2, 0.682, 1.575],
      [-0.6, 0.694, 1.62],
      [-0.6, 0.705, 1.59],
      [0.2, 0.692, 1.55],
    ]);
    kit.panels("chrome", [
      [-0.6, 0.694, 1.62],
      [-1.75, 0.69, 1.54],
      [-1.66, 0.75, 1.42],
      [-0.6, 0.705, 1.59],
    ]);
    kit.boxes("trim", [1.7, 0.05, 0.03], [-0.8, 0.52, 1.65]);

    // Grille spans the whole nose; the daytime lamps are the facets at its outer edges.
    const nose = (x: number, points: readonly (readonly [number, number])[]): Vec3[] =>
      points.map(([y, z]) => [x, y, z]);
    kit.panel("trim", nose(2.311, [[-0.72, 0.82], [0.72, 0.82], [0.5, 0.5], [-0.5, 0.5]]));
    for (const z of [0.6, 0.71]) kit.box("grey", [0.012, 0.76, 0.014], [2.317, 0, z]);
    for (const facet of [
      [[0.69, 0.805], [0.55, 0.805], [0.62, 0.745]],
      [[0.53, 0.795], [0.46, 0.735], [0.59, 0.735]],
      [[0.65, 0.73], [0.51, 0.72], [0.57, 0.66]],
      [[0.55, 0.65], [0.46, 0.66], [0.51, 0.59]],
    ] as const) {
      kit.panels("head", nose(2.323, facet));
    }
    // Headlamps sit low in the bumper, under the daytime lamps.
    kit.panels("glass", nose(2.314, [[0.77, 0.66], [0.62, 0.6], [0.55, 0.42], [0.74, 0.42]]));
    kit.boxes("head", [0.015, 0.09, 0.05], [2.322, 0.67, 0.53]);
    kit.box("trim", [0.05, 1.3, 0.12], [2.29, 0, 0.37]);
    kit.box("chrome", [0.02, 0.8, 0.035], [2.318, 0, 0.36]);

    // Full-width bar with two claws hanging from each end.
    kit.box("tail", [0.035, 1.5, 0.035], [-2.3, 0, 0.99]);
    for (const claw of [
      [[0.77, 0.99], [0.65, 0.99], [0.68, 0.7]],
      [[0.6, 0.99], [0.49, 0.99], [0.52, 0.75]],
    ] as const) {
      kit.panels("tail", nose(-2.318, claw));
    }
    kit.box("trim", [0.06, 1.34, 0.22], [-2.29, 0, 0.53]);
    kit.box("chrome", [0.02, 0.7, 0.04], [-2.318, 0, 0.48]);
    kit.box("white", [0.02, 0.5, 0.11], [-2.31, 0, 0.8]);
    kit.box("trim", [0.22, 0.9, 0.04], [-1.93, 0, 1.56]);

    // Angular arches: cladding filled in behind the wheel, proud of the body.
    for (const x of [1.4, -1.355]) {
      kit.panels("trim", [
        [x - 0.53, 0.911, 0.3],
        [x - 0.38, 0.911, 0.81],
        [x + 0.31, 0.911, 0.84],
        [x + 0.53, 0.911, 0.46],
        [x + 0.47, 0.911, 0.3],
      ]);
    }
    kit.boxes("trim", [1.72, 0.05, 0.14], [0.02, 0.878, 0.32]);
    // Creased flanks: a slash through the doors and a kicked-up rear haunch.
    kit.panels("paint", [
      [0.95, 0.902, 0.88],
      [-0.55, 0.93, 0.62],
      [-0.75, 0.894, 0.45],
    ]);
    kit.panels("paint", [
      [-0.5, 0.9, 0.82],
      [-1.35, 0.932, 0.99],
      [-2.05, 0.895, 0.9],
    ]);

    kit.boxes("paint", [0.17, 0.19, 0.13], [0.86, 0.985, 1.12]);
    kit.boxes("trim", [0.08, 0.1, 0.04], [0.88, 0.9, 1.07]);
    kit.wheels([1.4, -1.355], 0.805, 0.37);
  },
};
