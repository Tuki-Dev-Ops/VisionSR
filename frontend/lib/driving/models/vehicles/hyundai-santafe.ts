import type { Section, Vehicle } from "../kit.ts";

/** Lower body slice: sill, waist, shoulder, deck. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.9, sill],
    [half, sill + 0.1],
    [half, deck - 0.2],
    [half * 0.97, deck - 0.05],
    [half * 0.89, deck],
  ],
});

/** Greenhouse slice: half width at the bottom and at the top. */
const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

export const hyundaiSantafe: Vehicle = {
  id: "hyundai-santafe",
  brand: "Hyundai",
  name: "Santa Fe (MX5)",
  kind: "suv",
  size: [4.83, 1.9, 1.72],
  paints: [0xf2f3f4, 0x1a1c1f, 0x6f7a63, 0x8b9097, 0x2b3646],
  build(kit) {
    kit.loft("paint", [
      slice(-2.38, 0.9, 0.42, 1.14),
      slice(-2.15, 0.925, 0.3, 1.15),
      slice(-0.9, 0.925, 0.26, 1.11),
      slice(1.05, 0.925, 0.26, 1.1),
      slice(2.25, 0.915, 0.3, 1.02),
      slice(2.38, 0.88, 0.4, 0.98),
    ]);

    // Long flat roof and an almost upright tailgate make the box.
    kit.loft("glass", [
      cabin(-2.34, 0.83, 0.75, 1.12, 1.16),
      cabin(-2.22, 0.85, 0.74, 1.12, 1.6),
      cabin(0.4, 0.85, 0.74, 1.08, 1.62),
      cabin(1.15, 0.83, 0.81, 1.07, 1.11),
    ]);
    kit.loft("paint", [
      cabin(-2.3, 0.76, 0.72, 1.56, 1.63),
      cabin(-2.1, 0.77, 0.73, 1.59, 1.67),
      cabin(0.1, 0.77, 0.72, 1.6, 1.67),
      cabin(0.48, 0.75, 0.7, 1.59, 1.63),
    ]);
    // D, B and A pillars, laid just outside the glass.
    kit.panels("paint", [
      [-2.35, 0.845, 1.12],
      [-1.72, 0.865, 1.11],
      [-1.95, 0.756, 1.62],
      [-2.23, 0.756, 1.62],
    ]);
    kit.panels("trim", [
      [-0.44, 0.864, 1.1],
      [-0.3, 0.863, 1.1],
      [-0.34, 0.756, 1.61],
      [-0.48, 0.756, 1.61],
    ]);
    kit.panels("paint", [
      [1.14, 0.845, 1.09],
      [1.02, 0.862, 1.09],
      [0.36, 0.756, 1.61],
      [0.46, 0.754, 1.61],
    ]);
    kit.boxes("trim", [2.3, 0.05, 0.035], [-0.95, 0.64, 1.7025]);
    kit.boxes("trim", [0.12, 0.05, 0.04], [0.05, 0.64, 1.675]);
    kit.boxes("trim", [0.12, 0.05, 0.04], [-1.95, 0.64, 1.675]);

    // Squared black arches and the sill cladding between them.
    for (const x of [1.455, -1.36]) {
      const outline = [
        [-0.55, 0.28],
        [-0.45, 0.76],
        [-0.29, 0.87],
        [0.29, 0.87],
        [0.45, 0.76],
        [0.55, 0.28],
      ];
      const inner = [
        [-0.43, 0.28],
        [-0.36, 0.7],
        [-0.24, 0.79],
        [0.24, 0.79],
        [0.36, 0.7],
        [0.43, 0.28],
      ];
      // Dark well, so the wheel reads as sitting in an opening.
      kit.panels("tyre", inner.map(([dx, z]) => [x + dx, 0.932, z] as const));
      for (let i = 1; i < outline.length; i++) {
        kit.panels(
          "trim",
          [outline[i - 1], outline[i], inner[i], inner[i - 1]].map(
            ([dx, z]) => [x + dx, 0.946, z] as const,
          ),
        );
      }
    }
    kit.boxes("trim", [1.73, 0.04, 0.17], [0.047, 0.925, 0.345]);

    // H-shaped head lamps joined by a thin bar.
    kit.boxes("trim", [0.02, 0.34, 0.32], [2.385, 0.66, 0.8]);
    for (const y of [0.55, 0.75]) kit.boxes("head", [0.04, 0.065, 0.26], [2.4, y, 0.8]);
    kit.boxes("head", [0.038, 0.14, 0.055], [2.4, 0.65, 0.8]);
    kit.box("trim", [0.02, 0.98, 0.05], [2.383, 0, 0.9]);
    kit.box("head", [0.02, 0.96, 0.026], [2.395, 0, 0.9]);
    kit.box("trim", [0.04, 0.92, 0.26], [2.385, 0, 0.71]);
    kit.box("chrome", [0.02, 0.86, 0.025], [2.405, 0, 0.71]);
    kit.box("trim", [0.05, 1.6, 0.16], [2.38, 0, 0.45]);
    kit.box("grey", [0.02, 0.8, 0.06], [2.41, 0, 0.41]);

    // Low-set H tail lamps under a wide flat tailgate.
    for (const y of [0.54, 0.76]) kit.boxes("tail", [0.04, 0.065, 0.24], [-2.39, y, 0.8]);
    kit.boxes("tail", [0.038, 0.16, 0.055], [-2.39, 0.65, 0.8]);
    kit.box("trim", [0.02, 0.9, 0.02], [-2.385, 0, 0.8]);
    kit.box("white", [0.02, 0.5, 0.11], [-2.385, 0, 0.98]);
    kit.box("trim", [0.06, 1.7, 0.22], [-2.365, 0, 0.47]);
    kit.box("grey", [0.02, 0.9, 0.07], [-2.4, 0, 0.42]);
    kit.box("tail", [0.04, 0.3, 0.035], [-2.29, 0, 1.6]);
    kit.box("trim", [0.2, 1.3, 0.035], [-2.3, 0, 1.645]);

    // Mirrors.
    kit.boxes("paint", [0.16, 0.18, 0.14], [0.92, 1.0, 1.16]);
    kit.boxes("trim", [0.08, 0.1, 0.05], [0.94, 0.9, 1.11]);

    kit.wheels([1.455, -1.36], 0.805, 0.38, 0.25);
  },
};
