import type { Section, Vec3, Vehicle } from "../kit.ts";

/** Lower body slice: sill, waist, shoulder, deck. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.93, sill],
    [half * 0.99, sill + 0.07],
    [half, Math.max(sill + 0.1, (sill + deck) / 2)],
    [half * 0.96, deck - 0.06],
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

export const kiaMorning: Vehicle = {
  id: "kia-morning",
  brand: "Kia",
  name: "Morning (JA facelift)",
  kind: "hatch",
  size: [3.595, 1.595, 1.485],
  paints: [0xf2f3f4, 0x9aa0a8, 0x1a1c1f, 0xb7342f, 0xd9cfb4],
  build(kit) {
    // The sill jumps up over each axle so the wheels sit in real arches.
    kit.loft("paint", [
      slice(-1.775, 0.7, 0.36, 0.96),
      slice(-1.66, 0.77, 0.25, 0.99),
      slice(-1.61, 0.785, 0.24, 0.99),
      slice(-1.5, 0.79, 0.52, 0.99),
      slice(-1.26, 0.795, 0.61, 0.98),
      slice(-1.02, 0.79, 0.52, 0.98),
      slice(-0.91, 0.785, 0.2, 0.97),
      slice(0, 0.775, 0.19, 0.95),
      slice(0.79, 0.785, 0.2, 0.96),
      slice(0.9, 0.79, 0.52, 0.95),
      slice(1.14, 0.795, 0.61, 0.91),
      slice(1.38, 0.79, 0.52, 0.86),
      slice(1.49, 0.775, 0.23, 0.83),
      slice(1.68, 0.74, 0.25, 0.76),
      slice(1.775, 0.66, 0.3, 0.7),
    ]);

    kit.loft("glass", [
      cabin(-1.74, 0.67, 0.65, 0.95, 0.99),
      cabin(-1.5, 0.71, 0.57, 0.96, 1.41),
      cabin(-0.7, 0.73, 0.59, 0.94, 1.46),
      cabin(0.25, 0.72, 0.58, 0.92, 1.42),
      cabin(1.02, 0.67, 0.64, 0.9, 0.92),
    ]);
    kit.loft("paint", [
      cabin(-1.6, 0.56, 0.52, 1.36, 1.41),
      cabin(-1.4, 0.6, 0.55, 1.42, 1.465),
      cabin(-0.7, 0.6, 0.55, 1.45, 1.485),
      cabin(0.27, 0.59, 0.54, 1.41, 1.44),
    ]);
    // A, B and C pillars.
    kit.panels("paint", [
      [1.04, 0.68, 0.92],
      [0.95, 0.69, 0.93],
      [0.19, 0.6, 1.42],
      [0.29, 0.59, 1.425],
    ]);
    kit.panels("trim", [
      [-0.28, 0.738, 0.95],
      [-0.42, 0.738, 0.95],
      [-0.44, 0.601, 1.45],
      [-0.32, 0.601, 1.45],
    ]);
    kit.panels("paint", [
      [-1.71, 0.69, 0.97],
      [-1.14, 0.742, 0.97],
      [-1.34, 0.602, 1.43],
      [-1.51, 0.584, 1.405],
    ]);
    // Roof spoiler with the high-mounted stop lamp.
    kit.box("paint", [0.2, 1.0, 0.035], [-1.6, 0, 1.415]);
    kit.box("tail", [0.02, 0.24, 0.02], [-1.71, 0, 1.415]);

    // Vertical corner headlamps, each a dark housing with two lit strokes.
    kit.boxes("trim", [0.08, 0.19, 0.31], [1.743, 0.55, 0.545]);
    kit.boxes("head", [0.02, 0.045, 0.27], [1.787, 0.615, 0.545]);
    kit.boxes("head", [0.02, 0.09, 0.07], [1.787, 0.53, 0.63]);
    kit.boxes("amber", [0.02, 0.07, 0.04], [1.787, 0.53, 0.46]);
    // Upper grille strip joining the lamps, and the wide lower intake.
    kit.box("trim", [0.05, 0.9, 0.09], [1.76, 0, 0.635]);
    kit.box("chrome", [0.02, 0.9, 0.016], [1.787, 0, 0.672]);
    const nose = (y: number, z: number): Vec3 => [1.787, y, z];
    kit.panel("trim", [nose(-0.4, 0.5), nose(0.4, 0.5), nose(0.5, 0.31), nose(-0.5, 0.31)]);
    kit.box("grey", [0.02, 0.7, 0.025], [1.787, 0, 0.36]);

    // Tail lamps: upright at the corners, joined across the hatch.
    kit.boxes("tail", [0.07, 0.11, 0.34], [-1.755, 0.625, 0.8]);
    kit.box("tail", [0.03, 1.16, 0.04], [-1.775, 0, 0.91]);
    kit.boxes("white", [0.02, 0.05, 0.08], [-1.793, 0.625, 0.75]);
    kit.box("white", [0.02, 0.5, 0.11], [-1.782, 0, 0.69]);
    kit.box("trim", [0.05, 1.22, 0.17], [-1.768, 0, 0.45]);
    kit.boxes("tail", [0.02, 0.16, 0.035], [-1.788, 0.45, 0.45]);

    // Black cladding along the sills, door seams and handles.
    kit.boxes("trim", [1.68, 0.03, 0.08], [-0.06, 0.765, 0.23]);
    kit.boxes("trim", [0.014, 0.012, 0.62], [-0.35, 0.781, 0.62]);
    kit.boxes("chrome", [0.13, 0.025, 0.028], [-0.18, 0.782, 0.82]);
    kit.boxes("chrome", [0.13, 0.025, 0.028], [-0.9, 0.782, 0.84]);
    kit.boxes("paint", [0.14, 0.15, 0.11], [0.82, 0.83, 1.01]);
    kit.boxes("trim", [0.06, 0.1, 0.04], [0.83, 0.75, 0.96]);

    kit.wheels([1.14, -1.26], 0.695, 0.29, 0.18);
  },
};
