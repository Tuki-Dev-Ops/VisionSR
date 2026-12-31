import type { Section, Vehicle } from "../kit.ts";

/** Lower body slice; raising `sill` over an axle cuts the wheel arch. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.93, sill],
    [half * 0.99, sill + 0.08],
    [half, (sill + deck) / 2 + 0.05],
    [half * 0.99, deck - 0.05],
    [half * 0.93, deck],
  ],
});

const strip = (x: number, base: number, top: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [base, z0],
    [top, z1],
  ],
});

/** Just outside the leaning side glass at height z. */
const side = (z: number) => 0.772 - 0.09375 * (z - 0.98);

export const kiaRay: Vehicle = {
  id: "kia-ray",
  brand: "Kia",
  name: "Ray (2022 facelift)",
  kind: "hatch",
  size: [3.595, 1.595, 1.7],
  paints: [0xf2f3f4, 0xd9d3c3, 0x8b9097, 0x1a1c1f, 0x9fb8c4],
  build(kit) {
    kit.loft("paint", [
      slice(-1.775, 0.75, 0.36, 0.99),
      slice(-1.69, 0.785, 0.26, 1.0),
      slice(-1.66, 0.79, 0.25, 1.0),
      slice(-1.58, 0.797, 0.54, 1.0),
      slice(-1.33, 0.797, 0.62, 1.0),
      slice(-1.08, 0.797, 0.54, 1.0),
      slice(-0.99, 0.797, 0.23, 1.0),
      slice(0.85, 0.797, 0.23, 1.0),
      slice(0.94, 0.797, 0.54, 1.0),
      slice(1.19, 0.797, 0.62, 1.0),
      slice(1.28, 0.797, 0.6, 0.99),
      slice(1.44, 0.79, 0.54, 0.95),
      slice(1.53, 0.785, 0.27, 0.93),
      slice(1.7, 0.76, 0.28, 0.88),
      slice(1.78, 0.71, 0.33, 0.81),
    ]);

    // Tall glasshouse, upright tail, steep windscreen.
    kit.loft("glass", [
      strip(-1.75, 0.755, 0.695, 0.98, 1.62),
      strip(0.62, 0.76, 0.7, 0.98, 1.62),
      strip(1.34, 0.73, 0.72, 0.97, 0.99),
    ]);
    kit.loft("paint", [
      strip(-1.775, 0.71, 0.66, 1.57, 1.65),
      strip(-1.55, 0.725, 0.67, 1.59, 1.7),
      strip(0.25, 0.725, 0.67, 1.59, 1.7),
      strip(0.68, 0.71, 0.67, 1.575, 1.635),
    ]);

    // A-pillars and the thick rear pillars.
    kit.panels("paint", [
      [1.34, side(0.99), 0.98],
      [1.23, side(0.99), 0.98],
      [0.54, side(1.61), 1.61],
      [0.66, side(1.61), 1.61],
    ]);
    kit.panels("paint", [
      [-1.76, side(0.98), 0.98],
      [-1.48, side(0.98), 0.98],
      [-1.55, side(1.61), 1.61],
      [-1.76, side(1.61), 1.61],
    ]);
    // B-pillars and the front quarter-window divider.
    kit.panels("trim", [
      [-0.3, side(0.99), 0.99],
      [-0.16, side(0.99), 0.99],
      [-0.16, side(1.6), 1.6],
      [-0.3, side(1.6), 1.6],
    ]);
    kit.panels("trim", [
      [0.79, side(0.99), 0.99],
      [0.84, side(0.99), 0.99],
      [0.6, side(1.42), 1.42],
      [0.55, side(1.42), 1.42],
    ]);

    // Door seams, and the sliding door's rail on the right (-y) side only.
    for (const x of [-0.99, -0.23, 0.86]) kit.boxes("trim", [0.014, 0.012, 0.66], [x, 0.793, 0.64]);
    kit.box("trim", [0.82, 0.022, 0.045], [-1.34, -0.797, 0.91]);
    kit.box("trim", [0.11, 0.025, 0.03], [-0.34, -0.8, 0.86]);
    kit.box("trim", [0.11, 0.025, 0.03], [-0.12, 0.8, 0.86]);
    kit.boxes("trim", [1.82, 0.02, 0.1], [-0.07, 0.792, 0.29]);

    // Face: tall corner lamps joined by a thin black band, wide lower intake.
    kit.boxes("trim", [0.035, 0.19, 0.29], [1.772, 0.555, 0.645]);
    kit.boxes("head", [0.02, 0.05, 0.25], [1.787, 0.61, 0.645]);
    kit.boxes("head", [0.02, 0.085, 0.09], [1.787, 0.52, 0.69]);
    kit.boxes("amber", [0.02, 0.07, 0.04], [1.787, 0.52, 0.55]);
    kit.box("trim", [0.022, 0.92, 0.07], [1.784, 0, 0.73]);
    kit.box("chrome", [0.012, 0.7, 0.012], [1.791, 0, 0.685]);
    kit.box("trim", [0.035, 0.98, 0.14], [1.772, 0, 0.43]);
    kit.box("grey", [0.04, 0.72, 0.035], [1.775, 0, 0.36]);

    // Vertical tail lamps up the corners.
    kit.boxes("tail", [0.045, 0.1, 0.6], [-1.775, 0.68, 1.16]);
    kit.boxes("white", [0.012, 0.06, 0.08], [-1.7915, 0.68, 1.02]);
    kit.box("trim", [0.03, 1.38, 0.18], [-1.773, 0, 0.45]);
    kit.box("white", [0.02, 0.48, 0.11], [-1.782, 0, 0.72]);
    kit.box("tail", [0.02, 0.3, 0.035], [-1.775, 0, 1.64]);
    kit.box("trim", [0.02, 0.4, 0.03], [-1.765, 0.12, 1.08]);

    kit.boxes("trim", [0.08, 0.09, 0.05], [1.0, 0.78, 1.04]);
    kit.boxes("paint", [0.12, 0.16, 0.15], [0.98, 0.875, 1.1]);
    // Roof rails are absent on the Ray; only the antenna breaks the flat roof.
    kit.box("trim", [0.16, 0.04, 0.02], [-1.3, 0, 1.69]);
    kit.wheels([1.19, -1.33], 0.7, 0.29, 0.18);
  },
};
