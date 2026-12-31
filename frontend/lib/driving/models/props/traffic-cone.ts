import type { Model } from "../kit.ts";

/** Cone radius at height z: 0.15 m at the base, 0.035 m at the tip. */
const radiusAt = (z: number) => 0.15 - 0.115 * (z / 0.7);

export const trafficCone: Model = {
  id: "traffic-cone",
  size: [0.38, 0.38, 0.7],
  build(kit) {
    // Square black base. Its top sits at z = 0.03; the cone starts inside it to avoid coplanar faces.
    kit.box("trim", [0.38, 0.38, 0.03], [0, 0, 0.015]);
    kit.cylinder("amber", 0.15, 0.675, [0, 0, 0.3625], "z", 8, 0.035);
    // Two reflective bands, offset 4 mm outside the cone surface.
    for (const [z0, z1] of [
      [0.34, 0.4],
      [0.5, 0.56],
    ] as const) {
      kit.cylinder("white", radiusAt(z0) + 0.004, z1 - z0, [0, 0, (z0 + z1) / 2], "z", 8, radiusAt(z1) + 0.004);
    }
  },
};
