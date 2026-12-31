import type { Section, Vec2, Vehicle } from "../kit.ts";

/** Lower body slice; raising `sill` over an axle cuts the wheel arch. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.96, sill],
    [half, sill + 0.07],
    [half, (sill + deck) / 2 + 0.03],
    [half * 0.95, deck - 0.05],
    [half * 0.8, deck],
  ],
});

/** Greenhouse stations: x, half width at base and top, z at base and top. */
const GLASS = [
  [-2.02, 0.66, 0.62, 1.0, 1.04],
  [-1.5, 0.79, 0.6, 0.98, 1.22],
  [-0.95, 0.83, 0.59, 0.96, 1.365],
  [-0.2, 0.85, 0.6, 0.93, 1.425],
  [0.3, 0.84, 0.59, 0.91, 1.375],
  [1.3, 0.77, 0.72, 0.87, 0.9],
] as const;

export const kiaK5: Vehicle = {
  id: "kia-k5",
  brand: "Kia",
  name: "K5 (DL3 facelift)",
  kind: "sedan",
  size: [4.905, 1.86, 1.445],
  paints: [0xf2f3f4, 0x17191c, 0x80868e, 0x233350, 0x8e1f26],
  build(kit) {
    kit.loft("paint", [
      slice(-2.435, 0.77, 0.42, 1.02),
      slice(-2.25, 0.87, 0.3, 1.04),
      slice(-1.83, 0.925, 0.22, 1.01),
      slice(-1.73, 0.93, 0.58, 1.01),
      slice(-1.57, 0.93, 0.71, 1.01),
      slice(-1.37, 0.93, 0.74, 1.0),
      slice(-1.17, 0.93, 0.71, 0.99),
      slice(-1.01, 0.93, 0.58, 0.98),
      slice(-0.91, 0.925, 0.2, 0.975),
      slice(0, 0.91, 0.2, 0.94),
      slice(1.02, 0.925, 0.2, 0.9),
      slice(1.12, 0.93, 0.58, 0.89),
      slice(1.28, 0.93, 0.71, 0.875),
      slice(1.48, 0.93, 0.73, 0.855),
      slice(1.68, 0.92, 0.71, 0.825),
      slice(1.84, 0.91, 0.56, 0.8),
      slice(1.94, 0.9, 0.23, 0.785),
      slice(2.28, 0.85, 0.24, 0.72),
      slice(2.435, 0.78, 0.26, 0.66),
    ]);

    kit.loft(
      "glass",
      GLASS.map(([x, base, top, z0, z1]): Section => ({ x, ring: [[base, z0], [top, z1]] })),
    );
    const roof = (x: number, half: number, z0: number, z1: number): Section => ({
      x,
      ring: [[half, z0], [half - 0.05, z1]],
    });
    kit.loft("paint", [
      roof(-0.95, 0.595, 1.35, 1.38),
      roof(-0.2, 0.605, 1.415, 1.445),
      roof(0.3, 0.595, 1.365, 1.39),
    ]);

    // The chrome blade runs from the A-pillar along the roof edge and on down the rear glass.
    for (let i = 1; i < GLASS.length; i++) {
      const [x0, , t0, , z0] = GLASS[i - 1];
      const [x1, , t1, , z1] = GLASS[i];
      const wide = i < 4 ? 0.055 : 0.03;
      kit.panels("chrome", [
        [x0, t0 + 0.022, z0 + 0.008],
        [x1, t1 + 0.022, z1 + 0.008],
        [x1, t1 + 0.032, z1 - wide],
        [x0, t0 + 0.032, z0 - wide],
      ]);
    }
    // Painted sail panel and black B-pillar, laid just outside the side glass.
    kit.panels("paint", [
      [-2.02, 0.674, 1.0],
      [-1.35, 0.822, 0.98],
      [-1.5, 0.648, 1.17],
    ]);
    kit.panels("trim", [
      [-0.3, 0.862, 0.935],
      [-0.16, 0.862, 0.935],
      [-0.24, 0.625, 1.37],
      [-0.36, 0.625, 1.37],
    ]);
    kit.panels("chrome", [
      [-1.35, 0.85, 0.99],
      [1.0, 0.82, 0.915],
      [1.0, 0.82, 0.89],
      [-1.35, 0.85, 0.96],
    ]);
    kit.boxes("trim", [1.9, 0.02, 0.1], [0.05, 0.925, 0.27]);

    // Front: slim upper slot, wide lower intake, and the Z-shaped star-map running lamps.
    const front = (part: "head" | "trim", points: readonly Vec2[], x = 2.445) =>
      kit.panels(part, points.map(([y, z]) => [x, y, z] as const));
    front("trim", [[0, 0.52], [0.44, 0.53], [0.66, 0.63], [0, 0.63]], 2.445);
    front("trim", [[0, 0.29], [0.68, 0.29], [0.56, 0.45], [0, 0.45]], 2.445);
    front("trim", [[0.33, 0.555], [0.5, 0.45], [0.76, 0.445], [0.745, 0.652], [0.33, 0.632]], 2.444);
    front("trim", [[0.66, 0.31], [0.76, 0.31], [0.75, 0.445], [0.66, 0.445]], 2.443);
    front("head", [[0.36, 0.585], [0.72, 0.6], [0.71, 0.637], [0.36, 0.612]], 2.452);
    front("head", [[0.66, 0.605], [0.72, 0.6], [0.59, 0.485], [0.53, 0.49]], 2.453);
    front("head", [[0.53, 0.49], [0.59, 0.485], [0.75, 0.47], [0.74, 0.505]], 2.454);
    front("head", [[0.7, 0.33], [0.75, 0.33], [0.74, 0.43], [0.69, 0.43]]);
    // The lamp wraps round the corner onto the wing.
    kit.panels("head", [
      [2.437, 0.73, 0.648],
      [2.14, 0.887, 0.67],
      [2.14, 0.897, 0.63],
      [2.437, 0.78, 0.58],
    ]);

    // Tail: full-width bar, broken into dashes across the middle, Z hooks at the ends.
    const rear = (part: "tail" | "trim" | "white", points: readonly Vec2[], x = -2.446) =>
      kit.panels(part, points.map(([y, z]) => [x, y, z] as const));
    rear("tail", [[0.42, 0.89], [0.75, 0.89], [0.73, 0.945], [0.42, 0.935]]);
    for (const y of [0.04, 0.14, 0.24, 0.34]) {
      rear("tail", [[y - 0.03, 0.895], [y + 0.03, 0.895], [y + 0.03, 0.93], [y - 0.03, 0.93]]);
    }
    rear("tail", [[0.68, 0.9], [0.75, 0.9], [0.62, 0.78], [0.55, 0.78]], -2.448);
    rear("tail", [[0.55, 0.775], [0.75, 0.775], [0.75, 0.81], [0.58, 0.81]], -2.45);
    rear("trim", [[0, 0.43], [0.7, 0.43], [0.62, 0.6], [0, 0.6]]);
    rear("white", [[0, 0.64], [0.26, 0.64], [0.26, 0.755], [0, 0.755]]);
    kit.boxes("chrome", [0.04, 0.24, 0.05], [-2.432, 0.42, 0.47]);
    kit.panels("tail", [
      [-2.437, 0.762, 0.945],
      [-2.12, 0.897, 0.95],
      [-2.12, 0.901, 0.915],
      [-2.437, 0.787, 0.89],
    ]);

    kit.boxes("trim", [0.08, 0.12, 0.04], [0.85, 0.9, 0.94]);
    kit.boxes("paint", [0.18, 0.14, 0.12], [0.85, 1.0, 0.98]);
    kit.wheels([1.48, -1.37], 0.822, 0.34, 0.22);
  },
};
