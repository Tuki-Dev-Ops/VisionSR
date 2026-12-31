import type { Section, Vehicle } from "../kit.ts";

/** Lower body slice; raising `sill` over an axle cuts the wheel arch. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.9, sill],
    [half * 0.99, sill + 0.07],
    [half, Math.max(sill + 0.12, deck - 0.22)],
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

const FRONT = 1.46;
const REAR = -1.415;

/** Sill line around one wheel, rear to front. */
const arch = (axle: number, half: number, deck: number): Section[] =>
  [
    [-0.43, 0.23],
    [-0.33, 0.58],
    [-0.16, 0.69],
    [0.16, 0.69],
    [0.33, 0.58],
    [0.43, 0.23],
  ].map(([dx, sill]) => slice(axle + dx, half, sill, deck));

export const seoulTaxi: Vehicle = {
  id: "seoul-taxi",
  brand: "Hyundai",
  name: "Seoul taxi (Sonata)",
  kind: "taxi",
  size: [4.945, 1.86, 1.6],
  paints: [0xd9772b, 0xf2f3f4, 0xb9bec7],
  build(kit) {
    // Older three-box shape: blunt nose, flat high boot.
    kit.loft("paint", [
      slice(-2.4725, 0.8, 0.44, 0.98),
      slice(-2.34, 0.89, 0.3, 1.07),
      ...arch(REAR, 0.92, 1.06),
      slice(0, 0.92, 0.21, 0.96),
      ...arch(FRONT, 0.92, 0.89),
      slice(2.28, 0.85, 0.27, 0.8),
      slice(2.4725, 0.7, 0.34, 0.7),
    ]);

    kit.loft("glass", [
      cabin(-1.72, 0.76, 0.72, 1.04, 1.08),
      cabin(-1.0, 0.82, 0.62, 0.99, 1.41),
      cabin(-0.2, 0.83, 0.64, 0.95, 1.45),
      cabin(0.42, 0.83, 0.61, 0.93, 1.41),
      cabin(1.25, 0.77, 0.73, 0.89, 0.91),
    ]);
    kit.loft("paint", [
      cabin(-1.06, 0.62, 0.56, 1.37, 1.42),
      cabin(-0.25, 0.66, 0.59, 1.45, 1.475),
      cabin(0.4, 0.63, 0.56, 1.41, 1.435),
    ]);
    // B- and C-pillars.
    kit.panels("trim", [
      [-0.2, 0.845, 0.95],
      [-0.08, 0.845, 0.95],
      [-0.1, 0.655, 1.45],
      [-0.2, 0.655, 1.45],
    ]);
    kit.panels("paint", [
      [-1.72, 0.775, 1.04],
      [-1.15, 0.84, 0.99],
      [-0.9, 0.645, 1.41],
      [-1.02, 0.635, 1.41],
    ]);

    // Roof lamp.
    kit.box("trim", [0.3, 0.66, 0.04], [-0.2, 0, 1.485]);
    kit.box("amber", [0.22, 0.54, 0.1], [-0.2, 0, 1.55]);
    kit.box("white", [0.24, 0.3, 0.07], [-0.2, 0, 1.545]);

    // Hexagonal grille with chrome bars, and separate swept-back headlamps.
    kit.panel("trim", [
      [2.485, -0.36, 0.66],
      [2.485, 0.36, 0.66],
      [2.485, 0.46, 0.56],
      [2.485, 0.32, 0.43],
      [2.485, -0.32, 0.43],
      [2.485, -0.46, 0.56],
    ]);
    for (const [z, width] of [[0.6, 0.72], [0.53, 0.7], [0.47, 0.6]]) {
      kit.box("chrome", [0.02, width, 0.022], [2.495, 0, z]);
    }
    kit.panels("head", [
      [2.485, 0.4, 0.68],
      [2.485, 0.67, 0.67],
      [2.3, 0.86, 0.76],
      [2.29, 0.8, 0.8],
      [2.45, 0.5, 0.73],
    ]);
    kit.boxes("amber", [0.05, 0.14, 0.04], [2.47, 0.56, 0.45]);

    // Two wrap-around tail lamps with a chrome strip between.
    kit.boxes("tail", [0.06, 0.44, 0.15], [-2.47, 0.55, 0.87]);
    kit.boxes("tail", [0.2, 0.03, 0.13], [-2.36, 0.87, 0.87]);
    kit.boxes("white", [0.02, 0.16, 0.04], [-2.505, 0.45, 0.84]);
    kit.box("chrome", [0.03, 0.64, 0.035], [-2.48, 0, 0.9]);
    kit.box("white", [0.03, 0.52, 0.12], [-2.48, 0, 0.7]);
    kit.box("trim", [0.08, 1.45, 0.16], [-2.455, 0, 0.47]);

    kit.boxes("paint", [0.16, 0.18, 0.12], [0.85, 0.99, 1.0]);
    kit.boxes("trim", [0.08, 0.14, 0.05], [0.85, 0.86, 0.95]);
    kit.wheels([FRONT, REAR], 0.81, 0.33);
  },
};
