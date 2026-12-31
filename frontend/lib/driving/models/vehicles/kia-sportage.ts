import type { Section, Vehicle, Vec2, Vec3 } from "../kit.ts";

/** Lower body slice: sill, waist, shoulder, deck. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.9, sill],
    [half * 0.98, sill + 0.07],
    [half, (sill + deck) / 2 + 0.03],
    [half * 0.95, deck - 0.08],
    [half * 0.82, deck],
  ],
});

const FRONT_AXLE = 1.4;
const REAR_AXLE = -1.355;

/** Glass or roof slice: half width below and above. */
const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

export const kiaSportage: Vehicle = {
  id: "kia-sportage",
  brand: "Kia",
  name: "Sportage (NQ5)",
  kind: "suv",
  size: [4.66, 1.865, 1.665],
  paints: [0xf2f3f4, 0x17191c, 0x6f757d, 0x26354a, 0x4a5548],
  build(kit) {
    kit.loft("paint", [
      slice(-2.29, 0.84, 0.46, 1.13),
      slice(-2.16, 0.9, 0.34, 1.17),
      slice(REAR_AXLE - 0.47, 0.925, 0.32, 1.17),
      slice(REAR_AXLE - 0.34, 0.93, 0.66, 1.16),
      slice(REAR_AXLE, 0.93, 0.79, 1.14),
      slice(REAR_AXLE + 0.34, 0.93, 0.66, 1.13),
      slice(REAR_AXLE + 0.47, 0.915, 0.3, 1.12),
      slice(0, 0.905, 0.29, 1.09),
      slice(FRONT_AXLE - 0.47, 0.915, 0.3, 1.08),
      slice(FRONT_AXLE - 0.34, 0.93, 0.66, 1.07),
      slice(FRONT_AXLE, 0.93, 0.79, 1.04),
      slice(FRONT_AXLE + 0.34, 0.925, 0.66, 1.0),
      slice(FRONT_AXLE + 0.47, 0.91, 0.32, 0.99),
      slice(2.22, 0.88, 0.34, 0.96),
      slice(2.3, 0.82, 0.4, 0.92),
    ]);

    // Black arch cladding and sills, and dark wheel wells so nothing shows through.
    for (const axle of [FRONT_AXLE, REAR_AXLE]) {
      const inner: Vec2[] = [[-0.47, 0.31], [-0.34, 0.66], [0, 0.79], [0.34, 0.66], [0.47, 0.31]];
      const outer: Vec2[] = [[-0.56, 0.31], [-0.42, 0.72], [0, 0.87], [0.42, 0.72], [0.56, 0.31]];
      for (let i = 1; i < inner.length; i++) {
        const at = ([x, z]: Vec2): Vec3 => [axle + x, 0.932, z];
        kit.panels("trim", [at(inner[i - 1]), at(outer[i - 1]), at(outer[i]), at(inner[i])]);
      }
      kit.box("tyre", [0.8, 1.3, 0.4], [axle, 0, 0.6]);
    }
    kit.boxes("trim", [1.7, 0.05, 0.17], [0.02, 0.9, 0.37]);

    // Greenhouse with a fast windscreen and a sloping tailgate.
    kit.loft("glass", [
      cabin(-2.22, 0.76, 0.72, 1.14, 1.17),
      cabin(-1.72, 0.8, 0.64, 1.14, 1.55),
      cabin(-0.7, 0.83, 0.66, 1.09, 1.6),
      cabin(0.2, 0.83, 0.65, 1.07, 1.59),
      cabin(1.18, 0.8, 0.76, 1.02, 1.05),
    ]);
    kit.loft("paint", [
      cabin(-1.86, 0.62, 0.58, 1.51, 1.545),
      cabin(-1.3, 0.67, 0.6, 1.575, 1.62),
      cabin(-0.5, 0.68, 0.6, 1.6, 1.645),
      cabin(0.27, 0.66, 0.59, 1.575, 1.615),
    ]);
    // A, C pillars; black B pillar; chrome line kicking up into the C pillar.
    kit.panels("paint", [[1.19, 0.81, 1.04], [1.05, 0.82, 1.04], [0.17, 0.665, 1.59], [0.3, 0.655, 1.59]]);
    kit.panels("paint", [[-2.2, 0.775, 1.15], [-1.62, 0.822, 1.14], [-1.3, 0.69, 1.585], [-1.75, 0.652, 1.555]]);
    kit.panels("trim", [[-0.38, 0.845, 1.08], [-0.24, 0.845, 1.08], [-0.28, 0.67, 1.6], [-0.4, 0.67, 1.6]]);
    kit.panels("chrome", [[0.9, 0.838, 1.075], [-1.25, 0.845, 1.12], [-1.25, 0.845, 1.15], [0.9, 0.838, 1.095]]);
    kit.panels("chrome", [[-1.25, 0.845, 1.12], [-1.72, 0.75, 1.4], [-1.68, 0.745, 1.42], [-1.25, 0.845, 1.15]]);
    kit.boxes("trim", [1.7, 0.035, 0.03], [-0.65, 0.54, 1.65]);
    kit.boxes("trim", [0.08, 0.035, 0.05], [0.16, 0.54, 1.625]);
    kit.boxes("trim", [0.08, 0.035, 0.07], [-1.4, 0.54, 1.62]);

    // Full-width black grille, running out under the boomerangs.
    kit.panel("trim", [
      [2.313, -0.66, 0.915], [2.313, 0.66, 0.915], [2.313, 0.815, 0.715],
      [2.313, 0.66, 0.515], [2.313, -0.66, 0.515], [2.313, -0.815, 0.715],
    ]);
    kit.box("chrome", [0.02, 0.74, 0.018], [2.321, 0, 0.73]);
    kit.boxes("head", [0.02, 0.13, 0.05], [2.323, 0.36, 0.81]);
    // Boomerang daytime lamps, point outwards.
    kit.panels("head", [[2.325, 0.66, 0.715], [2.325, 0.75, 0.715], [2.325, 0.64, 0.895], [2.325, 0.55, 0.89]]);
    kit.panels("head", [[2.325, 0.53, 0.535], [2.325, 0.63, 0.535], [2.325, 0.75, 0.715], [2.325, 0.66, 0.715]]);
    kit.box("trim", [0.06, 1.1, 0.11], [2.29, 0, 0.45]);
    kit.box("chrome", [0.06, 0.7, 0.045], [2.3, 0, 0.385]);

    // Razor tail lamps joined by a thin bar.
    kit.box("trim", [0.03, 1.62, 0.085], [-2.295, 0, 1.04]);
    kit.box("tail", [0.02, 1.0, 0.018], [-2.318, 0, 1.055]);
    kit.panels("tail", [[-2.32, 0.45, 1.064], [-2.32, 0.8, 1.095], [-2.32, 0.82, 1.03], [-2.32, 0.45, 1.046]]);
    kit.panels("tail", [[-2.322, 0.72, 1.045], [-2.322, 0.82, 1.045], [-2.322, 0.73, 0.9]]);
    kit.box("white", [0.02, 0.52, 0.11], [-2.305, 0, 0.82]);
    kit.box("trim", [0.08, 1.5, 0.22], [-2.27, 0, 0.53]);
    kit.box("chrome", [0.04, 0.8, 0.05], [-2.305, 0, 0.44]);
    kit.boxes("tail", [0.02, 0.2, 0.03], [-2.313, 0.6, 0.58]);
    // Spoiler over the rear window.
    kit.box("trim", [0.2, 1.1, 0.03], [-1.9, 0, 1.53]);

    kit.boxes("trim", [0.08, 0.09, 0.05], [0.92, 0.9, 1.11]);
    kit.boxes("paint", [0.18, 0.17, 0.13], [0.9, 1.0, 1.16]);
    kit.wheels([FRONT_AXLE, REAR_AXLE], 0.805, 0.36, 0.235);
  },
};
