import type { Section, Vec3, Vehicle } from "../kit.ts";

/** Lower body slice: sill, waist, shoulder, deck. */
const slice = (x: number, half: number, sill: number, deck: number): Section => ({
  x,
  ring: [
    [half * 0.88, sill],
    [half * 0.98, sill + 0.12],
    [half, (sill + deck) / 2],
    [half * 0.96, deck - 0.06],
    [half * 0.82, deck],
  ],
});

/** Greenhouse stations: x, half width at base and top, height of base and top. */
const GREENHOUSE = [
  [-1.9, 0.72, 0.7, 1.03, 1.055],
  [-0.95, 0.84, 0.63, 1.0, 1.4],
  [-0.25, 0.85, 0.63, 0.98, 1.445],
  [0.35, 0.85, 0.62, 0.96, 1.41],
  [1.25, 0.79, 0.75, 0.91, 0.93],
] as const;

/** A point on the left glass side: `t` runs from base to top, `out` lifts it off the glass. */
const side = (x: number, t: number, out: number): Vec3 => {
  const i = Math.max(1, GREENHOUSE.findIndex((s) => s[0] >= x));
  const [a, b] = [GREENHOUSE[i - 1], GREENHOUSE[i]];
  const f = (x - a[0]) / (b[0] - a[0]);
  const v = (k: 1 | 2 | 3 | 4) => a[k] + (b[k] - a[k]) * f;
  return [x, v(1) + (v(2) - v(1)) * t + out, v(3) + (v(4) - v(3)) * t];
};

export const hyundaiGrandeur: Vehicle = {
  id: "hyundai-grandeur",
  brand: "Hyundai",
  name: "Grandeur (GN7)",
  kind: "sedan",
  size: [5.035, 1.88, 1.46],
  paints: [0x1a1c1f, 0xf2f3f4, 0x3a3f46, 0x8b9097, 0x1f2a3a],
  build(kit) {
    kit.loft("paint", [
      slice(-2.492, 0.8, 0.45, 0.99),
      slice(-2.34, 0.9, 0.29, 1.055),
      slice(-1.7, 0.94, 0.22, 1.04),
      slice(-0.6, 0.94, 0.2, 1.0),
      slice(0.8, 0.94, 0.2, 0.96),
      slice(1.6, 0.93, 0.22, 0.93),
      slice(2.3, 0.91, 0.25, 0.9),
      slice(2.475, 0.87, 0.3, 0.87),
    ]);

    kit.loft(
      "glass",
      GREENHOUSE.map(([x, base, top, z0, z1]) => ({
        x,
        ring: [
          [base, z0],
          [top, z1],
        ],
      })),
    );
    const roof = (x: number, half: number, z0: number, z1: number): Section => ({
      x,
      ring: [
        [half, z0],
        [half - 0.07, z1],
      ],
    });
    kit.loft("paint", [
      roof(-1.05, 0.625, 1.355, 1.385),
      roof(-0.25, 0.65, 1.435, 1.46),
      roof(0.32, 0.64, 1.405, 1.43),
    ]);

    // Broad C-pillar, with the opera quarter glass set into it.
    kit.panels("paint", [
      side(-1.9, 0, 0.016),
      side(-0.86, 0, 0.016),
      side(-0.86, 1, 0.016),
      side(-0.95, 1, 0.016),
    ]);
    kit.panels("chrome", [
      side(-1.42, 0.08, 0.028),
      side(-0.93, 0.08, 0.028),
      side(-0.93, 0.8, 0.028),
      side(-1.02, 0.8, 0.028),
    ]);
    kit.panels("glass", [
      side(-1.34, 0.12, 0.04),
      side(-0.96, 0.12, 0.04),
      side(-0.96, 0.74, 0.04),
      side(-1.02, 0.74, 0.04),
    ]);
    // B-pillar.
    kit.panels("trim", [
      side(-0.14, 0, 0.014),
      side(-0.02, 0, 0.014),
      side(-0.08, 0.97, 0.014),
      side(-0.2, 0.97, 0.014),
    ]);
    // Window-line chrome, the long bright sill of the glass.
    for (const [a, b] of [[-0.86, -0.25], [-0.25, 0.35], [0.35, 1.05]]) {
      kit.panels("chrome", [side(a, 0, 0.02), side(b, 0, 0.02), side(b, 0.07, 0.02), side(a, 0.07, 0.02)]);
    }

    // Horizon bar across the whole nose.
    kit.box("head", [0.05, 1.68, 0.032], [2.47, 0, 0.818]);

    // Wide square-patterned grille with the lamp stacks set into its ends.
    kit.box("trim", [0.06, 1.62, 0.4], [2.47, 0, 0.55]);
    for (let row = 0; row < 4; row++) {
      for (let col = -5; col <= 5; col++) {
        const y = col * 0.1 + (row % 2 ? 0.025 : -0.025);
        kit.box("chrome", [0.012, 0.045, 0.045], [2.505, y, 0.42 + row * 0.087]);
      }
    }
    for (const z of [0.66, 0.57, 0.48]) {
      kit.boxes("head", [0.03, 0.13, 0.065], [2.501, 0.69, z]);
    }
    kit.box("trim", [0.06, 1.5, 0.07], [2.46, 0, 0.3]);

    // One thin lamp across the tail, set low under the deck lip.
    kit.box("trim", [0.03, 1.66, 0.075], [-2.492, 0, 0.86]);
    kit.box("tail", [0.03, 1.62, 0.03], [-2.502, 0, 0.862]);
    kit.boxes("tail", [0.14, 0.03, 0.03], [-2.44, 0.83, 0.862]);
    kit.box("white", [0.03, 0.52, 0.11], [-2.5, 0, 0.66]);
    kit.box("trim", [0.08, 1.4, 0.17], [-2.47, 0, 0.45]);
    kit.boxes("chrome", [0.04, 0.32, 0.035], [-2.497, 0.42, 0.42]);

    // Sill moulding and flush door handles.
    kit.boxes("chrome", [1.9, 0.02, 0.03], [0.1, 0.93, 0.34]);
    kit.boxes("chrome", [0.18, 0.02, 0.025], [0.12, 0.937, 0.82]);
    kit.boxes("chrome", [0.18, 0.02, 0.025], [-0.86, 0.937, 0.83]);

    kit.boxes("paint", [0.16, 0.2, 0.11], [0.86, 1.0, 1.02]);
    kit.boxes("trim", [0.08, 0.1, 0.04], [0.9, 0.9, 0.97]);

    // Dark arches, proud of the body so the wheels read from the side.
    for (const x of [1.57, -1.325]) {
      for (let i = 0; i < 8; i++) {
        const p = (r: number, k: number): Vec3 => [
          x + r * Math.cos((k * Math.PI) / 8),
          0.945,
          0.355 + r * Math.sin((k * Math.PI) / 8),
        ];
        kit.panels("trim", [p(0.35, i), p(0.43, i), p(0.43, i + 1), p(0.35, i + 1)]);
      }
    }
    kit.wheels([1.57, -1.325], 0.835, 0.355);
  },
};
