import type { Section, Vehicle } from "../kit.ts";

/** Cab slice across the body at one x: sill, shoulder, roof. Half-width in metres. */
const slice = (x: number, half: number, sill: number, roof: number): Section => ({
  x,
  ring: [
    [half * 0.9, sill],
    [half * 0.98, sill + 0.08],
    [half, (sill + roof) / 2],
    [half * 0.97, roof - 0.06],
    [half * 0.8, roof],
  ],
});

export const kiaBongo: Vehicle = {
  id: "kia-bongo",
  brand: "Kia",
  name: "Bongo III with cargo box",
  kind: "truck",
  size: [5.2, 1.74, 2.6],
  paints: [0xf2f3f4, 0xd9dce0, 0x8b9097, 0x1a1c1f],
  build(kit) {
    // Flat-nosed cab-over cab. Sections run rear to front; the last one is the flat face.
    kit.loft("paint", [
      slice(0.2, 0.84, 0.42, 2.05),
      slice(0.9, 0.85, 0.42, 2.07),
      slice(1.6, 0.85, 0.44, 2.05),
      slice(2.25, 0.84, 0.47, 2.02),
      slice(2.6, 0.82, 0.5, 2.0),
    ]);

    // Windscreen on the flat face, offset 12 mm so it does not sit coplanar with it.
    kit.panel("glass", [
      [2.612, 0.66, 1.02],
      [2.612, 0.7, 1.8],
      [2.612, -0.7, 1.8],
      [2.612, -0.66, 1.02],
    ]);
    // Side windows, proud of the body by 15 mm.
    kit.panels("glass", [
      [2.2, 0.865, 1.0],
      [2.2, 0.865, 1.75],
      [0.5, 0.865, 1.85],
      [0.5, 0.865, 1.0],
    ]);

    // Square headlights low on the face, grille between them, bumper below.
    kit.boxes("head", [0.03, 0.28, 0.2], [2.585, 0.66, 0.85]);
    kit.box("trim", [0.03, 0.8, 0.2], [2.585, 0, 0.85]);
    kit.box("trim", [0.04, 1.6, 0.18], [2.575, 0, 0.5]);

    // Aluminium cargo box: white, square, from just behind the cab to the rear.
    kit.box("white", [2.83, 1.74, 1.85], [-1.165, 0, 1.675]);
    // Rear lamps on the top corners of the box.
    kit.boxes("tail", [0.03, 0.2, 0.4], [-2.585, 0.68, 2.1]);
    kit.box("trim", [0.04, 1.6, 0.16], [-2.575, 0, 0.42]);

    // Chassis rail under both bodies, visible in the gap under the box.
    kit.box("trim", [5.0, 1.4, 0.22], [0, 0, 0.42]);

    kit.wheels([1.31, -1.31], 0.72, 0.36, 0.22);
  },
};
