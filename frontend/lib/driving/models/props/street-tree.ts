import type { Model } from "../kit.ts";

/** Ginkgo street tree on Teheran-ro: slim trunk, upright crown, square grate. */
export const streetTree: Model = {
  id: "street-tree",
  size: [3.6, 3.6, 8.0],
  build(kit) {
    // Square tree grate, flush with the ground.
    kit.box("trim", [1.0, 1.0, 0.04], [0, 0, 0.02]);

    // Trunk, tapering up into the crown.
    kit.cylinder("brown", 0.18, 5.0, [0, 0, 2.5], "z", 5, 0.1);

    // Two branches that show between the crown and the trunk.
    kit.cylinder("brown", 0.06, 1.4, [0.7, 0, 3.2], "x", 4);
    kit.cylinder("brown", 0.06, 1.2, [-0.4, -0.6, 3.5], "y", 4);

    // Crown: four overlapping leaf spheres, bottom at 2.6 m, top at 8.0 m.
    kit.sphere("leaf", 1.5, [-0.3, 0.2, 4.1]);
    kit.sphere("leaf", 1.4, [0.4, -0.4, 4.4]);
    kit.sphere("leaf", 1.4, [0.0, 0.0, 6.6]);
    kit.sphere("leaf", 1.1, [-0.7, 0.3, 5.9]);
  },
};
