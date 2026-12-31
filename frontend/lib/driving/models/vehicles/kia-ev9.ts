import type { Section, Vec2, Vec3, Vehicle } from "../kit.ts";

const FRONT = 1.625;
const REAR = -1.475;
const HALF = 0.98;
const SILL = 0.3;

/** Slab-sided slice: the flank is vertical from the sill to the shoulder. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half - 0.08, sill],
    [half, sill + 0.03],
    [half, deck - 0.14],
    [half - 0.035, deck - 0.04],
    [half - 0.13, deck],
  ],
});

/** Wheel opening as offsets from the axle: faceted, not round. */
const ARCH: readonly Vec2[] = [
  [-0.5, SILL],
  [-0.44, 0.62],
  [-0.25, 0.85],
  [0.25, 0.85],
  [0.44, 0.62],
  [0.5, SILL],
];
const ARCH_OUTER: readonly Vec2[] = [
  [-0.6, SILL],
  [-0.53, 0.66],
  [-0.3, 0.935],
  [0.3, 0.935],
  [0.53, 0.66],
  [0.6, SILL],
];

const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

export const kiaEv9: Vehicle = {
  id: "kia-ev9",
  brand: "Kia",
  name: "EV9",
  kind: "suv",
  size: [5.01, 1.98, 1.755],
  paints: [0xf0f1f2, 0x17191c, 0x4a5a63, 0x8a8f94, 0x4d5548],
  build(kit) {
    const arch = (axle: number, deck: number) =>
      ARCH.map(([dx, z]) => slice(axle + dx, HALF, z, deck));
    kit.loft("paint", [
      slice(-2.48, 0.86, 0.42, 1.1),
      slice(-2.36, 0.95, 0.32, 1.12),
      slice(-2.1, HALF, SILL, 1.12),
      ...arch(REAR, 1.12),
      ...arch(FRONT, 1.08),
      slice(2.24, 0.97, SILL, 1.04),
      slice(2.4, 0.92, 0.34, 1.0),
      slice(2.48, 0.84, 0.42, 0.95),
    ]);
    // Fills the car between the wheels, behind the open arches.
    kit.box("trim", [4.5, 1.46, 0.62], [0, 0, 0.56]);

    for (const axle of [FRONT, REAR]) {
      for (let i = 1; i < ARCH.length; i++) {
        const at = ([dx, z]: Vec2): Vec3 => [axle + dx, HALF + 0.012, z];
        kit.panels("trim", [at(ARCH[i - 1]), at(ARCH_OUTER[i - 1]), at(ARCH_OUTER[i]), at(ARCH[i])]);
        // Dark liner just inside the opening, so no body colour shows behind the tyre.
        const liner = ([dx, z]: Vec2, y: number): Vec3 => [axle + dx * 0.93, y, z - 0.03];
        kit.panels("trim", [
          at(ARCH[i - 1]),
          at(ARCH[i]),
          liner(ARCH[i], 0.7),
          liner(ARCH[i - 1], 0.7),
        ]);
      }
    }
    kit.boxes("trim", [1.93, 0.2, 0.2], [0.075, 0.895, 0.34]);

    // Greenhouse: glass, then painted roof, pillars and tail over it.
    kit.loft("glass", [
      cabin(-2.38, 0.88, 0.76, 1.08, 1.6),
      cabin(-2.2, 0.9, 0.74, 1.08, 1.69),
      cabin(0.3, 0.9, 0.74, 1.06, 1.68),
      cabin(1.28, 0.86, 0.82, 1.04, 1.07),
    ]);
    kit.loft("paint", [
      cabin(-2.46, 0.72, 0.68, 1.66, 1.68),
      cabin(-2.1, 0.765, 0.7, 1.665, 1.725),
      cabin(-0.8, 0.765, 0.7, 1.67, 1.735),
      cabin(0.1, 0.765, 0.7, 1.665, 1.72),
      cabin(0.36, 0.75, 0.7, 1.65, 1.675),
    ]);
    kit.boxes("trim", [2.1, 0.04, 0.03], [-0.95, 0.67, 1.74]);
    kit.loft("paint", [
      cabin(-2.45, 0.89, 0.75, 1.08, 1.63),
      cabin(-2.2, 0.92, 0.76, 1.08, 1.68),
      cabin(-2.05, 0.92, 0.76, 1.08, 1.68),
    ]);
    kit.panels("paint", [
      [-2.05, 0.92, 1.08],
      [-1.62, 0.92, 1.08],
      [-1.95, 0.76, 1.68],
      [-2.05, 0.76, 1.68],
    ]);
    kit.panels("paint", [
      [1.32, 0.875, 1.05],
      [1.12, 0.912, 1.05],
      [0.14, 0.76, 1.67],
      [0.32, 0.755, 1.685],
    ]);
    kit.panel("glass", [
      [-2.465, -0.74, 1.17],
      [-2.465, 0.74, 1.17],
      [-2.465, 0.66, 1.58],
      [-2.465, -0.66, 1.58],
    ]);

    // Front: blank painted panel, the lamps stand at its corners.
    kit.panels("trim", [
      [2.494, 0.56, 0.93],
      [2.494, 0.82, 0.88],
      [2.494, 0.82, 0.52],
      [2.494, 0.68, 0.52],
    ]);
    for (const [y, z] of [[0.67, 0.86], [0.73, 0.76], [0.73, 0.66], [0.745, 0.57]]) {
      kit.boxes("head", [0.03, 0.06, 0.055], [2.495, y, z]);
    }
    // Dark surround first, or the running light vanishes on a white car.
    kit.panels("trim", [
      [2.494, 0.82, 0.9],
      [2.4, 0.945, 0.9],
      [2.4, 0.945, 0.48],
      [2.494, 0.82, 0.48],
    ]);
    kit.panels("head", [
      [2.497, 0.835, 0.89],
      [2.455, 0.892, 0.89],
      [2.455, 0.892, 0.49],
      [2.497, 0.835, 0.49],
    ]);
    kit.box("trim", [0.1, 1.3, 0.13], [2.455, 0, 0.46]);
    kit.box("trim", [0.2, 1.66, 0.14], [2.34, 0, 0.35]);
    kit.box("chrome", [0.04, 0.9, 0.05], [2.45, 0, 0.35]);
    kit.box("white", [0.02, 0.5, 0.11], [2.5, 0, 0.6]);

    // Rear: thin lamps climbing the corners, with a branch reaching inwards.
    kit.boxes("tail", [0.06, 0.05, 0.56], [-2.46, 0.855, 0.84]);
    kit.panels("tail", [
      [-2.475, 0.885, 1.1],
      [-2.475, 0.83, 1.1],
      [-2.475, 0.72, 1.6],
      [-2.475, 0.76, 1.6],
    ]);
    kit.panels("tail", [
      [-2.495, 0.84, 1.02],
      [-2.495, 0.84, 0.97],
      [-2.495, 0.62, 0.8],
      [-2.495, 0.62, 0.84],
    ]);
    kit.box("trim", [0.14, 1.7, 0.2], [-2.43, 0, 0.42]);
    kit.box("white", [0.02, 0.5, 0.11], [-2.495, 0, 0.72]);

    // Door cuts and flush handles.
    for (const x of [1.0, 0.06, -0.86]) {
      kit.boxes("trim", [0.012, 0.02, 0.5], [x, HALF - 0.004, 0.69]);
    }
    kit.boxes("chrome", [0.2, 0.02, 0.025], [0.22, HALF - 0.002, 0.91]);
    kit.boxes("chrome", [0.2, 0.02, 0.025], [-0.7, HALF - 0.002, 0.91]);
    kit.boxes("trim", [0.1, 0.16, 0.04], [0.9, 0.97, 1.09]);
    kit.boxes("paint", [0.13, 0.2, 0.15], [0.9, 1.08, 1.17]);

    kit.wheels([FRONT, REAR], 0.855, 0.39, 0.24);
    // Square dark inserts, as on the car's own rims.
    for (const axle of [FRONT, REAR]) {
      for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        kit.boxes("trim", [0.11, 0.02, 0.11], [axle + dx * 0.105, 0.98, 0.39 + dz * 0.105]);
      }
    }
  },
};
