import type { Section, Vehicle } from "../kit.ts";

/** Lower body slice: sill, waist, shoulder, deck. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.88, sill],
    [half * 0.98, sill + 0.13],
    [half, (sill + deck) / 2 + 0.04],
    [half * 0.96, deck - 0.07],
    [half * 0.86, deck],
  ],
});

/** Greenhouse slice: half width and height at the belt and at the top. */
const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

export const renaultKoleos: Vehicle = {
  id: "renault-koleos",
  brand: "Renault",
  name: "Grand Koleos",
  kind: "suv",
  size: [4.78, 1.88, 1.68],
  paints: [0xf1f2f2, 0x17191c, 0x6f757d, 0x2c4157, 0xb7bbc0],
  build(kit) {
    kit.loft("paint", [
      slice(-2.37, 0.83, 0.45, 1.1),
      slice(-2.15, 0.91, 0.35, 1.16),
      slice(-1.4, 0.935, 0.3, 1.14),
      slice(0, 0.93, 0.28, 1.09),
      slice(1.05, 0.93, 0.29, 1.07),
      slice(1.9, 0.92, 0.31, 1.01),
      slice(2.24, 0.89, 0.34, 0.96),
      slice(2.37, 0.83, 0.38, 0.93),
    ]);

    kit.loft("glass", [
      cabin(-2.27, 0.76, 0.7, 1.11, 1.16),
      cabin(-1.83, 0.82, 0.65, 1.1, 1.57),
      cabin(-0.4, 0.85, 0.67, 1.06, 1.63),
      cabin(0.25, 0.84, 0.65, 1.05, 1.6),
      cabin(1.2, 0.79, 0.76, 1.02, 1.07),
    ]);
    kit.loft("paint", [
      cabin(-2.02, 0.67, 0.61, 1.52, 1.55),
      cabin(-1.6, 0.68, 0.62, 1.58, 1.635),
      cabin(-0.4, 0.68, 0.62, 1.615, 1.66),
      cabin(0.27, 0.66, 0.6, 1.59, 1.625),
    ]);
    kit.boxes("trim", [1.55, 0.05, 0.035], [-0.75, 0.55, 1.662]);
    // A, B and D pillars.
    kit.panels("paint", [
      [1.2, 0.8, 1.06],
      [1.08, 0.8, 1.06],
      [0.19, 0.665, 1.6],
      [0.28, 0.665, 1.6],
    ]);
    kit.panels("trim", [
      [-0.45, 0.862, 1.07],
      [-0.33, 0.862, 1.07],
      [-0.41, 0.685, 1.62],
      [-0.52, 0.685, 1.62],
    ]);
    kit.panels("paint", [
      [-2.25, 0.775, 1.12],
      [-1.62, 0.855, 1.09],
      [-1.95, 0.675, 1.54],
      [-1.86, 0.665, 1.555],
    ]);

    // Grille: body-coloured diamonds on black, shrinking towards the lamps.
    kit.box("trim", [0.03, 1.26, 0.36], [2.368, 0, 0.66]);
    for (let row = 0; row < 4; row++) {
      for (let col = -6; col <= 6; col++) {
        const y = (col + (row % 2) * 0.5) * 0.095;
        if (Math.abs(y) > 0.58) continue;
        const s = 1 - Math.abs(y) * 1.1;
        const z = 0.54 + row * 0.08;
        kit.panel("paint", [
          [2.395, y, z + 0.042 * s],
          [2.395, y - 0.044 * s, z],
          [2.395, y, z - 0.042 * s],
          [2.395, y + 0.044 * s, z],
        ]);
      }
    }
    // Slim lamps and the upright daytime lights under them.
    kit.boxes("trim", [0.03, 0.34, 0.09], [2.367, 0.57, 0.875]);
    kit.boxes("head", [0.03, 0.31, 0.04], [2.382, 0.575, 0.89]);
    kit.boxes("trim", [0.03, 0.12, 0.24], [2.368, 0.72, 0.56]);
    kit.boxes("head", [0.03, 0.028, 0.18], [2.388, 0.73, 0.57]);
    kit.box("trim", [0.06, 1.3, 0.08], [2.35, 0, 0.41]);
    kit.box("chrome", [0.04, 0.8, 0.025], [2.37, 0, 0.405]);

    // Full-width tail bar, turning the corners.
    kit.box("trim", [0.03, 1.56, 0.11], [-2.37, 0, 0.99]);
    kit.box("tail", [0.03, 1.5, 0.045], [-2.388, 0, 1.0]);
    kit.boxes("tail", [0.2, 0.06, 0.07], [-2.27, 0.855, 1.0]);
    kit.box("white", [0.03, 0.52, 0.12], [-2.38, 0, 0.78]);
    kit.box("trim", [0.08, 1.45, 0.22], [-2.355, 0, 0.53]);
    kit.box("chrome", [0.02, 0.9, 0.03], [-2.39, 0, 0.47]);
    kit.box("paint", [0.24, 1.2, 0.04], [-2.03, 0, 1.56]);
    kit.box("tail", [0.02, 0.3, 0.025], [-2.155, 0, 1.555]);

    kit.boxes("trim", [0.1, 0.18, 0.05], [0.92, 0.88, 1.1]);
    kit.boxes("paint", [0.17, 0.2, 0.13], [0.9, 1.01, 1.15]);

    // Black cladding: sills and wheel arches.
    kit.boxes("trim", [1.82, 0.03, 0.14], [0.03, 0.925, 0.37]);
    for (const axle of [1.44, -1.38]) {
      const at = (deg: number, r: number) =>
        [axle + r * Math.cos((deg * Math.PI) / 180), 0.944, 0.37 + r * Math.sin((deg * Math.PI) / 180)] as const;
      for (let deg = 0; deg < 180; deg += 30) {
        kit.panels("trim", [at(deg, 0.375), at(deg, 0.47), at(deg + 30, 0.47), at(deg + 30, 0.375)]);
      }
    }
    kit.wheels([1.44, -1.38], 0.82, 0.37, 0.25);
  },
};
