import type { Model } from "../kit.ts";

/**
 * One 4 m section of the white pedestrian fence along Seoul pavements. Posts sit at
 * x = -2 only, so sections chain end to end without doubling.
 */
export const pedestrianFence: Model = {
  id: "pedestrian-fence",
  size: [4, 0.06, 0.9],
  build(kit) {
    kit.box("white", [4, 0.04, 0.05], [0, 0, 0.2]);
    kit.box("white", [4, 0.04, 0.05], [0, 0, 0.78]);
    kit.box("white", [0.06, 0.06, 0.9], [-2, 0, 0.45]);
    for (let i = 0; i < 9; i++) {
      kit.box("white", [0.03, 0.03, 0.9], [-1.6 + i * 0.4, 0, 0.45]);
    }
  },
};
