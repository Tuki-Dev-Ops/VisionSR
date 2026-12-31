import type { Kit, Model } from "../kit.ts";

/** One leg or arm: a slab from a joint at `top` swinging `reach` metres forward. */
function limb(
  kit: Kit,
  part: "trim" | "paint",
  y: number,
  top: number,
  bottom: number,
  reach: number,
  half: number,
): void {
  const ring = (x: number, z: number) => [
    [x - half, y - half, z],
    [x + half, y - half, z],
    [x + half, y + half, z],
    [x - half, y + half, z],
  ] as const;
  const a = ring(0, top);
  const b = ring(reach, bottom);
  for (let i = 0; i < 4; i++) {
    const n = (i + 1) % 4;
    kit.panel(part, [a[i], a[n], b[n], b[i]]);
  }
}

/** `stride` is how far each foot is from under the hips: the pose of a walk cycle. */
function person(kit: Kit, stride: number): void {
  for (const side of [-1, 1]) {
    limb(kit, "trim", side * 0.1, 0.88, 0.08, side * stride, 0.075);
    kit.box("tyre", [0.27, 0.1, 0.08], [side * stride + 0.05, side * 0.1, 0.04]);
    limb(kit, "paint", side * 0.27, 1.42, 0.84, -side * stride * 0.8, 0.05);
    kit.box("skin", [0.08, 0.07, 0.1], [-side * stride * 0.8, side * 0.27, 0.8]);
  }
  kit.loft("paint", [
    { x: -0.13, ring: [[0.13, 0.86], [0.17, 1.15], [0.2, 1.4], [0.08, 1.48]] },
    { x: 0, ring: [[0.17, 0.84], [0.2, 1.15], [0.24, 1.42], [0.09, 1.51]] },
    { x: 0.13, ring: [[0.13, 0.86], [0.17, 1.15], [0.19, 1.38], [0.08, 1.46]] },
  ]);
  kit.cylinder("skin", 0.055, 0.1, [0, 0, 1.53], "z", 8);
  kit.sphere("skin", 0.115, [0.01, 0, 1.66]);
  kit.sphere("trim", 0.122, [-0.02, 0, 1.69]);
}

const SIZE = [0.8, 0.66, 1.81] as const;

/** Three poses; the scene cycles through them to make people walk. */
export const pedestrianStand: Model = { id: "pedestrian-0", size: SIZE, build: (kit) => person(kit, 0.02) };
export const pedestrianLeft: Model = { id: "pedestrian-1", size: SIZE, build: (kit) => person(kit, 0.27) };
export const pedestrianRight: Model = { id: "pedestrian-2", size: SIZE, build: (kit) => person(kit, -0.27) };
