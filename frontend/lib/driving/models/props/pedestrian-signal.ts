import type { Model } from "../kit.ts";

/** Korean pedestrian crossing signal: grey pole, two-lamp housing facing +y, countdown plate, push button. */
export const pedestrianSignal: Model = {
  id: "pedestrian-signal",
  size: [0.55, 0.39, 3.4],
  build(kit) {
    kit.cylinder("grey", 0.06, 3.4, [0, 0, 1.7], "z", 12);
    kit.box("grey", [0.3, 0.3, 0.04], [0, 0, 0.02]);

    // Black housing, z 2.5 to 3.3, faces +y.
    kit.box("trim", [0.3, 0.12, 0.8], [0, 0.16, 2.9]);
    // Upper lamp: dark lens with a red standing figure built from boxes.
    kit.box("glass", [0.22, 0.01, 0.3], [0, 0.225, 3.13]);
    kit.sphere("tail", 0.035, [0, 0.238, 3.22], 6);
    kit.box("tail", [0.06, 0.01, 0.07], [0, 0.238, 3.135]);
    kit.box("tail", [0.03, 0.01, 0.09], [-0.025, 0.238, 3.02]);
    kit.box("tail", [0.03, 0.01, 0.09], [0.025, 0.238, 3.02]);
    // Lower lamp: dark, unlit.
    kit.box("glass", [0.22, 0.01, 0.3], [0, 0.225, 2.75]);

    // Countdown plate on the +x side, with a triangle indicator.
    kit.box("grey", [0.3, 0.03, 0.03], [0.15, 0.1, 2.85]);
    kit.box("trim", [0.24, 0.05, 0.3], [0.3, 0.14, 2.7]);
    kit.panel("amber", [
      [0.2, 0.165, 2.55],
      [0.4, 0.165, 2.55],
      [0.3, 0.165, 2.8],
    ]);

    // Yellow push button at z 1.1 (amber stands in for yellow: the kit has no yellow).
    kit.box("trim", [0.14, 0.07, 0.18], [0, 0.085, 1.1]);
    kit.box("amber", [0.1, 0.03, 0.08], [0, 0.13, 1.1]);
  },
};
