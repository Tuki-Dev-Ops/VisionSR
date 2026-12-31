import type { Kit, Model, Vec2 } from "../kit.ts";

const FLOOR = 4.15;

/** Half width and roof height of each step, widest first. */
const SLAB: readonly Vec2[] = [
  [33, 92], [29, 117], [25, 139], [21, 159], [17, 177], [13, 193], [9, 207], [5, 218],
];
/** The deeper volume that stands proud of the slab on both faces, one step behind it. */
const PROUD: readonly Vec2[] = [
  [23, 72], [19, 101], [15, 128], [11, 152], [7, 174], [3, 193],
];

/** Glass stacked in steps, a spandrel band per floor, a parapet and edge fins per step. */
function steppedVolume(kit: Kit, steps: readonly Vec2[], depth: number): void {
  let from = 0;
  for (const [half, top] of steps) {
    kit.box("glass", [depth, half * 2, top - from], [0, 0, (from + top) / 2]);
    kit.box("chrome", [depth + 0.9, half * 2 + 0.9, 1.6], [0, 0, top - 0.3]);
    // Runs from the ground, so each step reads as its own shaft.
    for (const x of [-depth / 2, depth / 2]) {
      kit.boxes("white", [0.7, 0.9, top - 9], [x, half - 0.1, top / 2 + 4]);
    }
    from = top;
  }
  for (let z = 11; z < from - 2; z += FLOOR) {
    const step = steps.find(([, top]) => z < top);
    // A band that touches a parapet would fight with it for the same pixels.
    if (!step || steps.some(([, top]) => Math.abs(top - z) < 1.9)) continue;
    kit.box("grey", [depth + 0.4, step[0] * 2 + 0.4, 1.5], [0, 0, z]);
  }
}

/** Korea World Trade Center Trade Tower, Samseong-dong: 228 m, wide faces towards +x and -x. */
export const tradeTower: Model = {
  id: "trade-tower",
  size: [46, 70, 228],
  build(kit) {
    steppedVolume(kit, SLAB, 30);
    steppedVolume(kit, PROUD, 41);

    // The point: a glass gable with a bright ridge.
    kit.loft("glass", [-13, 13].map((x) => ({ x, ring: [[4.6, 218], [0.3, 227.4]] })));
    for (const end of [-13, 13]) {
      kit.loft("chrome", [end - 0.4, end + 0.4].map((x) => ({
        x, ring: [[4.9, 218], [0.5, 227.7]],
      })));
    }
    kit.box("chrome", [27, 0.9, 0.8], [0, 0, 227.6]);

    // Forecourt plinth, and the lobby canopies on both wide faces.
    kit.box("grey", [46, 70, 0.8], [0, 0, 0.4]);
    kit.box("white", [45, 30, 1], [0, 0, 8]);
    for (const x of [-21.8, 21.8]) {
      for (const y of [-13, -4.5, 4.5, 13]) kit.box("white", [0.9, 0.9, 7], [x, y, 4.1]);
    }
  },
};
