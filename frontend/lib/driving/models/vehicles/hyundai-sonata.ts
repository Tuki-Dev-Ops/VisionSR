import type { Section, Vehicle } from "../kit.ts";

/** Lower body slice: sill, waist, shoulder, deck. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.86, sill],
    [half * 0.98, sill + 0.12],
    [half, (sill + deck) / 2],
    [half * 0.95, deck - 0.05],
    [half * 0.8, deck],
  ],
});

export const hyundaiSonata: Vehicle = {
  id: "hyundai-sonata",
  brand: "Hyundai",
  name: "Sonata (DN8 facelift)",
  kind: "sedan",
  size: [4.91, 1.86, 1.445],
  paints: [0xf2f3f4, 0x1a1c1f, 0x8b9097, 0x2b3646],
  build(kit) {
    kit.loft("paint", [
      slice(-2.44, 0.74, 0.42, 0.98),
      slice(-2.25, 0.87, 0.28, 1.03),
      slice(-1.4, 0.93, 0.22, 1.0),
      slice(0, 0.93, 0.2, 0.95),
      slice(1.0, 0.93, 0.22, 0.92),
      slice(1.9, 0.89, 0.24, 0.8),
      slice(2.3, 0.78, 0.28, 0.68),
      slice(2.44, 0.6, 0.36, 0.58),
    ]);

    // Cabin: glass all round, with a painted roof laid over it.
    const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
      x,
      ring: [
        [base, z0],
        [top, z1],
      ],
    });
    kit.loft("glass", [
      cabin(-2.0, 0.7, 0.68, 0.99, 1.0),
      cabin(-1.05, 0.82, 0.6, 0.97, 1.37),
      cabin(-0.2, 0.84, 0.62, 0.94, 1.43),
      cabin(0.35, 0.84, 0.6, 0.92, 1.38),
      cabin(1.3, 0.78, 0.74, 0.86, 0.88),
    ]);
    kit.loft("paint", [
      cabin(-1.15, 0.6, 0.55, 1.33, 1.37),
      cabin(-0.3, 0.64, 0.58, 1.42, 1.445),
      cabin(0.3, 0.62, 0.56, 1.38, 1.405),
    ]);
    // C-pillars.
    kit.panels("paint", [
      [-1.95, 0.72, 1.0],
      [-1.45, 0.83, 0.99],
      [-1.0, 0.63, 1.37],
      [-1.2, 0.61, 1.32],
    ]);

    // The full-width light bar is what makes this car recognisable from ahead.
    kit.box("head", [0.05, 1.3, 0.035], [2.37, 0, 0.67]);
    kit.boxes("head", [0.1, 0.22, 0.09], [2.28, 0.63, 0.52]);
    kit.box("trim", [0.08, 1.15, 0.2], [2.42, 0, 0.42]);
    // H-shaped tail lamp.
    kit.box("tail", [0.05, 1.5, 0.045], [-2.42, 0, 0.88]);
    kit.boxes("tail", [0.08, 0.07, 0.2], [-2.38, 0.72, 0.84]);
    kit.box("trim", [0.08, 1.3, 0.16], [-2.42, 0, 0.42]);
    kit.box("white", [0.03, 0.5, 0.11], [-2.47, 0, 0.66]);
    kit.boxes("paint", [0.16, 0.18, 0.12], [0.75, 1.0, 0.98]);
    kit.wheels([1.44, -1.4], 0.83, 0.34);
  },
};
