import type { Section, Vec2, Vec3, Vehicle } from "../kit.ts";

/** [x, half width, sill, crease, shoulder, deck]; `crease` climbs diagonally over the doors. */
type Station = readonly [number, number, number, number, number, number];

const BODY: readonly Station[] = [
  [-2.3, 0.8, 0.46, 0.74, 1.0, 1.04],
  [-2.2, 0.885, 0.34, 0.8, 1.04, 1.08],
  [-1.96, 0.912, 0.27, 0.84, 1.05, 1.09],
  [-1.52, 0.912, 0.24, 0.85, 1.05, 1.08],
  [-1.02, 0.945, 0.21, 0.82, 1.03, 1.06],
  [-0.1, 0.945, 0.2, 0.62, 1.01, 1.04],
  [0.86, 0.94, 0.21, 0.4, 0.99, 1.03],
  [1.06, 0.912, 0.22, 0.42, 0.98, 1.03],
  [1.48, 0.912, 0.24, 0.5, 0.94, 1.0],
  [1.95, 0.905, 0.25, 0.5, 0.88, 0.93],
  [2.2, 0.86, 0.28, 0.5, 0.82, 0.86],
  [2.3, 0.77, 0.36, 0.5, 0.77, 0.8],
];

const ring = ([, half, sill, crease, shoulder, deck]: Station): Vec2[] => [
  [half * 0.86, sill],
  [half - 0.02, sill + 0.07],
  [half - 0.04, crease - 0.045],
  [half, crease],
  [half - 0.02, shoulder - 0.05],
  [half - 0.08, shoulder],
  [half * 0.6, deck],
];

const cabin = (
  x: number,
  base: Vec2,
  rail: Vec2,
  crown: Vec2,
): Section => ({ x, ring: [base, rail, crown] });

/** Outside of the side glass, which is one flat plane between the A and C pillars. */
const side = (x: number, z: number): Vec3 => [x, 0.862 - (z - 1.0) * 0.4, z];

const FRONT_AXLE = 1.48;
const REAR_AXLE = -1.52;
const TYRE = 0.369;

export const hyundaiIoniq5: Vehicle = {
  id: "hyundai-ioniq5",
  brand: "Hyundai",
  name: "Ioniq 5",
  kind: "suv",
  size: [4.655, 1.89, 1.605],
  paints: [0xb4b8bb, 0xf0f1f0, 0x1b1d20, 0x5d6b66, 0x76797c],
  build(kit) {
    kit.loft("paint", BODY.map((station) => ({ x: station[0], ring: ring(station) })));

    kit.loft("glass", [
      cabin(-2.22, [0.76, 1.03], [0.72, 1.08], [0.5, 1.09]),
      cabin(-1.8, [0.85, 1.0], [0.65, 1.5], [0.5, 1.54]),
      cabin(-0.2, [0.85, 1.0], [0.65, 1.5], [0.5, 1.575]),
      cabin(0.3, [0.85, 1.0], [0.65, 1.5], [0.5, 1.545]),
      cabin(1.22, [0.79, 0.99], [0.75, 1.02], [0.5, 1.04]),
    ]);
    // Roof, running on past the glass as the hatch spoiler.
    kit.loft("paint", [
      cabin(-1.95, [0.62, 1.485], [0.63, 1.515], [0.45, 1.54]),
      cabin(-1.75, [0.655, 1.49], [0.66, 1.52], [0.5, 1.565]),
      cabin(-0.9, [0.66, 1.49], [0.665, 1.53], [0.5, 1.6]),
      cabin(-0.2, [0.66, 1.49], [0.665, 1.53], [0.5, 1.605]),
      cabin(0.32, [0.655, 1.49], [0.655, 1.515], [0.5, 1.565]),
    ]);
    // A pillars: one face to the side, one to the windscreen.
    kit.panels("paint", [
      [1.24, 0.805, 1.0],
      [1.27, 0.755, 1.035],
      [0.31, 0.655, 1.525],
      [0.2, 0.67, 1.495],
      [1.02, 0.835, 1.0],
    ]);
    kit.panels("paint", [
      [1.27, 0.755, 1.035],
      [1.27, 0.69, 1.045],
      [0.31, 0.6, 1.55],
      [0.31, 0.655, 1.525],
    ]);
    // Broad C pillars leaning forward, the Pony's trademark.
    kit.panels("paint", [
      side(-1.82, 1.02),
      side(-1.62, 1.02),
      side(-1.3, 1.5),
      side(-1.82, 1.5),
    ]);
    kit.panels("paint", [
      side(-1.82, 1.02),
      side(-1.82, 1.5),
      [-2.24, 0.735, 1.09],
      [-2.24, 0.775, 1.03],
    ]);
    kit.panels("trim", [side(-0.16, 1.02), side(-0.07, 1.02), side(-0.1, 1.49), side(-0.19, 1.49)]);

    // Door shut lines follow the flank at three of its stations.
    for (const station of [BODY[4], BODY[5], BODY[6]]) {
      const [x] = station;
      const flank = ring(station).slice(1, 6);
      for (let i = 1; i < flank.length; i++) {
        const [[y0, z0], [y1, z1]] = [flank[i - 1], flank[i]];
        kit.panels("trim", [
          [x - 0.007, y0 + 0.01, z0],
          [x + 0.007, y0 + 0.01, z0],
          [x + 0.007, y1 + 0.01, z1],
          [x - 0.007, y1 + 0.01, z1],
        ]);
      }
    }
    // The clamshell bonnet shuts on the flank, not on top of the wing.
    const shut = BODY.slice(7, 11).map(([x, half, , , shoulder]): Vec3 => [
      x,
      half - 0.008,
      shoulder - 0.055,
    ]);
    for (let i = 1; i < shut.length; i++) {
      const [a, b] = [shut[i - 1], shut[i]];
      kit.panels("trim", [a, b, [b[0], b[1], b[2] - 0.014], [a[0], a[1], a[2] - 0.014]]);
    }

    for (const axle of [FRONT_AXLE, REAR_AXLE]) {
      const arch: Vec3[] = [[axle + 0.42, 0.924, 0.23]];
      for (let i = 0; i <= 12; i++) {
        const angle = (i / 12) * Math.PI;
        arch.push([axle + 0.43 * Math.cos(angle), 0.924, TYRE + 0.43 * Math.sin(angle)]);
      }
      arch.push([axle - 0.42, 0.924, 0.23]);
      kit.panels("trim", arch);
    }
    kit.wheels([FRONT_AXLE, REAR_AXLE], 0.815, TYRE);
    for (const axle of [FRONT_AXLE, REAR_AXLE]) {
      for (let i = 0; i < 5; i++) {
        const at = (radius: number, turn: number): Vec3 => {
          const angle = ((i + turn) / 5) * Math.PI * 2 + Math.PI / 2;
          return [axle + radius * Math.cos(angle), 0.951, TYRE + radius * Math.sin(angle)];
        };
        kit.panels("trim", [at(0.09, 0.3), at(0.215, 0.22), at(0.225, 0.5), at(0.215, 0.78), at(0.09, 0.7)]);
      }
    }
    kit.boxes("trim", [1.95, 0.05, 0.09], [-0.02, 0.895, 0.235]);

    // Face: a black visor with two square lamps a side.
    const band = (x: number, half: number, z0: number, z1: number): Section => ({
      x,
      ring: [
        [half, z0],
        [half, z1],
      ],
    });
    kit.loft("trim", [
      band(2.12, 0.87, 0.65, 0.775),
      band(2.2, 0.862, 0.64, 0.77),
      band(2.313, 0.765, 0.63, 0.76),
    ]);
    for (const y of [0.67, 0.5]) {
      kit.boxes("head", [0.03, 0.135, 0.095], [2.312, y, 0.695]);
      kit.boxes("trim", [0.03, 0.07, 0.04], [2.3125 + 0.01, y, 0.7]);
    }
    kit.box("head", [0.02, 0.8, 0.012], [2.313, 0, 0.752]);
    kit.box("trim", [0.06, 1.25, 0.13], [2.285, 0, 0.44]);
    kit.box("chrome", [0.06, 1.0, 0.035], [2.293, 0, 0.375]);
    kit.box("white", [0.02, 0.5, 0.11], [2.312, 0, 0.555]);

    // Tail: a black band filled with two rows of square pixels.
    kit.loft("trim", [
      band(-2.313, 0.8, 0.83, 0.985),
      band(-2.2, 0.892, 0.84, 0.99),
      band(-2.1, 0.905, 0.85, 0.99),
    ]);
    for (let column = 0; column < 8; column++) {
      for (const z of [0.875, 0.94]) {
        kit.boxes("tail", [0.03, 0.052, 0.048], [-2.312, 0.75 - column * 0.066, z]);
      }
    }
    kit.box("trim", [0.06, 1.4, 0.17], [-2.29, 0, 0.51]);
    kit.box("chrome", [0.06, 1.05, 0.04], [-2.296, 0, 0.44]);
    kit.box("white", [0.02, 0.5, 0.11], [-2.312, 0, 0.7]);
    kit.box("tail", [0.03, 0.4, 0.02], [-1.945, 0, 1.51]);

    kit.boxes("paint", [0.14, 0.2, 0.12], [0.84, 0.99, 1.1]);
    kit.boxes("trim", [0.09, 0.2, 0.06], [0.84, 0.88, 1.04]);
  },
};
