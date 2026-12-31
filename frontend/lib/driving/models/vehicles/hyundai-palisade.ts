import type { Section, Vehicle } from "../kit.ts";

/** Lower body slice: sill, lower side, waist, shoulder, deck. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.9, sill],
    [half, sill + 0.14],
    [half, deck - 0.24],
    [half * 0.97, deck - 0.07],
    [half * 0.9, deck],
  ],
});

const band = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

const BELT = 1.17;
const EAVE = 1.72;

/** Point on the side glass, lifted 12 mm so pillars do not flicker. */
const side = (x: number, z: number) =>
  [x, 0.932 - ((z - BELT) / (EAVE - BELT)) * 0.11, z] as const;

export const hyundaiPalisade: Vehicle = {
  id: "hyundai-palisade",
  brand: "Hyundai",
  name: "Palisade (LX3)",
  kind: "suv",
  size: [5.06, 1.98, 1.805],
  paints: [0xf2f3f4, 0x15171a, 0x3d4a3f, 0x6d7278, 0x1f2a3c],
  build(kit) {
    // Blunt nose and tail, high flat bonnet.
    kit.loft("paint", [
      slice(-2.5, 0.91, 0.5, 1.15),
      slice(-2.3, 0.97, 0.38, BELT),
      slice(-1.4, 0.975, 0.32, BELT),
      slice(0, 0.975, 0.3, BELT),
      slice(1.25, 0.975, 0.32, BELT),
      slice(2.3, 0.96, 0.37, 1.11),
      slice(2.49, 0.92, 0.44, 1.07),
    ]);

    kit.loft("glass", [
      band(-2.47, 0.91, 0.82, BELT - 0.03, BELT),
      band(-2.3, 0.92, 0.81, BELT - 0.03, EAVE),
      band(0.5, 0.92, 0.81, BELT - 0.03, EAVE),
      band(1.3, 0.91, 0.84, BELT - 0.03, BELT),
    ]);
    kit.loft("paint", [
      band(-2.35, 0.82, 0.77, EAVE - 0.01, 1.76),
      band(-1.9, 0.83, 0.76, EAVE - 0.01, 1.795),
      band(-0.3, 0.83, 0.76, EAVE - 0.01, 1.805),
      band(0.52, 0.82, 0.74, EAVE - 0.01, 1.755),
    ]);

    // A pillar, then B and C in black, then the upright D pillar behind a wide quarter window.
    kit.panels("paint", [side(1.29, BELT), side(1.18, BELT), side(0.4, EAVE), side(0.52, EAVE)]);
    kit.panels("trim", [side(0.06, BELT), side(-0.07, BELT), side(-0.11, EAVE), side(0.02, EAVE)]);
    kit.panels("trim", [side(-1.08, BELT), side(-1.18, BELT), side(-1.24, EAVE), side(-1.14, EAVE)]);
    kit.panels("paint", [side(-2.1, BELT), side(-2.47, BELT), side(-2.3, EAVE), side(-1.84, EAVE)]);
    kit.boxes("chrome", [2.3, 0.02, 0.025], [-0.75, 0.94, BELT + 0.015]);
    kit.boxes("trim", [1.9, 0.05, 0.035], [-0.85, 0.7, 1.81 - 0.0225]);

    // Upright rectangular grille with a bright frame and slats.
    kit.box("chrome", [0.03, 1.2, 0.5], [2.495, 0, 0.79]);
    kit.box("trim", [0.03, 1.14, 0.45], [2.505, 0, 0.79]);
    for (const z of [0.65, 0.745, 0.84, 0.935]) {
      kit.box("grey", [0.012, 1.1, 0.025], [2.524, 0, z]);
    }
    // Two pairs of vertical daytime lamps stacked at each corner.
    // Dark pockets so the white lamps still read on white paint.
    kit.boxes("trim", [0.03, 0.24, 0.48], [2.49, 0.755, 0.805]);
    for (const y of [0.69, 0.82]) {
      kit.boxes("head", [0.05, 0.05, 0.2], [2.5, y, 0.91]);
      kit.boxes("head", [0.05, 0.05, 0.13], [2.5, y, 0.69]);
    }
    kit.box("trim", [0.08, 1.7, 0.16], [2.48, 0, 0.45]);
    kit.box("grey", [0.05, 1.0, 0.07], [2.5, 0, 0.41]);

    // Tall tail lamps running up the corners.
    kit.boxes("tail", [0.06, 0.09, 0.52], [-2.495, 0.83, 0.89]);
    kit.boxes("tail", [0.06, 0.04, 0.3], [-2.49, 0.73, 0.98]);
    kit.box("trim", [0.08, 1.7, 0.2], [-2.48, 0, 0.53]);
    kit.box("grey", [0.04, 1.1, 0.07], [-2.51, 0, 0.47]);
    kit.box("white", [0.02, 0.52, 0.12], [-2.506, 0, 0.86]);
    kit.box("trim", [0.3, 1.0, 0.04], [-2.38, 0, 1.74]);
    kit.box("tail", [0.03, 0.3, 0.025], [-2.53 + 0.015, 0, 1.73]);

    // Black cladding: sills and squared-off wheel arches.
    kit.boxes("trim", [2.0, 0.04, 0.17], [0.085, 0.97, 0.41]);
    for (const x of [1.57, -1.4]) {
      const arch = [
        [-0.54, 0.34],
        [-0.42, 0.78],
        [-0.22, 0.92],
        [0.22, 0.92],
        [0.42, 0.78],
        [0.54, 0.34],
      ] as const;
      for (let i = 1; i < arch.length; i++) {
        const [ax, az] = arch[i - 1];
        const [bx, bz] = arch[i];
        kit.panels("trim", [
          [x + ax, 0.99, az],
          [x + bx, 0.99, bz],
          [x + bx * 0.8, 0.99, bz - (bz > 0.5 ? 0.09 : 0)],
          [x + ax * 0.8, 0.99, az - (az > 0.5 ? 0.09 : 0)],
        ]);
      }
    }
    kit.boxes("paint", [0.18, 0.22, 0.15], [1.05, 1.07, 1.25]);
    kit.boxes("trim", [0.08, 0.1, 0.04], [1.07, 0.96, 1.2]);
    kit.wheels([1.57, -1.4], 0.855, 0.4, 0.26);
  },
};
