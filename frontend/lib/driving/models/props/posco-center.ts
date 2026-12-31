import type { Kit, Model, Part, Vec3 } from "../kit.ts";

const HALF_X = 23;
const HALF_Y = 22;
const CHAMFER = 3.5;
const LOBBY = 9;
const FLOOR = 4.2;

/** Upright block with cut corners; `out` pushes every face outwards. */
function slab(kit: Kit, part: Part, x: number, bottom: number, top: number, out = 0): void {
  const section = (at: number, y: number) => ({
    x: at,
    ring: [[y, bottom], [y, top]] as const,
  });
  kit.loft(part, [
    section(x - HALF_X - out, HALF_Y - CHAMFER + out * 0.41),
    section(x - HALF_X + CHAMFER - out * 0.41, HALF_Y + out),
    section(x + HALF_X - CHAMFER + out * 0.41, HALF_Y + out),
    section(x + HALF_X + out, HALF_Y - CHAMFER + out * 0.41),
  ]);
}

function tower(kit: Kit, x: number, floors: number, height: number, braces: number): void {
  const roof = LOBBY + (floors - 1) * FLOOR;
  slab(kit, "glass", x, 0.5, roof);
  for (let floor = 0; floor < floors; floor++) {
    const z = LOBBY + floor * FLOOR;
    slab(kit, "grey", x, z - 0.55, z + 0.55, 0.3);
  }

  // Each fin runs through the tower and shows on two opposite faces.
  const middle = (roof + 0.5) / 2;
  for (const at of [-12.8, -6.4, 0, 6.4, 12.8]) {
    kit.box("grey", [0.4, HALF_Y * 2 + 0.9, roof - 0.5], [x + at, 0, middle]);
    kit.box("grey", [HALF_X * 2 + 0.9, 0.4, roof - 0.5], [x, at, middle]);
  }

  // Steel columns at the corners, and the cross frames between them.
  const [cx, cy] = [HALF_X - CHAMFER, HALF_Y - CHAMFER];
  for (const side of [-1, 1]) {
    kit.boxes("chrome", [1.3, 1.3, roof], [x + side * cx, HALF_Y, roof / 2 + 0.3]);
    kit.boxes("chrome", [1.3, 1.3, roof], [x + side * HALF_X, cy, roof / 2 + 0.3]);
  }
  const step = (roof - LOBBY) / braces;
  for (let k = 0; k < braces; k++) {
    const [low, high] = [LOBBY + k * step, LOBBY + (k + 1) * step];
    for (const side of [-1, 1]) {
      // The two diagonals sit at different depths, so they do not flicker where they cross.
      const y = HALF_Y + (side > 0 ? 0.6 : 0.7);
      kit.panels("chrome", [
        [x - side * cx, y, low], [x - side * cx, y, low + 1.8],
        [x + side * cx, y, high], [x + side * cx, y, high - 1.8],
      ]);
      for (const face of [-1, 1]) {
        const at = x + face * (HALF_X + (side > 0 ? 0.6 : 0.7));
        kit.panel("chrome", [
          [at, -side * cy, low], [at, -side * cy, low + 1.8],
          [at, side * cy, high], [at, side * cy, high - 1.8],
        ] as Vec3[]);
      }
    }
  }

  // Set-back plant floor under a steel roof frame.
  kit.box("trim", [36, 34, height - roof - 0.8], [x, 0, (height + roof - 0.8) / 2]);
  kit.box("chrome", [40, 38, 0.8], [x, 0, height - 0.4]);
}

/** POSCO Center, Teheran-ro: 30 floors to the east (+x), 20 to the west, street front at +y. */
export const poscoCenter: Model = {
  id: "posco-center",
  size: [124, 60, 137],
  build(kit) {
    kit.box("grey", [124, 60, 0.6], [0, 0, 0.3]);
    tower(kit, 36, 30, 137, 3);
    tower(kit, -36, 20, 93, 2);

    // Vaulted glass atrium between the towers, with its steel ribs.
    const vault = (grow: number) =>
      [[17 + grow, 0.5], [17 + grow, 23 + grow], [11, 30 + grow], [0, 33 + grow]] as const;
    kit.loft("glass", [{ x: -13.5, ring: vault(0) }, { x: 13.5, ring: vault(0) }]);
    for (const x of [-12.5, -7.5, -2.5, 2.5, 7.5, 12.5]) {
      kit.loft("white", [{ x: x - 0.3, ring: vault(0.5) }, { x: x + 0.3, ring: vault(0.5) }]);
    }
    for (const z of [9, 14, 19]) kit.box("white", [26, 34.6, 0.45], [0, 0, z]);
    kit.boxes("white", [26, 0.8, 0.8], [0, 17.1, 23.2]);
    kit.boxes("white", [26, 0.8, 0.8], [0, 11, 30.2]);

    // Street entrance: lit doors under a steel canopy.
    kit.box("head", [18, 0.3, 4], [0, 17.6, 2.6]);
    for (const x of [-6, -2, 2, 6]) kit.box("trim", [0.3, 0.3, 4], [x, 17.8, 2.6]);
    kit.box("chrome", [24, 9, 0.6], [0, 21.8, 6]);
    for (const x of [-10.5, 10.5]) kit.cylinder("chrome", 0.4, 5.3, [x, 25, 3.1], "z", 8);
  },
};
