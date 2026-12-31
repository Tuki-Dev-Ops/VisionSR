import type { Section, Vec3, Vehicle } from "../kit.ts";

const HALF = 0.96;
const BELT = 1.32;

/** Whole-body slice: sill, lower side, belt, roof shoulder, roof. */
const slice = (
  x: number,
  half: number,
  sill: number,
  belt: number,
  shoulder: number,
  top: number,
  roof: number,
): Section => ({
  x,
  ring: [
    [half * 0.92, sill],
    [half, sill + 0.14],
    [half, belt],
    [roof + 0.06, shoulder],
    [roof, top],
  ],
});

export const ambulance: Vehicle = {
  id: "ambulance",
  brand: "119",
  name: "119 Ambulance (high-roof van)",
  kind: "emergency",
  size: [5.6, 1.95, 2.6],
  paints: [0xf4f5f6],
  build(kit) {
    kit.loft("paint", [
      slice(-2.76, 0.93, 0.48, BELT, 2.28, 2.4, 0.78),
      slice(-2.6, HALF, 0.4, BELT, 2.32, 2.45, 0.8),
      slice(1.15, HALF, 0.36, BELT, 2.3, 2.43, 0.8),
      slice(1.55, HALF, 0.36, BELT, 2.08, 2.2, 0.74),
      slice(2.3, 0.94, 0.38, 1.14, 1.2, 1.25, 0.76),
      slice(2.66, 0.88, 0.4, 0.94, 1.0, 1.04, 0.7),
      slice(2.77, 0.78, 0.44, 0.72, 0.78, 0.8, 0.62),
    ]);

    // Windscreen, laid just proud of the sloping front face.
    kit.panel("glass", [
      [2.262, -0.74, 1.325],
      [2.262, 0.74, 1.325],
      [1.612, 0.7, 2.148],
      [1.612, -0.7, 2.148],
    ]);

    /** y of the leaning upper side wall at height z, just outside the skin. */
    const wall = (z: number) => HALF - ((z - BELT) / (2.3 - BELT)) * (HALF - 0.86) + 0.012;
    const window = (x0: number, x1: number, z0: number, z1: number, lean = 0) =>
      kit.panels("glass", [
        [x0, wall(z0), z0],
        [x1, wall(z0), z0],
        [x1 - lean, wall(z1), z1],
        [x0, wall(z1), z1],
      ]);
    window(1.05, 2.0, 1.38, 1.98, 0.55); // cab door
    window(-0.05, 0.75, 1.5, 1.98); // patient compartment, sliding door
    window(-1.75, -0.95, 1.5, 1.98);

    // Door seams.
    for (const x of [0.93, -0.3, -1.45]) kit.boxes("grey", [0.018, 0.012, 0.66], [x, 0.966, 0.91]);

    // The red waist band, side and rear.
    kit.boxes("tail", [4.9, 0.02, 0.17], [-0.33, 0.967, 1.13]);
    kit.boxes("tail", [4.9, 0.02, 0.04], [-0.33, 0.967, 0.97]);
    kit.box("tail", [0.02, 1.82, 0.17], [-2.775, 0, 1.13]);

    // Rear doors: centre seam, two windows, hinges, handle.
    kit.box("trim", [0.02, 0.02, 1.8], [-2.775, 0, 1.44]);
    const rear = (part: "glass" | "tail" | "amber", size: Vec3, y: number, z: number) =>
      kit.boxes(part, size, [-2.772, y, z]);
    rear("glass", [0.022, 0.58, 0.5], 0.37, 1.76);
    rear("tail", [0.05, 0.13, 0.42], 0.83, 0.82);
    rear("amber", [0.05, 0.13, 0.12], 0.83, 1.33);
    rear("tail", [0.06, 0.22, 0.09], 0.56, 2.25);
    kit.boxes("chrome", [0.03, 0.14, 0.04], [-2.79, 0.1, 1.28]);
    kit.box("trim", [0.2, 1.84, 0.22], [-2.7, 0, 0.5]);
    kit.box("white", [0.02, 0.5, 0.11], [-2.81, 0, 0.72]);

    // Nose: grille, bumper, swept headlamps.
    kit.box("trim", [0.05, 0.84, 0.2], [2.765, 0, 0.7]);
    kit.boxes("chrome", [0.02, 0.8, 0.022], [2.795, 0, 0.7]);
    kit.box("trim", [0.14, 1.6, 0.2], [2.72, 0, 0.45]);
    kit.boxes("head", [0.12, 0.28, 0.13], [2.71, 0.6, 0.82]);
    kit.boxes("amber", [0.11, 0.08, 0.13], [2.68, 0.78, 0.82]);
    kit.boxes("tail", [0.04, 0.16, 0.06], [2.78, 0.3, 0.855]);

    // Roof light bar: red and blue halves around a clear centre.
    kit.box("trim", [0.34, 1.5, 0.06], [1.0, 0, 2.45]);
    kit.box("white", [0.3, 0.24, 0.12], [1.0, 0, 2.54]);
    kit.box("tail", [0.3, 0.62, 0.12], [1.0, 0.43, 2.54]);
    kit.box("blue", [0.3, 0.62, 0.12], [1.0, -0.43, 2.54]);
    // Warning lamps at the rear roof corners and along the upper sides.
    kit.box("tail", [0.16, 0.3, 0.09], [-2.45, 0.55, 2.47]);
    kit.box("blue", [0.16, 0.3, 0.09], [-2.45, -0.55, 2.47]);
    for (const [x, part] of [[0.45, "tail"], [-2.2, "blue"]] as const) {
      kit.boxes(part, [0.24, 0.04, 0.08], [x, wall(2.17), 2.17]);
    }

    // Mirrors on stalks.
    kit.boxes("trim", [0.07, 0.16, 0.04], [1.98, 1.0, 1.36]);
    kit.boxes("trim", [0.1, 0.13, 0.32], [1.96, 1.1, 1.48]);

    // Dark wheel arches so the tyres read against the white sides.
    for (const x of [1.8, -1.5]) {
      const arch = [0, 1, 2, 3, 4, 5, 6].map((i): Vec3 => {
        const angle = (i / 6) * Math.PI;
        return [x + 0.46 * Math.cos(angle), 0.965, 0.36 + 0.46 * Math.sin(angle)];
      });
      kit.panels("trim", arch);
    }
    kit.wheels([1.8, -1.5], 0.855, 0.36, 0.24);
  },
};
