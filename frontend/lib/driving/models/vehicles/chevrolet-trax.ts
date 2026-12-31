import type { Section, Vehicle } from "../kit.ts";

/** Body slice: bottom edge, cladding, shoulder, deck. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.9, sill],
    [half * 0.99, sill + 0.08],
    [half, deck - 0.22],
    [half * 0.95, deck - 0.07],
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

export const chevroletTrax: Vehicle = {
  id: "chevrolet-trax",
  brand: "Chevrolet",
  name: "Trax Crossover (2023)",
  kind: "suv",
  size: [4.54, 1.825, 1.56],
  paints: [0xf2f3f4, 0x1a1c1f, 0x8b9097, 0x9b1f26, 0x34506b],
  build(kit) {
    // The sill rises over each axle so the wheels sit in real arches.
    kit.loft("paint", [
      slice(-2.23, 0.78, 0.44, 1.07),
      slice(-2.05, 0.88, 0.36, 1.1),
      slice(-1.79, 0.9125, 0.42, 1.1),
      slice(-1.62, 0.9125, 0.72, 1.09),
      slice(-1.1, 0.9125, 0.72, 1.06),
      slice(-0.9, 0.89, 0.27, 1.04),
      slice(0, 0.875, 0.27, 1.0),
      slice(0.92, 0.89, 0.27, 0.99),
      slice(1.12, 0.91, 0.72, 0.98),
      slice(1.62, 0.91, 0.72, 0.95),
      slice(1.82, 0.9, 0.38, 0.94),
      slice(2.12, 0.86, 0.32, 0.93),
      slice(2.23, 0.77, 0.36, 0.89),
    ]);
    // Closes the view through the arches.
    kit.box("trim", [3.6, 1.24, 0.5], [0, 0, 0.55]);
    for (const x of [1.37, -1.36]) {
      // Black arch cladding, proud of the body side.
      const arc = [
        [-0.47, 0.34, -0.4, 0.34],
        [-0.36, 0.7, -0.3, 0.65],
        [-0.17, 0.8, -0.14, 0.73],
        [0.17, 0.8, 0.14, 0.73],
        [0.36, 0.7, 0.3, 0.65],
        [0.47, 0.34, 0.4, 0.34],
      ];
      for (let i = 1; i < arc.length; i++) {
        const [ax, az, bx, bz] = arc[i - 1];
        const [cx, cz, dx, dz] = arc[i];
        kit.panels("trim", [
          [x + ax, 0.925, az],
          [x + cx, 0.925, cz],
          [x + dx, 0.925, dz],
          [x + bx, 0.925, bz],
        ]);
      }
    }
    kit.boxes("trim", [1.82, 0.04, 0.14], [0, 0.875, 0.34]);

    // Fast roofline: long windscreen, roof falling toward a raked hatch.
    kit.loft("glass", [
      cabin(-2.17, 0.72, 0.7, 1.07, 1.11),
      cabin(-1.6, 0.8, 0.62, 1.06, 1.42),
      cabin(-0.3, 0.82, 0.64, 0.99, 1.53),
      cabin(0.25, 0.82, 0.62, 0.98, 1.49),
      cabin(1.22, 0.78, 0.74, 0.95, 0.98),
    ]);
    kit.loft("paint", [
      cabin(-1.8, 0.62, 0.55, 1.33, 1.38),
      cabin(-1.3, 0.65, 0.58, 1.47, 1.5),
      cabin(-0.3, 0.66, 0.6, 1.525, 1.56),
      cabin(0.25, 0.64, 0.57, 1.485, 1.515),
    ]);
    kit.boxes("trim", [1.5, 0.04, 0.03], [-0.6, 0.53, 1.555]);
    // A-, B- and C-pillars.
    kit.panels("paint", [
      [1.22, 0.79, 0.955],
      [1.1, 0.8, 0.96],
      [0.2, 0.645, 1.5],
      [0.26, 0.63, 1.5],
    ]);
    kit.panels("trim", [
      [-0.3, 0.832, 0.99],
      [-0.18, 0.832, 0.99],
      [-0.26, 0.652, 1.53],
      [-0.36, 0.652, 1.53],
    ]);
    kit.panels("paint", [
      [-2.12, 0.745, 1.09],
      [-1.35, 0.832, 1.045],
      [-1.55, 0.655, 1.45],
      [-1.75, 0.66, 1.34],
    ]);
    kit.box("paint", [0.2, 1.16, 0.035], [-1.72, 0, 1.415]);

    // Thin daytime lamps on top, the real headlamps low in the bumper corners.
    kit.boxes("head", [0.06, 0.36, 0.035], [2.24, 0.48, 0.845]);
    kit.boxes("trim", [0.04, 0.4, 0.075], [2.23, 0.48, 0.845]);
    kit.boxes("trim", [0.05, 0.25, 0.2], [2.23, 0.585, 0.63]);
    kit.boxes("head", [0.03, 0.15, 0.09], [2.252, 0.585, 0.65]);
    // Split grille: slim upper slot, bar in body colour, big lower mouth.
    kit.box("trim", [0.05, 0.56, 0.1], [2.23, 0, 0.815]);
    kit.box("chrome", [0.03, 0.58, 0.022], [2.252, 0, 0.75]);
    kit.panel("trim", [
      [2.245, -0.4, 0.69],
      [2.245, 0.4, 0.69],
      [2.245, 0.52, 0.42],
      [2.245, -0.52, 0.42],
    ]);
    kit.box("grey", [0.03, 0.8, 0.04], [2.25, 0, 0.4]);

    kit.boxes("tail", [0.05, 0.34, 0.075], [-2.228, 0.55, 0.97]);
    kit.boxes("tail", [0.22, 0.04, 0.075], [-2.12, 0.865, 0.97]);
    kit.box("tail", [0.2, 0.3, 0.025], [-1.83, 0, 1.385]);
    kit.box("trim", [0.06, 1.36, 0.24], [-2.22, 0, 0.53]);
    kit.box("grey", [0.03, 0.8, 0.06], [-2.255, 0, 0.47]);
    kit.box("white", [0.03, 0.5, 0.11], [-2.24, 0, 0.8]);

    kit.boxes("paint", [0.15, 0.2, 0.12], [0.88, 0.97, 1.07]);
    kit.boxes("trim", [0.07, 0.12, 0.05], [0.9, 0.88, 1.02]);
    kit.wheels([1.37, -1.36], 0.795, 0.345);
  },
};
