import type { Model } from "../kit.ts";

/**
 * Korean overhead guide sign: one pole, an arm toward +y, and a green board facing -x with
 * a white border and three white arrows (straight, left, right). No lettering.
 * Arrows are flat triangles and boxes; a left arrow points toward +y, which is the viewer's left.
 */
export const directionSign: Model = {
  id: "direction-sign",
  size: [0.46, 4.8, 7.2],
  build(kit) {
    kit.box("grey", [0.4, 0.4, 0.1], [0, 0, 0.05]);
    kit.cylinder("chrome", 0.15, 7, [0, 0, 3.5]);
    kit.box("grey", [0.4, 4.5, 0.2], [0, 2.25, 6.8]);

    // Board 4.4 x 2.2 m at z 5.0-7.2; the white border sits 0.01 m proud of it.
    kit.box("green", [0.08, 4.4, 2.2], [-0.2, 2.4, 6.1]);
    kit.box("white", [0.01, 4.4, 0.1], [-0.245, 2.4, 7.15]);
    kit.box("white", [0.01, 4.4, 0.1], [-0.245, 2.4, 5.05]);
    kit.box("white", [0.01, 0.1, 2.0], [-0.245, 0.25, 6.1]);
    kit.box("white", [0.01, 0.1, 2.0], [-0.245, 4.55, 6.1]);

    // Straight arrow, centred on the board, pointing up.
    kit.box("white", [0.01, 0.24, 0.55], [-0.255, 2.4, 5.775]);
    kit.panel("white", [
      [-0.26, 2.0, 6.05],
      [-0.26, 2.8, 6.05],
      [-0.26, 2.4, 6.75],
    ]);

    // Left arrow: the viewer's left is +y.
    kit.box("white", [0.01, 0.5, 0.24], [-0.255, 3.35, 6.1]);
    kit.panel("white", [
      [-0.26, 3.6, 5.6],
      [-0.26, 3.6, 6.6],
      [-0.26, 4.1, 6.1],
    ]);

    // Right arrow: mirror of the left one about y = 2.4.
    kit.box("white", [0.01, 0.5, 0.24], [-0.255, 1.45, 6.1]);
    kit.panel("white", [
      [-0.26, 1.2, 5.6],
      [-0.26, 1.2, 6.6],
      [-0.26, 0.7, 6.1],
    ]);
  },
};
