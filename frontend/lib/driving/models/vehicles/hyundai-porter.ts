import type { Section, Vehicle } from "../kit.ts";

/** Cab rings run from the sill to the roof; every section has the same five points. */
const cab = (x: number, ring: readonly (readonly [number, number])[]): Section => ({
  x,
  ring,
});

export const hyundaiPorter: Vehicle = {
  id: "hyundai-porter",
  brand: "Hyundai",
  name: "Porter II (1-ton)",
  kind: "truck",
  size: [5.12, 1.74, 1.97],
  paints: [0xf2f3f4, 0x2d62c8, 0x8b9097],
  build(kit) {
    // Cab-over: the flat nose sits over the front axle, the cab runs back to the bed.
    kit.loft("paint", [
      cab(0.3, [[0.82, 0.4], [0.86, 0.95], [0.86, 1.5], [0.84, 1.93], [0.6, 1.97]]),
      cab(1.2, [[0.84, 0.4], [0.86, 0.95], [0.86, 1.5], [0.85, 1.92], [0.7, 1.97]]),
      cab(2.2, [[0.84, 0.4], [0.85, 0.9], [0.85, 1.5], [0.82, 1.9], [0.65, 1.97]]),
      cab(2.4, [[0.81, 0.4], [0.83, 0.85], [0.83, 1.45], [0.79, 1.85], [0.6, 1.92]]),
      cab(2.54, [[0.74, 0.42], [0.78, 0.86], [0.8, 1.0], [0.78, 1.6], [0.55, 1.8]]),
    ]);

    // Windscreen sits 1 cm proud of the flat nose; side glass 1 cm proud of the cab wall.
    kit.panel("glass", [
      [2.55, -0.7, 1.02],
      [2.55, 0.7, 1.02],
      [2.55, 0.66, 1.72],
      [2.55, -0.66, 1.72],
    ]);
    kit.panels("glass", [
      [0.7, 0.87, 1.05],
      [2.2, 0.87, 1.05],
      [2.2, 0.87, 1.6],
      [0.7, 0.87, 1.6],
    ]);

    // Headlamps sit low at the corners of the nose; a flat grille sits between them.
    kit.boxes("head", [0.03, 0.3, 0.14], [2.545, 0.6, 0.9]);
    kit.box("trim", [0.03, 0.8, 0.2], [2.545, 0, 0.92]);
    kit.box("trim", [0.12, 1.56, 0.26], [2.5, 0, 0.52]);

    // Chassis rail under the bed, then the low open bed with drop sides and tailgate.
    kit.box("trim", [4.5, 0.9, 0.16], [-0.3, 0, 0.5]);
    kit.box("trim", [2.86, 1.66, 0.05], [-1.13, 0, 0.78]);
    kit.boxes("paint", [2.86, 0.04, 0.42], [-1.13, 0.82, 1.0]);
    kit.box("paint", [0.04, 1.66, 0.42], [-2.54, 0, 1.0]);

    // Tail lamps at the top corners of the tailgate.
    kit.boxes("tail", [0.03, 0.14, 0.16], [-2.545, 0.74, 1.16]);

    // Front wheels, then a smaller rear set.
    kit.wheels([1.5], 0.74, 0.32, 0.22);
    kit.wheels([-1.14], 0.74, 0.28, 0.2);
  },
};
