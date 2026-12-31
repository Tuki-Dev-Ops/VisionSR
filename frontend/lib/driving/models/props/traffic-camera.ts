import type { Model } from "../kit.ts";

/** Korean speed and signal enforcement camera on a 6.5 m grey pole with a 5 m arm. */
export const trafficCamera: Model = {
  id: "traffic-camera",
  size: [0.66, 5.34, 6.5],
  build(kit) {
    // Pole, base plate and the cabinet strapped to its -y side.
    kit.cylinder("grey", 0.11, 6.5, [0, 0, 3.25], "z", 12);
    kit.cylinder("grey", 0.3, 0.1, [0, 0, 0.05], "z", 14);
    kit.box("grey", [0.3, 0.22, 0.8], [0, -0.22, 1.8]);
    kit.box("trim", [0.31, 0.02, 0.5], [0, -0.33, 1.8]);

    // Arm: 5 m toward +y, at z = 6.2.
    kit.box("grey", [0.18, 5.0, 0.18], [0, 2.5, 6.2]);

    // Two white box cameras facing -x: body, visor, dark lens.
    for (const y of [2.8, 3.7]) {
      kit.box("white", [0.26, 0.2, 0.18], [-0.14, y, 5.9]);
      kit.box("white", [0.14, 0.2, 0.02], [-0.3, y, 6.0]);
      kit.cylinder("glass", 0.05, 0.03, [-0.285, y, 5.9], "x", 12);
    }

    // Small flash unit at the arm end.
    kit.box("white", [0.12, 0.3, 0.12], [-0.08, 4.5, 5.95]);
    kit.cylinder("amber", 0.04, 0.03, [-0.15, 4.5, 5.95], "x", 8);
  },
};
