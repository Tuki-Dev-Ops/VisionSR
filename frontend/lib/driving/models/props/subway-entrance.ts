import type { Model, Vec3 } from "../kit.ts";

/** Canopy eave height, rising toward the open end at +x. */
const eave = (x: number): number => 2.3 + ((x + 4.5) / 8.5) * 0.55;

const RIBS = [-4.42, -1.64, 1.14, 3.92];
const SIDE = 1.5;
const CROWN = 0.3;
const ARCH: readonly (readonly [number, number])[] = [
  [-SIDE, 0],
  [-0.85, CROWN * 0.75],
  [0, CROWN],
  [0.85, CROWN * 0.75],
  [SIDE, 0],
];

export const subwayEntrance: Model = {
  id: "subway-entrance",
  size: [9, 3.2, 3.6],
  build: (kit) => {
    // Granite walls and coping: two sides and the closed end at -x.
    kit.boxes("grey", [8.7, 0.18, 0.95], [-0.15, SIDE, 0.475]);
    kit.boxes("chrome", [8.72, 0.2, 0.08], [-0.15, SIDE, 0.99]);
    kit.box("grey", [0.18, 2.82, 0.95], [-4.41, 0, 0.475]);
    kit.box("chrome", [0.2, 2.8, 0.08], [-4.4, 0, 0.985]);

    // The ground cannot be cut, so the stairs are drawn flat, fading into a dark well.
    const strip = (part: "grey" | "trim" | "white" | "tyre", x0: number, x1: number, z: number) =>
      kit.panel(part, [[x0, -1.41, z], [x1, -1.41, z], [x1, 1.41, z], [x0, 1.41, z]]);
    strip("grey", 4.05, 4.5, 0.04);
    for (let i = 0; i < 5; i++) {
      const x = 3.7 - i * 0.4;
      strip(i < 2 ? "grey" : "trim", x, x + 0.3, 0.03);
      strip(i < 3 ? "white" : "grey", x + 0.3, x + 0.35, 0.04);
    }
    strip("tyre", -4.32, 4.05, 0.015);

    // Handrails following the flight down.
    for (const y of [-1.25, 1.25]) {
      kit.box("chrome", [3.4, 0.05, 0.05], [2.4, y, 0.92]);
      for (const x of [0.8, 4.0]) kit.box("chrome", [0.05, 0.05, 0.9], [x, y, 0.45]);
    }

    for (const x of RIBS) {
      const z = eave(x);
      kit.boxes("chrome", [0.1, 0.1, z - 0.95], [x, SIDE, (z + 0.95) / 2]);
      for (let i = 1; i < ARCH.length; i++) {
        const [y0, h0] = ARCH[i - 1];
        const [y1, h1] = ARCH[i];
        // A rib is a deep band hung just under the glass, seen from front and back.
        for (const face of [-0.05, 0.05]) {
          kit.panel("chrome", [
            [x + face, y0, z + h0 - 0.13],
            [x + face, y1, z + h1 - 0.13],
            [x + face, y1, z + h1 - 0.01],
            [x + face, y0, z + h0 - 0.01],
          ]);
        }
        kit.panel("chrome", [
          [x - 0.05, y0, z + h0 - 0.13],
          [x + 0.05, y0, z + h0 - 0.13],
          [x + 0.05, y1, z + h1 - 0.13],
          [x - 0.05, y1, z + h1 - 0.13],
        ]);
      }
    }

    // Glazing runs from the back wall to the front rib; purlins sit just above it.
    const [back, front] = [-4.5, 4.0];
    for (let i = 1; i < ARCH.length; i++) {
      const [y0, h0] = ARCH[i - 1];
      const [y1, h1] = ARCH[i];
      kit.panel("glass", [
        [back, y0, eave(back) + h0],
        [front, y0, eave(front) + h0],
        [front, y1, eave(front) + h1],
        [back, y1, eave(back) + h1],
      ]);
    }
    for (const [y, h] of ARCH) {
      const rail = (x: number, dy: number): Vec3 => [x, y + dy, eave(x) + h + 0.015];
      kit.panel("chrome", [rail(back, -0.04), rail(front, -0.04), rail(front, 0.04), rail(back, 0.04)]);
    }
    // Blank name board over the mouth, with the line-colour stripe.
    kit.box("white", [0.07, 2.9, 0.34], [3.96, 0, eave(3.92) - 0.28]);
    kit.box("green", [0.09, 2.92, 0.09], [3.96, 0, eave(3.92) - 0.41]);

    // Pole sign: a green ring facing both ways along the street.
    const [px, py, cz] = [4.4, 1.22, 3.22];
    kit.cylinder("chrome", 0.06, 2.86, [px, py, 1.43], "z", 8);
    const STEPS = 14;
    const point = (x: number, r: number, i: number): Vec3 => {
      const a = (i / STEPS) * Math.PI * 2;
      return [x, py + Math.cos(a) * r, cz + Math.sin(a) * r];
    };
    for (let i = 0; i < STEPS; i++) {
      for (const [x, part, r0, r1] of [
        [px + 0.07, "green", 0.22, 0.38],
        [px - 0.07, "green", 0.22, 0.38],
        [px + 0.05, "white", 0, 0.225],
        [px - 0.05, "white", 0, 0.225],
      ] as const) {
        const outer = [point(x, r1, i), point(x, r1, i + 1)];
        if (r0 === 0) kit.panel(part, [[x, py, cz], ...outer]);
        else kit.panel(part, [point(x, r0, i), ...outer, point(x, r0, i + 1)]);
      }
      kit.panel("green", [
        point(px - 0.07, 0.38, i),
        point(px + 0.07, 0.38, i),
        point(px + 0.07, 0.38, i + 1),
        point(px - 0.07, 0.38, i + 1),
      ]);
    }
  },
};
