import type { Section, Vec2, Vec3, Vehicle } from "../kit.ts";

/** Lower-to-upper half outline of one body slice: sill, waist, shoulder, roof. */
const slice = (x: number, half: number, sill: number, roof: number): Section => ({
  x,
  ring: [
    [half * 0.97, sill],
    [half, sill + 0.15],
    [half, (sill + roof) / 2],
    [half * 0.97, roof - 0.12],
    [half * 0.88, roof],
  ],
});

/** Convex rounded rectangle in a plane, as an outline for `kit.panel`. */
const rounded = (u0: number, u1: number, v0: number, v1: number, r: number): Vec2[] => {
  const corners: [number, number, number][] = [
    [u1 - r, v0 + r, -Math.PI / 2],
    [u1 - r, v1 - r, 0],
    [u0 + r, v1 - r, Math.PI / 2],
    [u0 + r, v0 + r, Math.PI],
  ];
  return corners.flatMap(([cu, cv, a]) =>
    [0, 1, 2].map((k): Vec2 => {
      const t = a + (k * Math.PI) / 4;
      return [cu + r * Math.cos(t), cv + r * Math.sin(t)];
    }),
  );
};

/** Window band on one side, from floor to shoulder. Sits 0.015 m proud of the body. */
const sideGlass = (x0: number, x1: number, y: number): Vec3[] =>
  rounded(x0, x1, 1.2, 2.35, 0.12).map(([x, z]) => [x, y, z] as Vec3);

export const seoulBusGreen: Vehicle = {
  id: "seoul-bus-green",
  brand: "Hyundai",
  name: "Seoul village midibus (Green City type)",
  kind: "bus",
  size: [8.9, 2.29, 3.1],
  paints: [0x3a9b46],
  build(kit) {
    // Shorter, higher-floor body with a flat, older front and square-ish roof corners.
    kit.loft("paint", [
      slice(-4.45, 0.92, 0.48, 2.7),
      slice(-4.38, 1.08, 0.38, 2.88),
      slice(-3.9, 1.145, 0.38, 2.95),
      slice(0.0, 1.145, 0.38, 2.95),
      slice(2.0, 1.145, 0.38, 2.95),
      slice(3.9, 1.14, 0.38, 2.95),
      slice(4.36, 1.12, 0.42, 2.92),
      slice(4.45, 1.04, 0.48, 2.72),
    ]);

    // Side windows on both sides, separate panes split by pillars.
    for (const [x0, x1] of [
      [-3.8, -1.25],
      [-1.0, -0.1],
      [0.05, 2.4],
      [2.6, 3.45],
      [3.55, 4.2],
    ] as const) {
      kit.panel("glass", sideGlass(x0, x1, -1.16));
      kit.panel("glass", sideGlass(x0, x1, 1.16));
    }

    // Front door and middle door: right side only. Each has a centre post.
    kit.box("trim", [0.05, 0.05, 1.25], [3.025, -1.17, 1.78]);
    kit.box("trim", [0.05, 0.05, 1.25], [-0.55, -1.17, 1.78]);
    kit.box("trim", [0.9, 0.12, 0.06], [3.025, -1.2, 0.66]);
    kit.box("trim", [0.9, 0.12, 0.06], [-0.55, -1.2, 0.66]);

    // Roof air-conditioning pod.
    kit.box("paint", [2.6, 1.5, 0.16], [0, 0, 3.02]);

    // Flat front: two headlamps, a plain grille, a windscreen and a bumper.
    kit.panel(
      "glass",
      rounded(-0.95, 0.95, 1.2, 2.45, 0.15).map(([y, z]) => [4.46, y, z] as Vec3),
    );
    kit.boxes("head", [0.04, 0.34, 0.14], [4.46, 0.78, 1.55]);
    kit.box("trim", [0.05, 1.4, 0.26], [4.46, 0, 1.0]);
    kit.box("trim", [0.08, 2.1, 0.26], [4.43, 0, 0.56]);

    // Rear: tail lamps and bumper.
    kit.boxes("tail", [0.04, 0.2, 0.3], [-4.46, 0.82, 1.75]);
    kit.box("trim", [0.08, 2.1, 0.26], [-4.43, 0, 0.56]);

    // Mirror arms and heads, on the front corners.
    kit.boxes("trim", [0.06, 0.06, 0.4], [4.0, 1.2, 2.3]);
    kit.boxes("trim", [0.1, 0.08, 0.35], [4.05, 1.27, 2.3]);

    kit.wheels([2.1, -2.1], 0.95, 0.42, 0.26);
  },
};
