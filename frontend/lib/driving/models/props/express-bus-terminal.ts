import type { Kit, Model, Vec3 } from "../kit.ts";

const FLOOR = 4.6;
const DECK = 2 * FLOOR;

// Setback tiers from the ground floor up: floor count, half length, half width.
const TIERS = [
  [4, 85, 40],
  [3, 77, 31],
  [2, 69, 24],
  [2, 61, 17],
] as const;

function tower(kit: Kit): void {
  let z = 0;
  TIERS.forEach(([floors, x, y], tier) => {
    const base = z;
    for (let f = 0; f < floors; f++, z += FLOOR) {
      // Ground floor is deeply recessed: the shaded bus bays.
      const inset = tier === 0 && f === 0 ? 4 : 0.7;
      kit.box("glass", [2 * (x - inset), 2 * (y - inset), 2.2], [0, 0, z + 1.1]);
      kit.box("chrome", [2 * x, 2 * y, FLOOR - 2.2], [0, 0, z + 2.2 + (FLOOR - 2.2) / 2]);
    }
    // Concrete piers stand proud of the strip windows.
    const bays = Math.round((2 * x) / 14);
    for (let i = 0; i <= bays; i++) {
      const at = -x + 0.6 + (i * (2 * x - 1.2)) / bays;
      kit.boxes("chrome", [1.2, 0.9, z - base - 0.05], [at, y - 0.3, (base + z - 0.05) / 2]);
    }
    for (const end of [-1, 1]) {
      for (const side of [-0.5, 0, 0.5]) {
        kit.box("chrome", [0.9, 1.4, z - base - 0.05], [end * (x - 0.3), side * y, (base + z - 0.05) / 2]);
      }
    }
    kit.box("grey", [2 * x - 1.5, 2 * y - 1.5, 0.3], [0, 0, z + 0.15]);
  });
  // Rooftop plant rooms.
  for (const x of [-36, 0, 36]) kit.box("grey", [18, 16, 55 - z], [x, 0, (55 + z) / 2]);
}

/** A slab of road from `a` to `b` (x, height) between two y values. */
function deck(kit: Kit, a: readonly [number, number], b: readonly [number, number], near: number, far: number): void {
  const [lo, hi] = a[0] < b[0] ? [a, b] : [b, a];
  const [y0, y1] = near < far ? [near, far] : [far, near];
  const corner = (end: readonly [number, number], y: number, drop: number): Vec3 => [end[0], y, end[1] - drop];
  const t = 0.9;
  kit.panel("trim", [corner(lo, y0, 0), corner(hi, y0, 0), corner(hi, y1, 0), corner(lo, y1, 0)]);
  kit.panel("grey", [corner(lo, y1, t), corner(hi, y1, t), corner(hi, y0, t), corner(lo, y0, t)]);
  kit.panel("white", [corner(lo, y0, t), corner(hi, y0, t), corner(hi, y0, 0), corner(lo, y0, 0)]);
  kit.panel("white", [corner(hi, y1, t), corner(lo, y1, t), corner(lo, y1, 0), corner(hi, y1, 0)]);
  kit.panel("white", [corner(lo, y1, t), corner(lo, y0, t), corner(lo, y0, 0), corner(lo, y1, 0)]);
  kit.panel("white", [corner(hi, y0, t), corner(hi, y1, t), corner(hi, y1, 0), corner(hi, y0, 0)]);
}

/** Bus ramp along one long side, climbing towards +x (side 1) or -x (side -1). */
function ramp(kit: Kit, side: 1 | -1): void {
  const foot: [number, number] = [-84 * side, 0.9];
  const top: [number, number] = [20 * side, DECK];
  const end: [number, number] = [70 * side, DECK];
  for (const [a, b] of [[foot, top], [top, end]]) {
    deck(kit, a, b, 40.1 * side, 50 * side);
    // Parapet on the open edge.
    deck(kit, [a[0], a[1] + 1.2], [b[0], b[1] + 1.2], 49.5 * side, 50.05 * side);
  }
  for (const x of [-40, -20, 0, 20, 44, 68]) {
    const height = (x >= 20 ? DECK : 0.9 + ((x + 84) / 104) * (DECK - 0.9)) - 0.7;
    kit.box("chrome", [1.4, 1.4, height], [x * side, 48 * side, height / 2]);
  }
}

export const expressBusTerminal: Model = {
  id: "express-bus-terminal",
  size: [170, 100, 55],
  build(kit) {
    tower(kit);
    ramp(kit, 1);
    ramp(kit, -1);
  },
};
