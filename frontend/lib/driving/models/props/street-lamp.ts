import type { Model } from "../kit.ts";

/** Seoul arterial LED street lamp: tapered pole, bent arm over the road, flat LED head. */
export const streetLamp: Model = {
  id: "street-lamp",
  size: [0.42, 2.2, 10],
  build(kit) {
    // Pole starts inside the base so its bottom cap is hidden.
    kit.cylinder("grey", 0.16, 9.8, [0, 0, 5.1], "z", 8, 0.08);
    kit.box("grey", [0.42, 0.42, 1.0], [0, 0, 0.5]);
    // Maintenance door on the kerb-side face.
    kit.box("trim", [0.02, 0.2, 0.4], [-0.215, 0, 0.5]);

    // Arm: two straight runs with a short drop at the joint, so it reads as bent.
    kit.cylinder("grey", 0.05, 0.9, [0, 0.45, 9.8], "y", 6);
    kit.cylinder("grey", 0.05, 0.3, [0, 0.9, 9.65], "z", 6);
    kit.cylinder("grey", 0.05, 0.7, [0, 1.25, 9.5], "y", 6);

    // LED head: dark housing, with the lens on its underside (offset 0.01 m from the housing).
    kit.box("trim", [0.3, 0.8, 0.08], [0, 1.8, 9.5]);
    kit.box("head", [0.28, 0.78, 0.02], [0, 1.8, 9.44]);
  },
};
