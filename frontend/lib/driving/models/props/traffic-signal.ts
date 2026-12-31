import type { Model } from "../kit.ts";

/** Lens centres, y, on the housing face. The app puts the lit lenses on these discs. */
const LENS_Y = [5.875, 5.025, 4.175, 3.325] as const;

export const trafficSignal: Model = {
  id: "traffic-signal",
  size: [0.76, 6.39, 6.43],
  build(kit) {
    // Base plate and tapered kerb pole.
    kit.box("trim", [0.6, 0.6, 0.05], [0, 0, 0.025]);
    kit.cylinder("grey", 0.12, 6.2, [0, 0, 3.1], "z", 12, 0.09);

    // Horizontal mast arm. It ends 1 cm short of the housing's far face, so the two never share a face.
    kit.box("grey", [0.14, 6.39, 0.2], [0, 3.195, 6]);

    // Smaller junction box on the back of the pole, away from approaching drivers.
    kit.box("grey", [0.14, 0.26, 0.36], [0.17, 0, 3.0]);

    // Signal housing, hanging from the arm and facing -x.
    kit.box("trim", [0.35, 3.6, 0.85], [0, 4.6, 6]);

    for (const y of LENS_Y) {
      // Dark lens disc, just proud of the housing face.
      kit.cylinder("glass", 0.27, 0.012, [-0.182, y, 6], "x", 16);
      // Visor: a top plate and two side fins.
      kit.box("trim", [0.22, 0.7, 0.05], [-0.27, y, 6.3]);
      kit.box("trim", [0.2, 0.03, 0.12], [-0.27, y - 0.36, 6.24]);
      kit.box("trim", [0.2, 0.03, 0.12], [-0.27, y + 0.36, 6.24]);
    }
  },
};
