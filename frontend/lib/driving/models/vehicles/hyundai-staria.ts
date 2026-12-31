import type { Section, Vehicle } from "../kit.ts";

/** Lower body slice: sill, waist, belt. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.9, sill],
    [half * 0.99, sill + 0.14],
    [half, (sill + deck) / 2],
    [half * 0.97, deck - 0.05],
    [half * 0.91, deck],
  ],
});

const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

/** A point just outside the side glass, for pillars laid over it. */
const side = (x: number, z: number): [number, number, number] => [
  x,
  0.915 - (0.075 * (z - 1.07)) / 0.84 + 0.012,
  z,
];

export const hyundaiStaria: Vehicle = {
  id: "hyundai-staria",
  brand: "Hyundai",
  name: "Staria",
  kind: "van",
  size: [5.255, 1.995, 1.99],
  paints: [0xf2f3f4, 0x1a1c1f, 0x9aa0a8, 0x4a4f57],
  build(kit) {
    // One unbroken curve: bumper, nose, then straight into the windscreen.
    kit.loft("paint", [
      slice(-2.61, 0.95, 0.45, 1.08),
      slice(-2.4, 0.985, 0.32, 1.09),
      slice(-1.0, 0.99, 0.27, 1.07),
      slice(0.8, 0.99, 0.27, 1.07),
      slice(1.6, 0.99, 0.28, 1.16),
      slice(2.15, 0.975, 0.29, 1.15),
      slice(2.45, 0.93, 0.31, 1.06),
      slice(2.58, 0.86, 0.36, 0.93),
    ]);

    kit.loft("glass", [
      cabin(-2.58, 0.915, 0.84, 1.07, 1.88),
      cabin(0.2, 0.915, 0.84, 1.05, 1.91),
      cabin(0.8, 0.91, 0.81, 1.08, 1.86),
      cabin(1.45, 0.88, 0.8, 1.13, 1.58),
      cabin(2.05, 0.8, 0.78, 1.14, 1.18),
    ]);
    kit.loft("paint", [
      cabin(-2.61, 0.86, 0.76, 1.84, 1.94),
      cabin(-2.3, 0.865, 0.77, 1.87, 1.98),
      cabin(-0.8, 0.865, 0.77, 1.89, 1.99),
      cabin(0.3, 0.86, 0.75, 1.89, 1.975),
      cabin(0.8, 0.825, 0.72, 1.845, 1.9),
    ]);

    // Black B and C pillars, body-colour D pillar.
    for (const x of [0.35, -0.95]) {
      kit.panels("trim", [side(x - 0.06, 1.07), side(x + 0.06, 1.07), side(x + 0.03, 1.9), side(x - 0.09, 1.9)]);
    }
    kit.panels("paint", [side(-2.595, 1.07), side(-2.1, 1.07), side(-2.34, 1.89), side(-2.595, 1.89)]);

    // Thin full-width running light on the brow of the nose, on a dark band so it reads on white paint.
    kit.box("trim", [0.02, 1.7, 0.09], [2.585, 0, 0.885]);
    kit.box("head", [0.03, 1.66, 0.032], [2.601, 0, 0.89]);
    // Wide grille with the headlamps set low inside it.
    kit.box("trim", [0.04, 1.62, 0.36], [2.587, 0, 0.62]);
    for (const z of [0.52, 0.62, 0.72]) kit.box("chrome", [0.012, 1.02, 0.014], [2.608, 0, z]);
    kit.boxes("chrome", [0.015, 0.24, 0.25], [2.608, 0.66, 0.63]);
    kit.boxes("head", [0.015, 0.18, 0.07], [2.619, 0.66, 0.69]);
    kit.boxes("head", [0.015, 0.18, 0.07], [2.619, 0.66, 0.58]);
    kit.box("trim", [0.05, 1.4, 0.07], [2.58, 0, 0.405]);

    // Tall columns of square pixels up both rear corners.
    kit.boxes("trim", [0.03, 0.12, 0.86], [-2.608, 0.83, 1.33]);
    for (let i = 0; i < 9; i++) {
      kit.boxes("tail", [0.016, 0.08, 0.072], [-2.62, 0.83, 0.96 + i * 0.092]);
    }
    kit.box("trim", [0.04, 1.7, 0.2], [-2.605, 0, 0.53]);
    kit.box("white", [0.02, 0.52, 0.11], [-2.62, 0, 0.82]);
    kit.box("tail", [0.03, 0.4, 0.03], [-2.6, 0, 1.91]);

    // Wheel arches and rocker cladding.
    const axles = [1.69, -1.585];
    for (const x of axles) {
      const arc = (r: number, i: number): [number, number, number] => [
        x + r * Math.cos((Math.PI * i) / 6),
        1.0,
        0.36 + r * Math.sin((Math.PI * i) / 6),
      ];
      for (let i = 0; i < 6; i++) {
        kit.panels("trim", [arc(0.37, i), arc(0.47, i), arc(0.47, i + 1), arc(0.37, i + 1)]);
      }
    }
    kit.boxes("trim", [2.3, 0.03, 0.12], [0.05, 0.975, 0.35]);

    kit.boxes("trim", [0.14, 0.2, 0.16], [1.42, 1.04, 1.24]);
    kit.wheels(axles, 0.885, 0.36, 0.25);
  },
};
