import type { Section, Vehicle } from "../kit.ts";

/** Lower body slice: sill, waist, belt line. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.9, sill],
    [half * 0.99, sill + 0.14],
    [half, (sill + deck) / 2 + 0.05],
    [half * 0.97, deck - 0.07],
    [half * 0.89, deck],
  ],
});

const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

/** A point just proud of the leaning side glass. */
const side = (x: number, z: number): [number, number, number] => [x, 0.954 - 0.233 * (z - 1.08), z];

export const kiaCarnival: Vehicle = {
  id: "kia-carnival",
  brand: "Kia",
  name: "Carnival (KA4 facelift)",
  kind: "van",
  size: [5.155, 1.995, 1.775],
  paints: [0xf2f3f4, 0x17191c, 0x8d9299, 0x2a3242, 0x4a4f48],
  build(kit) {
    kit.loft("paint", [
      slice(-2.56, 0.9, 0.46, 1.1),
      slice(-2.38, 0.96, 0.32, 1.14),
      slice(-1.5, 0.99, 0.26, 1.12),
      slice(0, 0.985, 0.25, 1.1),
      slice(1.55, 0.99, 0.26, 1.09),
      slice(2.25, 0.96, 0.28, 0.99),
      slice(2.5, 0.92, 0.33, 0.92),
      slice(2.56, 0.86, 0.4, 0.86),
    ]);

    kit.loft("glass", [
      cabin(-2.54, 0.9, 0.86, 1.09, 1.16),
      cabin(-2.3, 0.93, 0.81, 1.08, 1.66),
      cabin(-0.6, 0.94, 0.8, 1.08, 1.69),
      cabin(0.7, 0.94, 0.8, 1.08, 1.68),
      cabin(1.82, 0.88, 0.85, 1.05, 1.09),
    ]);
    kit.loft("paint", [
      cabin(-2.34, 0.81, 0.73, 1.64, 1.69),
      cabin(-1.9, 0.815, 0.73, 1.675, 1.745),
      cabin(-0.3, 0.815, 0.74, 1.685, 1.75),
      cabin(0.74, 0.81, 0.74, 1.66, 1.71),
    ]);
    kit.boxes("trim", [2.3, 0.05, 0.035], [-0.85, 0.66, 1.757]);

    // A, B and D pillars.
    kit.panels("paint", [side(1.8, 1.08), side(1.66, 1.08), side(0.64, 1.67), side(0.78, 1.67)]);
    kit.panels("trim", [side(0.1, 1.11), side(-0.04, 1.11), side(-0.04, 1.67), side(0.1, 1.67)]);
    kit.panels("paint", [side(-2.5, 1.13), side(-2.24, 1.13), side(-2.18, 1.66), side(-2.31, 1.66)]);
    // The broad silver C-pillar fin, a Carnival signature.
    kit.panels("chrome", [side(-1.12, 1.11), side(-1.62, 1.11), side(-1.26, 1.67), side(-0.98, 1.67)]);
    kit.panels("chrome", [side(0.74, 1.655), side(-2.26, 1.64), side(-2.26, 1.675), side(0.74, 1.69)]);

    // Sliding-door rail and door shut lines.
    kit.boxes("trim", [1.3, 0.02, 0.045], [-1.72, 0.985, 1.02]);
    kit.boxes("trim", [0.018, 0.02, 0.68], [0.04, 0.978, 0.72]);
    kit.boxes("trim", [0.018, 0.02, 0.68], [-1.08, 0.98, 0.72]);
    kit.boxes("chrome", [0.2, 0.025, 0.04], [0.24, 0.99, 0.96]);
    kit.boxes("chrome", [0.2, 0.025, 0.04], [-0.82, 0.99, 0.96]);
    kit.boxes("trim", [1.9, 0.03, 0.2], [0.05, 0.975, 0.36]);

    // Upright grille.
    kit.box("trim", [0.05, 1.26, 0.38], [2.562, 0, 0.66]);
    for (const z of [0.56, 0.66, 0.76]) kit.box("grey", [0.02, 1.14, 0.022], [2.592, 0, z]);
    kit.box("chrome", [0.03, 1.28, 0.025], [2.585, 0, 0.86]);
    // Star-map lamps: an L of running light down each front corner, over the main beam.
    kit.boxes("head", [0.05, 0.3, 0.04], [2.565, 0.72, 0.87]);
    kit.boxes("head", [0.05, 0.055, 0.32], [2.57, 0.84, 0.72]);
    kit.boxes("trim", [0.03, 0.31, 0.36], [2.558, 0.72, 0.72]);
    kit.boxes("head", [0.03, 0.07, 0.05], [2.566, 0.73, 0.74]);
    kit.boxes("head", [0.03, 0.07, 0.05], [2.566, 0.73, 0.66]);
    kit.box("trim", [0.08, 1.5, 0.14], [2.53, 0, 0.4]);
    kit.box("chrome", [0.03, 1.0, 0.04], [2.575, 0, 0.36]);

    // Full-width tail bar with drops at the corners.
    kit.box("tail", [0.05, 1.74, 0.05], [-2.565, 0, 1.02]);
    kit.boxes("tail", [0.06, 0.07, 0.28], [-2.555, 0.84, 0.88]);
    kit.boxes("tail", [0.06, 0.16, 0.04], [-2.557, 0.75, 0.76]);
    kit.box("white", [0.03, 0.52, 0.12], [-2.568, 0, 0.82]);
    kit.box("trim", [0.08, 1.6, 0.2], [-2.54, 0, 0.47]);
    kit.box("chrome", [0.03, 0.9, 0.04], [-2.585, 0, 0.42]);
    kit.box("tail", [0.06, 0.36, 0.04], [-2.33, 0, 1.69]);

    kit.boxes("trim", [0.08, 0.1, 0.04], [1.46, 1.0, 1.1]);
    kit.boxes("paint", [0.18, 0.2, 0.14], [1.42, 1.08, 1.17]);

    // Dark arches behind the tyres.
    for (const x of [1.59, -1.5]) {
      const arch = [
        [x + 0.47, 0.997, 0.27],
        [x + 0.38, 0.997, 0.7],
        [x + 0.16, 0.997, 0.83],
        [x - 0.16, 0.997, 0.83],
        [x - 0.38, 0.997, 0.7],
        [x - 0.47, 0.997, 0.27],
      ] as const;
      kit.panels("trim", arch);
    }
    kit.wheels([1.59, -1.5], 0.895, 0.37, 0.24);
  },
};
