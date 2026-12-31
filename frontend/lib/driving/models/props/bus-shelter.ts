import type { Model } from "../kit.ts";

/** Seoul bus stop shelter: open to the road (+y), glass back and one glass end. */
export const busShelter: Model = {
  id: "bus-shelter",
  size: [8, 1.6, 2.7],
  build(kit) {
    // Plinth, flat roof, and the LED edge along the road side of the roof.
    kit.box("trim", [8, 1.6, 0.08], [0, 0, 0.04]);
    kit.box("white", [8, 1.6, 0.1], [0, 0, 2.65]);
    kit.box("head", [8, 0.04, 0.03], [0, 0.8, 2.6]);

    // Glass back, and the glass end at -x.
    kit.box("glass", [8, 0.02, 2.46], [0, -0.77, 1.35]);
    kit.box("glass", [0.02, 1.5, 2.46], [-3.95, 0, 1.35]);
    kit.box("trim", [8, 0.06, 0.06], [0, -0.77, 2.57]);
    kit.box("trim", [8, 0.06, 0.06], [0, -0.77, 0.14]);

    // Frame posts at each corner.
    kit.boxes("trim", [0.08, 0.06, 2.6], [-3.95, 0.77, 1.3]);
    kit.boxes("trim", [0.08, 0.06, 2.6], [3.95, 0.77, 1.3]);

    // Solid end at +x, where the advertising light box is.
    kit.box("grey", [0.04, 1.6, 2.5], [3.98, 0, 1.3]);

    // Advertising light box: a lit face in a trim frame, facing the road.
    kit.box("trim", [0.9, 0.06, 1.5], [3.45, 0.73, 1.5]);
    kit.box("head", [0.8, 0.03, 1.4], [3.45, 0.76, 1.5]);

    // Bench against the glass back.
    kit.box("brown", [2.2, 0.45, 0.05], [-1.0, -0.5, 0.5]);
    kit.box("brown", [2.2, 0.04, 0.5], [-1.0, -0.735, 0.75]);
    kit.box("grey", [0.06, 0.4, 0.44], [-1.9, -0.5, 0.27]);
    kit.box("grey", [0.06, 0.4, 0.44], [-0.1, -0.5, 0.27]);

    // Route-map pole with its board, near the front.
    kit.cylinder("grey", 0.03, 2.4, [1.6, 0.5, 1.2], "z");
    kit.cylinder("trim", 0.06, 0.1, [1.6, 0.5, 0.05], "z");
    kit.box("trim", [0.6, 0.04, 0.9], [1.6, 0.5, 1.5]);
    kit.box("white", [0.5, 0.02, 0.8], [1.6, 0.525, 1.5]);
  },
};
