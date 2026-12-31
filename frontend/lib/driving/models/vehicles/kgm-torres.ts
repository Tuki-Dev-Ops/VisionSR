import type { Section, Vec2, Vehicle } from "../kit.ts";

const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.88, sill],
    [half * 0.99, sill + 0.14],
    [half, (sill + deck) / 2 + 0.08],
    [half * 0.97, deck - 0.07],
    [half * 0.86, deck],
  ],
});

const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

export const kgmTorres: Vehicle = {
  id: "kgm-torres",
  brand: "KG Mobility",
  name: "Torres",
  kind: "suv",
  size: [4.7, 1.89, 1.72],
  paints: [0xe8e9ea, 0x17191c, 0x6f747b, 0x55604e, 0xc4c1b6],
  build(kit) {
    kit.loft("paint", [
      slice(-2.31, 0.86, 0.46, 1.13),
      slice(-2.12, 0.92, 0.32, 1.15),
      slice(-1.25, 0.925, 0.3, 1.13),
      slice(0.2, 0.925, 0.28, 1.1),
      slice(1.2, 0.925, 0.3, 1.1),
      slice(2.05, 0.915, 0.32, 1.04),
      slice(2.31, 0.86, 0.38, 0.98),
    ]);

    // Upright greenhouse with a long flat roof.
    kit.loft("glass", [
      cabin(-2.27, 0.84, 0.82, 1.11, 1.15),
      cabin(-2.13, 0.865, 0.74, 1.11, 1.62),
      cabin(-0.3, 0.875, 0.75, 1.08, 1.675),
      cabin(0.42, 0.87, 0.73, 1.08, 1.64),
      cabin(1.2, 0.84, 0.82, 1.07, 1.11),
    ]);
    kit.loft("paint", [
      cabin(-2.2, 0.74, 0.7, 1.59, 1.66),
      cabin(-1.9, 0.76, 0.7, 1.62, 1.69),
      cabin(-0.3, 0.765, 0.7, 1.655, 1.7),
      cabin(0.47, 0.745, 0.68, 1.62, 1.66),
    ]);
    kit.boxes("trim", [1.95, 0.05, 0.035], [-0.85, 0.63, 1.702]);
    kit.box("trim", [0.3, 0.9, 0.04], [-2.2, 0, 1.655]);

    // Pillars: thick C-pillar with its contrast blade, black B-pillar, painted A-pillar.
    kit.panels("paint", [
      [-2.22, 0.875, 1.12],
      [-1.35, 0.89, 1.11],
      [-1.62, 0.775, 1.64],
      [-2.11, 0.765, 1.62],
    ]);
    kit.panels("chrome", [
      [-2.0, 0.892, 1.17],
      [-1.52, 0.902, 1.17],
      [-1.73, 0.81, 1.57],
      [-2.0, 0.81, 1.57],
    ]);
    kit.panels("trim", [
      [-0.5, 0.89, 1.09],
      [-0.34, 0.89, 1.09],
      [-0.36, 0.768, 1.66],
      [-0.5, 0.768, 1.66],
    ]);
    kit.panels("paint", [
      [1.19, 0.855, 1.09],
      [1.08, 0.87, 1.09],
      [0.4, 0.748, 1.64],
      [0.47, 0.743, 1.645],
    ]);

    // Black cladding: angular wheel arches, sills and bumpers.
    for (const axle of [1.43, -1.25]) {
      const inner: Vec2[] = [[-0.45, 0.3], [-0.36, 0.69], [-0.18, 0.79], [0.18, 0.79], [0.36, 0.69], [0.45, 0.3]];
      const outer: Vec2[] = [[-0.55, 0.3], [-0.45, 0.76], [-0.22, 0.89], [0.22, 0.89], [0.45, 0.76], [0.55, 0.3]];
      for (let i = 1; i < inner.length; i++) {
        const quad = [inner[i - 1], outer[i - 1], outer[i], inner[i]];
        kit.panels("trim", quad.map(([dx, z]) => [axle + dx, 0.945, z] as const));
      }
    }
    kit.boxes("trim", [1.6, 0.06, 0.2], [0.09, 0.905, 0.36]);
    kit.boxes("chrome", [1.4, 0.02, 0.035], [0.09, 0.942, 0.39]);
    kit.box("trim", [0.12, 1.66, 0.3], [2.28, 0, 0.47]);
    kit.box("chrome", [0.04, 0.8, 0.09], [2.335, 0, 0.38]);
    kit.box("trim", [0.12, 1.66, 0.28], [-2.28, 0, 0.48]);
    kit.box("chrome", [0.03, 0.8, 0.08], [-2.335, 0, 0.4]);

    // Face: row of vertical slots between slim lamps.
    kit.box("trim", [0.03, 1.66, 0.22], [2.31, 0, 0.83]);
    for (let i = -3; i <= 3; i++) kit.box("chrome", [0.03, 0.055, 0.17], [2.33, i * 0.13, 0.83]);
    kit.boxes("head", [0.04, 0.3, 0.05], [2.33, 0.66, 0.89]);
    kit.boxes("head", [0.04, 0.07, 0.11], [2.33, 0.775, 0.81]);
    kit.boxes("amber", [0.04, 0.13, 0.03], [2.33, 0.58, 0.77]);
    kit.box("trim", [0.03, 1.2, 0.12], [2.32, 0, 0.66]);
    // Bonnet ridges.
    kit.boxes("trim", [0.45, 0.07, 0.03], [1.8, 0.48, 1.072]);

    // Hexagonal spare-wheel bulge on the tailgate, with the plate inside it.
    const hex = (x: number, s: number): Section => ({
      x,
      ring: [
        [0.22 * s, 0.86 - 0.27 * s],
        [0.4 * s, 0.86],
        [0.22 * s, 0.86 + 0.27 * s],
      ],
    });
    kit.loft("trim", [hex(-2.318, 1.13), hex(-2.29, 1.13)]);
    kit.loft("paint", [hex(-2.35, 0.88), hex(-2.29, 1)]);
    kit.box("white", [0.012, 0.46, 0.11], [-2.352, 0, 0.82]);
    kit.boxes("tail", [0.06, 0.37, 0.075], [-2.3, 0.62, 1.04]);
    kit.boxes("tail", [0.06, 0.07, 0.17], [-2.3, 0.8, 0.95]);
    kit.box("tail", [0.04, 0.2, 0.03], [-2.29, 0, 1.63]);

    kit.boxes("trim", [0.2, 0.16, 0.14], [1.02, 0.97, 1.17]);
    kit.wheels([1.43, -1.25], 0.81, 0.365, 0.25);
  },
};
