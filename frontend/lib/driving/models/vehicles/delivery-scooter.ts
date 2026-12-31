import type { Kit, Part, Section, Vec3, Vehicle } from "../kit.ts";

/** Rectangular slice across the centre line. */
const slab = (x: number, half: number, z0: number, z1: number): Section => ({
  x,
  ring: [
    [half * 0.7, z0],
    [half, z0 + 0.04],
    [half, z1 - 0.04],
    [half * 0.7, z1],
  ],
});

/** Tapered square bar between two points: limbs, fork legs, handlebar. */
function limb(kit: Kit, part: Part, a: Vec3, b: Vec3, wa: number, wb = wa): void {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const flat = Math.hypot(d[0], d[1]);
  const u = flat > 1e-6 ? [-d[1] / flat, d[0] / flat, 0] : [0, 1, 0];
  const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  const length = Math.hypot(...v);
  const ring = (p: Vec3, w: number) =>
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(
      ([s, t]) => p.map((c, k) => c + ((s * u[k] + (t * v[k]) / length) * w) / 2) as unknown as Vec3,
    );
  const [p, q] = [ring(a, wa), ring(b, wb)];
  for (let i = 0; i < 4; i++) {
    const n = (i + 1) % 4;
    kit.panel(part, [p[i], p[n], q[n], q[i]]);
  }
  kit.panel(part, p);
  kit.panel(part, q);
}

export const deliveryScooter: Vehicle = {
  id: "delivery-scooter",
  brand: "Generic",
  name: "125 cc delivery scooter with rider",
  kind: "hatch",
  size: [1.95, 0.75, 1.7],
  paints: [0xc92f2f, 0x1f2226, 0x2ac1bc, 0x2d62c8],
  build(kit) {
    for (const x of [0.66, -0.66]) {
      kit.cylinder("tyre", 0.28, 0.11, [x, 0, 0.28], "y", 22);
      kit.cylinder("chrome", 0.18, 0.125, [x, 0, 0.28], "y", 14);
      kit.cylinder("trim", 0.06, 0.15, [x, 0, 0.28], "y", 8);
    }

    // Front mudguard, fork and nose fairing.
    kit.loft("grey", [
      slab(0.44, 0.08, 0.52, 0.56),
      slab(0.66, 0.085, 0.57, 0.62),
      slab(0.9, 0.06, 0.45, 0.49),
    ]);
    for (const y of [-0.085, 0.085]) limb(kit, "chrome", [0.66, y, 0.28], [0.5, y, 0.85], 0.045);
    kit.loft("grey", [
      slab(0.4, 0.2, 0.3, 0.98),
      slab(0.5, 0.21, 0.6, 1.02),
      slab(0.64, 0.14, 0.64, 0.92),
      slab(0.74, 0.07, 0.68, 0.8),
    ]);
    kit.box("head", [0.05, 0.16, 0.09], [0.735, 0, 0.76]);
    kit.boxes("amber", [0.04, 0.07, 0.04], [0.66, 0.16, 0.8]);
    kit.panel("glass", [[0.56, -0.15, 1.0], [0.56, 0.15, 1.0], [0.46, 0.11, 1.24], [0.46, -0.11, 1.24]]);

    // Handlebar, grips and mirrors.
    limb(kit, "trim", [0.45, 0, 0.96], [0.42, 0, 1.08], 0.09);
    limb(kit, "trim", [0.42, -0.36, 1.08], [0.42, 0.36, 1.08], 0.04);
    for (const s of [-1, 1]) {
      limb(kit, "chrome", [0.45, s * 0.22, 1.09], [0.5, s * 0.34, 1.23], 0.018);
      kit.box("trim", [0.04, 0.11, 0.07], [0.5, s * 0.36, 1.25]);
    }

    // Floorboard, rear bodywork, seat, exhaust.
    kit.loft("trim", [slab(-0.12, 0.2, 0.22, 0.32), slab(0.44, 0.2, 0.22, 0.32)]);
    kit.loft("grey", [
      slab(-0.92, 0.09, 0.66, 0.74),
      slab(-0.66, 0.17, 0.6, 0.76),
      slab(-0.3, 0.2, 0.32, 0.74),
      slab(-0.08, 0.17, 0.24, 0.74),
    ]);
    kit.loft("trim", [slab(-0.5, 0.15, 0.75, 0.81), slab(-0.05, 0.13, 0.72, 0.8), slab(0.06, 0.07, 0.68, 0.74)]);
    limb(kit, "chrome", [-0.3, -0.17, 0.3], [-0.88, -0.19, 0.42], 0.07, 0.1);
    limb(kit, "trim", [-0.2, 0, 0.3], [-0.66, 0.09, 0.28], 0.09);
    kit.box("tail", [0.05, 0.16, 0.07], [-0.93, 0, 0.7]);
    kit.boxes("amber", [0.04, 0.06, 0.04], [-0.91, 0.12, 0.69]);
    limb(kit, "trim", [-0.86, 0, 0.68], [-0.95, 0, 0.55], 0.06);
    kit.box("white", [0.02, 0.2, 0.13], [-0.962, 0, 0.53]);

    // Delivery box on its rack.
    for (const y of [-0.14, 0.14]) limb(kit, "trim", [-0.7, y, 0.72], [-0.7, y, 0.88], 0.035);
    kit.box("trim", [0.46, 0.4, 0.03], [-0.7, 0, 0.875]);
    kit.box("white", [0.5, 0.54, 0.46], [-0.715, 0, 1.12]);
    kit.box("trim", [0.52, 0.56, 0.07], [-0.715, 0, 1.385]);
    kit.boxes("tail", [0.03, 0.05, 0.05], [-0.97, 0.2, 0.96]);
    kit.box("grey", [0.015, 0.4, 0.05], [-0.972, 0, 1.22]);

    // Rider: hips, jacket, legs, arms.
    kit.loft("trim", [slab(-0.3, 0.13, 0.8, 0.94), slab(-0.04, 0.14, 0.8, 0.94)]);
    // Torso: hips to shoulders in one piece, wider across than deep.
    const torso = (z: number, back: number, front: number, half: number): Vec3[] => [
      [back, -half, z],
      [front, -half, z],
      [front, half, z],
      [back, half, z],
    ];
    const chest = [
      torso(0.9, -0.3, -0.05, 0.15),
      torso(1.2, -0.21, 0.08, 0.2),
      torso(1.39, -0.09, 0.11, 0.22),
      torso(1.44, -0.02, 0.09, 0.1),
    ];
    for (let j = 1; j < chest.length; j++) {
      for (let i = 0; i < 4; i++) {
        const n = (i + 1) % 4;
        kit.panel("paint", [chest[j - 1][i], chest[j - 1][n], chest[j][n], chest[j][i]]);
      }
    }
    kit.panel("paint", chest[chest.length - 1]);
    for (const s of [-1, 1]) {
      limb(kit, "trim", [-0.17, s * 0.1, 0.87], [0.21, s * 0.17, 0.83], 0.15, 0.12);
      limb(kit, "trim", [0.2, s * 0.17, 0.85], [0.33, s * 0.15, 0.38], 0.12, 0.09);
      kit.box("tyre", [0.2, 0.1, 0.08], [0.36, s * 0.15, 0.36]);
      limb(kit, "paint", [0.01, s * 0.2, 1.34], [0.17, s * 0.29, 1.13], 0.11, 0.09);
      limb(kit, "paint", [0.17, s * 0.29, 1.13], [0.39, s * 0.29, 1.09], 0.09, 0.07);
      kit.sphere("tyre", 0.048, [0.42, s * 0.29, 1.09]);
    }

    // Helmet with visor and chin bar.
    limb(kit, "trim", [0.04, 0, 1.4], [0.08, 0, 1.48], 0.11);
    kit.sphere("white", 0.155, [0.09, 0, 1.55], 12);
    kit.loft("glass", [slab(0.17, 0.11, 1.51, 1.6), slab(0.255, 0.075, 1.515, 1.595)]);
    kit.box("trim", [0.09, 0.15, 0.04], [0.2, 0, 1.475]);
  },
};
