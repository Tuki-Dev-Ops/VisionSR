import type { Section, Vec3, Vehicle } from "../kit.ts";

const slice = (x: number, half: number, sill: number, deck: number): Section => {
  const waist = Math.max(sill + 0.05, Math.min(0.66, deck - 0.1));
  return {
    x,
    ring: [
      [half * 0.9, sill],
      [half * 0.99, Math.min(sill + 0.12, waist - 0.02)],
      [half, waist],
      [half * 0.95, deck - 0.06],
      [half * 0.8, deck],
    ],
  };
};

const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

export const hyundaiAvante: Vehicle = {
  id: "hyundai-avante",
  brand: "Hyundai",
  name: "Avante (CN7 facelift)",
  kind: "sedan",
  size: [4.71, 1.825, 1.42],
  paints: [0xf2f3f4, 0x1a1c1f, 0x8b9097, 0x3a4a5c],
  build(kit) {
    // Sills jump up round each axle to open the wheel arches.
    kit.loft("paint", [
      slice(-2.33, 0.76, 0.42, 1.02),
      slice(-2.12, 0.85, 0.3, 1.07),
      slice(-1.73, 0.89, 0.25, 1.05),
      slice(-1.57, 0.9, 0.62, 1.04),
      slice(-1.3, 0.902, 0.69, 1.02),
      slice(-1.03, 0.902, 0.62, 1.0),
      slice(-0.87, 0.902, 0.2, 0.99),
      slice(0.2, 0.902, 0.19, 0.94),
      slice(0.99, 0.902, 0.2, 0.93),
      slice(1.15, 0.9, 0.62, 0.91),
      slice(1.42, 0.895, 0.69, 0.86),
      slice(1.69, 0.885, 0.62, 0.82),
      slice(1.85, 0.87, 0.24, 0.79),
      slice(2.15, 0.82, 0.24, 0.72),
      slice(2.33, 0.72, 0.27, 0.66),
    ]);
    // Wheel wells, so the arches cannot be seen through.
    for (const x of [1.42, -1.3]) kit.box("trim", [0.62, 1.3, 0.44], [x, 0, 0.5]);
    kit.boxes("trim", [1.9, 0.03, 0.09], [0.06, 0.885, 0.24]);

    // Fast roof that runs almost to the tail.
    kit.loft("glass", [
      cabin(-1.85, 0.7, 0.66, 1.03, 1.07),
      cabin(-1.0, 0.8, 0.6, 0.98, 1.33),
      cabin(-0.25, 0.82, 0.6, 0.95, 1.4),
      cabin(0.25, 0.82, 0.59, 0.92, 1.36),
      cabin(1.2, 0.77, 0.72, 0.87, 0.91),
    ]);
    kit.loft("paint", [
      cabin(-1.45, 0.61, 0.54, 1.2, 1.235),
      cabin(-0.95, 0.615, 0.55, 1.33, 1.365),
      cabin(-0.3, 0.615, 0.555, 1.39, 1.42),
      cabin(0.25, 0.605, 0.545, 1.355, 1.385),
    ]);
    // C-pillar flowing into the boot lid, and the black B-pillar.
    kit.panels("paint", [
      [-2.0, 0.73, 1.05],
      [-1.35, 0.83, 1.0],
      [-0.95, 0.63, 1.34],
      [-1.35, 0.625, 1.24],
    ]);
    kit.panels("trim", [
      [-0.3, 0.835, 0.96],
      [-0.16, 0.835, 0.95],
      [-0.25, 0.615, 1.39],
      [-0.34, 0.615, 1.39],
    ]);

    // Z-shaped door crease: a lit ridge with a shadow line under it, three strokes.
    const side = (x: number, z: number, out: number): Vec3 => {
      const y = z <= 0.66 ? 0.902 : 0.902 - ((z - 0.66) / 0.28) * 0.045;
      return [x, y + out, z];
    };
    const crease = (x0: number, z0: number, x1: number, z1: number) => {
      kit.panels("paint", [
        side(x0, z0 + 0.07, 0.003),
        side(x1, z1 + 0.07, 0.003),
        side(x1, z1, 0.022),
        side(x0, z0, 0.022),
      ]);
      kit.panels("trim", [
        side(x0, z0, 0.022),
        side(x1, z1, 0.022),
        side(x1, z1 - 0.022, 0.006),
        side(x0, z0 - 0.022, 0.006),
      ]);
    };
    crease(1.05, 0.76, -0.55, 0.53);
    crease(-0.55, 0.53, 0.85, 0.34);
    crease(-0.55, 0.53, -1.2, 0.82);

    // Wide, low grille.
    kit.panel("trim", [
      [2.343, -0.6, 0.54],
      [2.343, 0.6, 0.54],
      [2.343, 0.69, 0.43],
      [2.343, 0.5, 0.29],
      [2.343, -0.5, 0.29],
      [2.343, -0.69, 0.43],
    ]);
    for (const z of [0.36, 0.44]) kit.box("grey", [0.012, 0.9, 0.012], [2.35, 0, z]);
    // Slim lamps in dark housings that sweep back into the wings, joined by a dark brow.
    kit.box("trim", [0.02, 0.8, 0.028], [2.345, 0, 0.6]);
    kit.panels("trim", [
      [2.344, 0.32, 0.555],
      [2.344, 0.32, 0.625],
      [2.344, 0.74, 0.675],
      [2.344, 0.72, 0.5],
    ]);
    kit.panels("trim", [
      [2.344, 0.74, 0.675],
      [2.14, 0.735, 0.71],
      [2.344, 0.72, 0.5],
    ]);
    kit.panels("head", [
      [2.356, 0.36, 0.585],
      [2.356, 0.36, 0.615],
      [2.356, 0.71, 0.655],
      [2.356, 0.69, 0.595],
    ]);
    kit.panels("head", [
      [2.356, 0.71, 0.655],
      [2.16, 0.745, 0.695],
      [2.356, 0.69, 0.595],
    ]);
    kit.box("trim", [0.05, 1.1, 0.04], [2.33, 0, 0.27]);

    // H-shaped, full-width tail lamp.
    kit.box("trim", [0.02, 1.48, 0.11], [-2.335, 0, 0.87]);
    kit.box("tail", [0.025, 1.34, 0.04], [-2.35, 0, 0.87]);
    kit.boxes("tail", [0.045, 0.07, 0.24], [-2.35, 0.69, 0.87]);
    kit.boxes("tail", [0.035, 0.13, 0.04], [-2.345, 0.575, 0.87 + 0.045]);
    kit.box("paint", [0.12, 1.4, 0.03], [-2.11, 0, 1.08]);
    kit.box("trim", [0.05, 1.24, 0.17], [-2.325, 0, 0.51]);
    kit.box("white", [0.02, 0.5, 0.11], [-2.343, 0, 0.71]);

    kit.boxes("paint", [0.15, 0.18, 0.11], [0.82, 0.93, 1.0]);
    kit.boxes("trim", [0.08, 0.1, 0.03], [0.85, 0.84, 0.95]);
    kit.wheels([1.42, -1.3], 0.8, 0.325, 0.21);
  },
};
