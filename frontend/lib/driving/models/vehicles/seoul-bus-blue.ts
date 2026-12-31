import type { Section, Vec2, Vehicle } from "../kit.ts";

/** Right-hand half of a body slice: rounded corners at the bottom and top, bottom to top. */
const round = (half: number, z0: number, z1: number, c: number): Vec2[] => {
  const pts: Vec2[] = [];
  for (const deg of [-90, -45, 0]) {
    const a = (deg * Math.PI) / 180;
    pts.push([half - c + c * Math.cos(a), z0 + c + c * Math.sin(a)]);
  }
  for (const deg of [0, 45, 90]) {
    const a = (deg * Math.PI) / 180;
    pts.push([half - c + c * Math.cos(a), z1 - c + c * Math.sin(a)]);
  }
  return pts;
};

const body = (x: number, half: number, z0: number, z1: number, c: number): Section => ({
  x,
  ring: round(half, z0, z1, c),
});

export const seoulBusBlue: Vehicle = {
  id: "seoul-bus-blue",
  brand: "Hyundai",
  name: "Seoul trunk-line low-floor city bus",
  kind: "bus",
  size: [11.0, 2.49, 3.4],
  paints: [0x1f5fbf],
  build(kit) {
    kit.loft("paint", [
      body(-5.5, 1.08, 0.5, 2.95, 0.3),
      body(-5.3, 1.2, 0.3, 3.08, 0.4),
      body(-4.0, 1.235, 0.3, 3.1, 0.45),
      body(0, 1.235, 0.3, 3.1, 0.45),
      body(4.0, 1.235, 0.3, 3.1, 0.45),
      body(5.0, 1.235, 0.3, 3.08, 0.45),
      body(5.3, 1.2, 0.35, 2.95, 0.4),
      body(5.5, 1.08, 0.55, 2.7, 0.3),
    ]);

    // Huge windscreen, then the dark window band. The right side has two doors (y negative),
    // so its band is cut into pieces around them.
    kit.panel("glass", [
      [5.52, -1.0, 1.15],
      [5.52, 1.0, 1.15],
      [5.52, 1.0, 2.6],
      [5.52, -1.0, 2.6],
    ]);
    kit.panel("glass", [
      [-4.9, 1.25, 1.2],
      [4.9, 1.25, 1.2],
      [4.9, 1.25, 2.4],
      [-4.9, 1.25, 2.4],
    ]);
    kit.panel("glass", [
      [-4.9, -1.25, 1.2],
      [-1.5, -1.25, 1.2],
      [-1.5, -1.25, 2.4],
      [-4.9, -1.25, 2.4],
    ]);
    kit.panel("glass", [
      [-0.1, -1.25, 1.2],
      [3.45, -1.25, 1.2],
      [3.45, -1.25, 2.4],
      [-0.1, -1.25, 2.4],
    ]);
    // Middle door and front door, glazed from the floor line up.
    kit.panel("glass", [
      [-1.5, -1.25, 0.6],
      [-0.1, -1.25, 0.6],
      [-0.1, -1.25, 2.4],
      [-1.5, -1.25, 2.4],
    ]);
    kit.panel("glass", [
      [3.45, -1.25, 0.6],
      [4.75, -1.25, 0.6],
      [4.75, -1.25, 2.4],
      [3.45, -1.25, 2.4],
    ]);
    kit.box("trim", [0.03, 0.02, 1.8], [-0.8, -1.245, 1.5]);
    kit.box("trim", [0.03, 0.02, 1.8], [4.1, -1.245, 1.5]);

    // Dark destination sign above the windscreen; no lettering.
    kit.box("trim", [0.1, 1.5, 0.3], [5.46, 0, 2.8]);

    // Headlamps, red rear lamps, bumpers and the skirt.
    kit.boxes("head", [0.05, 0.4, 0.18], [5.5, 0.75, 0.9]);
    kit.boxes("tail", [0.05, 0.5, 0.18], [-5.5, 0.78, 1.05]);
    kit.box("trim", [0.12, 2.3, 0.22], [5.45, 0, 0.42]);
    kit.box("trim", [0.12, 2.3, 0.22], [-5.45, 0, 0.42]);
    kit.boxes("trim", [9.6, 0.05, 0.2], [0, 1.225, 0.4]);

    // Roof battery and AC pods, top at 3.40 m.
    kit.box("grey", [3.0, 1.6, 0.28], [-1.2, 0, 3.26]);
    kit.box("grey", [2.6, 1.6, 0.28], [2.2, 0, 3.26]);

    // Wheel arch shadows, then two axles: wheelbase 3.2 - (-2.2) = 5.4 m.
    kit.wheels([3.2, -2.2], 1.08, 0.48, 0.3);
    kit.boxes("trim", [1.0, 0.06, 0.5], [3.2, 1.22, 0.95]);
    kit.boxes("trim", [1.0, 0.06, 0.5], [-2.2, 1.22, 0.95]);
  },
};
