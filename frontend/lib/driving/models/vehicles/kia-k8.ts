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

/** Cabin slice: belt line to roof edge. */
const cabin = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

export const kiaK8: Vehicle = {
  id: "kia-k8",
  brand: "Kia",
  name: "K8 (GL3 facelift)",
  kind: "sedan",
  size: [5.05, 1.88, 1.48],
  paints: [0xf2f3f4, 0x17191d, 0x6f747b, 0x22304a],
  build(kit) {
    kit.loft("paint", [
      slice(-2.505, 0.81, 0.4, 0.99),
      slice(-2.3, 0.9, 0.27, 1.07),
      slice(-1.55, 0.94, 0.22, 1.05),
      slice(0, 0.94, 0.2, 0.98),
      slice(1.1, 0.94, 0.22, 0.94),
      slice(2.0, 0.92, 0.23, 0.85),
      slice(2.39, 0.87, 0.26, 0.77),
      slice(2.495, 0.8, 0.31, 0.73),
    ]);

    // Fastback greenhouse: one long fall from the roof into a short boot lid.
    kit.loft("glass", [
      cabin(-1.95, 0.72, 0.7, 1.04, 1.06),
      cabin(-1.0, 0.83, 0.62, 1.01, 1.38),
      cabin(-0.15, 0.85, 0.63, 0.97, 1.465),
      cabin(0.45, 0.85, 0.61, 0.95, 1.41),
      cabin(1.38, 0.79, 0.75, 0.9, 0.93),
    ]);
    kit.loft("paint", [
      cabin(-1.12, 0.62, 0.55, 1.35, 1.39),
      cabin(-0.2, 0.65, 0.59, 1.45, 1.48),
      cabin(0.42, 0.63, 0.57, 1.405, 1.43),
    ]);
    // C-pillars, B-pillars and the chrome strip that kinks up behind the rear window.
    kit.panels("paint", [
      [-1.93, 0.74, 1.05],
      [-1.42, 0.84, 1.03],
      [-0.95, 0.66, 1.39],
      [-1.2, 0.66, 1.31],
    ]);
    kit.panels("trim", [
      [-0.2, 0.865, 0.97],
      [-0.08, 0.865, 0.97],
      [-0.1, 0.66, 1.45],
      [-0.2, 0.66, 1.45],
    ]);
    kit.panels("chrome", [
      [1.15, 0.855, 0.955],
      [-1.35, 0.865, 1.04],
      [-1.55, 0.85, 1.12],
      [-1.38, 0.865, 1.075],
      [1.15, 0.855, 0.98],
    ]);

    // Body-coloured grille: a wide field of short dark slots, no frame.
    for (const [z, half] of [[0.67, 0.5], [0.6, 0.47], [0.53, 0.44]] as const) {
      for (let y = -half; y <= half + 0.001; y += half / 3.5) {
        kit.box("trim", [0.015, 0.09, 0.028], [2.515, y, z]);
      }
    }
    // Star-map lamps: a tall bar at each corner with two branches reaching inward.
    // The dark housing is what keeps them visible on a white car.
    kit.boxes("trim", [0.02, 0.13, 0.38], [2.498, 0.675, 0.54]);
    kit.boxes("head", [0.03, 0.05, 0.34], [2.51, 0.705, 0.54]);
    kit.boxes("head", [0.022, 0.15, 0.035], [2.514, 0.62, 0.69]);
    kit.boxes("head", [0.022, 0.09, 0.03], [2.514, 0.645, 0.55]);
    kit.boxes("trim", [0.01, 0.12, 0.06], [2.498, 0.57, 0.69]);
    kit.box("trim", [0.03, 1.2, 0.09], [2.505, 0, 0.38]);
    kit.box("chrome", [0.02, 0.9, 0.015], [2.517, 0, 0.445]);

    // Tail: one thin bar across the boot, dropping at both corners.
    kit.box("tail", [0.03, 1.5, 0.04], [-2.51, 0, 0.9]);
    kit.boxes("tail", [0.035, 0.06, 0.24], [-2.508, 0.72, 0.8]);
    kit.boxes("tail", [0.02, 0.12, 0.035], [-2.515, 0.63, 0.7]);
    kit.box("trim", [0.03, 1.4, 0.15], [-2.51, 0, 0.47]);
    kit.boxes("chrome", [0.02, 0.28, 0.035], [-2.524, 0.45, 0.45]);
    kit.box("white", [0.02, 0.5, 0.11], [-2.515, 0, 0.72]);

    kit.boxes("paint", [0.16, 0.19, 0.11], [0.82, 0.975, 1.02]);
    kit.boxes("trim", [0.07, 0.14, 0.04], [0.85, 0.89, 0.98]);
    kit.boxes("trim", [2.1, 0.03, 0.1], [0.09, 0.925, 0.27]);

    const axles = [1.535, -1.36];
    // Dark wheel arches, just inside the tyre face so they read as a gap round the wheel.
    for (const x of axles) {
      const arc = (r: number) =>
        Array.from({ length: 9 }, (_, i) => {
          const a = (i / 8) * Math.PI;
          return [x + r * Math.cos(a), 0.945, 0.355 + r * Math.sin(a)] as const;
        });
      const outer = arc(0.43);
      const inner = arc(0.34);
      for (let i = 0; i < 8; i++) {
        kit.panels("trim", [inner[i], outer[i], outer[i + 1], inner[i + 1]]);
      }
    }
    kit.wheels(axles, 0.84, 0.355, 0.24);
  },
};
