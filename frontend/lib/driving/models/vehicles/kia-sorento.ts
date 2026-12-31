import type { Section, Vehicle } from "../kit.ts";

/** Lower body slice: sill, waist, shoulder, deck. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.88, sill],
    [half * 0.99, sill + 0.14],
    [half, (sill + deck) / 2],
    [half * 0.96, deck - 0.07],
    [half * 0.84, deck],
  ],
});

const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

/** Just outside the side glass, which leans from 0.86 at the belt to 0.72 at the roof. */
const side = (z: number) => 0.875 - (z - 1.12) * 0.275;

export const kiaSorento: Vehicle = {
  id: "kia-sorento",
  brand: "Kia",
  name: "Sorento (MQ4 facelift)",
  kind: "suv",
  size: [4.815, 1.9, 1.7],
  paints: [0xf2f3f4, 0x17191c, 0x8d9299, 0x3b4248, 0x2f3f33],
  build(kit) {
    kit.loft("paint", [
      slice(-2.385, 0.87, 0.42, 1.18),
      slice(-2.15, 0.93, 0.3, 1.19),
      slice(-1.4, 0.95, 0.25, 1.17),
      slice(0, 0.93, 0.24, 1.13),
      slice(1.0, 0.94, 0.25, 1.14),
      slice(1.9, 0.94, 0.28, 1.08),
      slice(2.25, 0.91, 0.32, 1.03),
      slice(2.385, 0.87, 0.36, 0.99),
    ]);

    kit.loft("glass", [
      cabin(-2.34, 0.77, 0.73, 1.17, 1.2),
      cabin(-1.95, 0.86, 0.72, 1.12, 1.63),
      cabin(-0.6, 0.86, 0.72, 1.12, 1.63),
      cabin(0.25, 0.86, 0.72, 1.12, 1.63),
      cabin(1.15, 0.82, 0.79, 1.1, 1.13),
    ]);
    kit.loft("paint", [
      cabin(-2.08, 0.71, 0.64, 1.56, 1.62),
      cabin(-1.6, 0.74, 0.68, 1.625, 1.675),
      cabin(-0.4, 0.74, 0.68, 1.63, 1.68),
      cabin(0.3, 0.73, 0.66, 1.615, 1.65),
    ]);
    // A, B and D pillars.
    kit.panels("paint", [
      [1.15, 0.835, 1.13],
      [1.04, 0.84, 1.13],
      [0.19, side(1.63), 1.63],
      [0.3, side(1.63), 1.63],
    ]);
    kit.panels("trim", [
      [-0.2, side(1.14), 1.14],
      [-0.34, side(1.14), 1.14],
      [-0.34, side(1.62), 1.62],
      [-0.2, side(1.62), 1.62],
    ]);
    kit.panels("paint", [
      [-2.32, 0.8, 1.17],
      [-1.86, side(1.14), 1.14],
      [-1.98, side(1.63), 1.63],
      [-2.05, 0.73, 1.57],
    ]);
    // The forward-leaning fin on the rear pillar.
    kit.panels("chrome", [
      [-1.86, 0.882, 1.15],
      [-1.73, 0.882, 1.15],
      [-1.42, side(1.6) + 0.008, 1.6],
      [-1.55, side(1.6) + 0.008, 1.6],
    ]);
    kit.boxes("trim", [2.1, 0.04, 0.035], [-0.85, 0.6, 1.682]);
    kit.box("trim", [0.3, 0.05, 0.04], [-1.75, 0, 1.68]);

    // Wide grille running into the lamps.
    kit.box("chrome", [0.02, 1.34, 0.36], [2.38, 0, 0.8]);
    kit.box("trim", [0.02, 1.28, 0.3], [2.387, 0, 0.8]);
    kit.boxes("chrome", [0.012, 0.55, 0.014], [2.4015, 0.29, 0.73]);
    // T-shaped star-map lamps: an upright with a stroke reaching inwards.
    // The dark housing keeps them legible on white paint.
    kit.boxes("trim", [0.02, 0.15, 0.42], [2.384, 0.755, 0.81]);
    kit.boxes("head", [0.04, 0.07, 0.36], [2.3875, 0.755, 0.81]);
    kit.boxes("head", [0.025, 0.25, 0.05], [2.395, 0.6, 0.84]);
    kit.box("trim", [0.04, 1.3, 0.2], [2.39, 0, 0.47]);
    kit.box("grey", [0.06, 0.8, 0.06], [2.38, 0, 0.36]);

    // Paired upright tail lamps.
    kit.boxes("tail", [0.04, 0.065, 0.42], [-2.3875, 0.78, 0.93]);
    kit.boxes("tail", [0.04, 0.065, 0.42], [-2.3875, 0.64, 0.93]);
    kit.box("trim", [0.05, 1.5, 0.22], [-2.38, 0, 0.47]);
    kit.box("grey", [0.06, 0.9, 0.07], [-2.37, 0, 0.36]);
    kit.box("white", [0.02, 0.52, 0.12], [-2.392, 0, 0.82]);
    kit.box("tail", [0.04, 0.3, 0.03], [-2.09, 0, 1.6]);

    kit.boxes("paint", [0.18, 0.2, 0.13], [0.95, 1.02, 1.2]);
    kit.boxes("trim", [0.08, 0.14, 0.05], [0.97, 0.91, 1.15]);

    // Black cladding: sills and squared-off wheel arches.
    kit.boxes("trim", [1.93, 0.04, 0.17], [0.04, 0.93, 0.33]);
    for (const x of [1.45, -1.365]) {
      const outer = [[-0.52, 0.3], [-0.39, 0.82], [0.39, 0.82], [0.52, 0.3]] as const;
      const inner = [[-0.43, 0.3], [-0.33, 0.73], [0.33, 0.73], [0.43, 0.3]] as const;
      for (let i = 0; i < 3; i++) {
        kit.panels("trim", [
          [x + inner[i][0], 0.962, inner[i][1]],
          [x + inner[i + 1][0], 0.962, inner[i + 1][1]],
          [x + outer[i + 1][0], 0.958, outer[i + 1][1]],
          [x + outer[i][0], 0.958, outer[i][1]],
        ]);
      }
    }
    kit.wheels([1.45, -1.365], 0.83, 0.37, 0.25);
  },
};
