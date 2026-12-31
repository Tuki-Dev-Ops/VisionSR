import type { Part, Section, Vec2, Vec3, Vehicle } from "../kit.ts";

const NOSE = 2.4275;
const TAIL = -2.4275;
const AXLES = [1.567, -1.383] as const;
const WHEEL = 0.352;
const ARCH = 0.39;

/** Smooth curve through control points sorted by falling x. */
const curve = (points: readonly Vec2[]) => (x: number): number => {
  const last = points.length - 1;
  if (x >= points[0][0]) return points[0][1];
  if (x <= points[last][0]) return points[last][1];
  const i = points.findIndex(([px]) => px < x) - 1;
  const slope = (k: number) => {
    const [a, b] = [points[Math.max(k - 1, 0)], points[Math.min(k + 1, last)]];
    return (b[1] - a[1]) / (b[0] - a[0]);
  };
  const [[x0, v0], [x1, v1]] = [points[i], points[i + 1]];
  const h = x1 - x0;
  const t = (x - x0) / h;
  const u = 1 - t;
  return u * u * ((1 + 2 * t) * v0 + t * h * slope(i)) + t * t * ((3 - 2 * t) * v1 - u * h * slope(i + 1));
};

const deck = curve([
  [NOSE, 0.6], [2.36, 0.67], [2.2, 0.745], [1.9, 0.83], [1.5, 0.905], [1.1, 0.95],
  [0, 0.97], [-1, 1.0], [-1.8, 1.0], [-2.15, 1.015], [-2.36, 1.065], [TAIL, 1.06],
]);
const half = curve([
  [NOSE, 0.56], [2.36, 0.7], [2.2, 0.81], [1.9, 0.895], [1.5, 0.93], [0.8, 0.935],
  [-0.8, 0.94], [-1.5, 0.935], [-2.0, 0.875], [-2.3, 0.79], [TAIL, 0.7],
]);
const sill = curve([[NOSE, 0.3], [2.2, 0.21], [1.9, 0.19], [-1.8, 0.2], [-2.2, 0.27], [TAIL, 0.36]]);
/** The single arc from bonnet to ducktail that the whole car is drawn around. */
const roof = curve([
  [1.5, 0.89], [1.1, 1.105], [0.7, 1.3], [0.3, 1.435], [-0.1, 1.492], [-0.4, 1.49],
  [-0.8, 1.44], [-1.2, 1.345], [-1.6, 1.215], [-1.95, 1.085], [-2.2, 1.0],
]);
const cabinBase = curve([[1.5, 0.68], [1.1, 0.79], [0.4, 0.835], [-0.6, 0.825], [-1.4, 0.74], [-2.2, 0.56]]);
const cabinTop = curve([[1.5, 0.62], [1.1, 0.67], [0.4, 0.63], [-0.4, 0.61], [-1.2, 0.55], [-2.2, 0.46]]);

const body = (x: number): Section => {
  const [w, s, d] = [half(x), sill(x), deck(x)];
  const reach = Math.min(...AXLES.map((axle) => Math.abs(x - axle)));
  const low = reach < ARCH ? WHEEL + Math.sqrt(ARCH ** 2 - reach ** 2) : s;
  return {
    x,
    ring: [
      [w * 0.84, low],
      [w * 0.975, low + 0.025],
      [w, Math.max(s + (d - s) * 0.5, low + 0.04)],
      [w * 0.985, Math.max(s + (d - s) * 0.78, low + 0.065)],
      [w * 0.94, d - 0.035],
      [w * 0.84, d - 0.005],
      [w * 0.42, d + 0.012],
    ],
  };
};

const cabin = (x: number): Section => {
  const [top, rail, z] = [cabinTop(x), cabinBase(x), roof(x)];
  const belt = Math.min(deck(x) - 0.03, z - 0.02);
  return {
    x,
    ring: [
      [rail, belt],
      [top, belt + (z - belt) * 0.87],
      [top * 0.8, belt + (z - belt) * 0.965],
      [top * 0.4, z],
    ],
  };
};

/** Point on the flank at a given height, pushed out by `off`. */
const flank = (x: number, z: number, off = 0.012): Vec3 => {
  const { ring } = body(x);
  const i = Math.max(1, ring.findIndex((p) => p[1] >= z));
  const [[y0, z0], [y1, z1]] = [ring[i - 1], ring[i]];
  return [x, y0 + ((y1 - y0) * (z - z0)) / (z1 - z0) + off, z];
};

const arch = (axle: number) =>
  [0.392, 0.37, 0.28, 0.15, 0, -0.15, -0.28, -0.37, -0.392].map((d) => axle + d);

export const hyundaiIoniq6: Vehicle = {
  id: "hyundai-ioniq6",
  brand: "Hyundai",
  name: "Ioniq 6",
  kind: "sedan",
  size: [4.855, 1.88, 1.495],
  paints: [0xe9ebec, 0x17191c, 0x8f959b, 0x3a4350, 0x5b2f36],
  build(kit) {
    const stations = [
      TAIL, -2.36, -2.25, -2.1, -1.9, ...arch(AXLES[1]).reverse(), -0.6, 0, 0.6,
      ...arch(AXLES[0]).reverse(), 2.08, 2.2, 2.3, 2.37, NOSE,
    ];
    kit.loft("paint", stations.map(body));
    // Closes the wheel arches off from each other.
    kit.box("trim", [3.8, 1.3, 0.47], [0, 0, 0.455]);

    kit.loft("paint", [-2.2, -1.95, -1.7, -1.4, -1.1, -0.75, -0.4, -0.05, 0.3, 0.65, 1.0, 1.3, 1.5].map(cabin));

    // Windscreen and rear window: thin slabs sitting on the arc.
    const slab = (x: number, spread: number): Section => {
      const [, rail, edge, crown] = cabin(x).ring;
      const y = rail[0] * spread;
      const z = rail[1] + ((edge[1] - rail[1]) * (rail[0] - y)) / (rail[0] - edge[0]);
      return {
        x,
        ring: [[y, z - 0.03], [y, z + 0.014], [edge[0], edge[1] + 0.014], [crown[0], crown[1] + 0.014]],
      };
    };
    kit.loft("glass", [0.42, 0.65, 1.0, 1.3, 1.42].map((x) => slab(x, 0.95)));
    kit.loft("glass", [-1.86, -1.7, -1.4, -1.1, -0.85].map((x) => slab(x, 0.9)));
    kit.loft("glass", [-0.7, -0.4, -0.05, 0.28].map((x) => slab(x, 0.86)));

    // Side windows: [x, lower edge, upper edge], as fractions of the cabin side.
    const windows: readonly Vec3[] = [
      [1.2, 0.3, 0.34], [1.0, 0.2, 0.8], [0.65, 0.13, 0.9], [0.3, 0.12, 0.92], [-0.05, 0.12, 0.92],
      [-0.4, 0.12, 0.92], [-0.75, 0.13, 0.9], [-1.1, 0.17, 0.82], [-1.4, 0.3, 0.6], [-1.55, 0.42, 0.45],
    ];
    const side = (x: number, f: number): Vec3 => {
      const [[y0, z0], [y1, z1]] = cabin(x).ring;
      return [x, y0 + (y1 - y0) * f + 0.014, z0 + (z1 - z0) * f + 0.004];
    };
    for (let i = 1; i < windows.length; i++) {
      const [[xa, la, ua], [xb, lb, ub]] = [windows[i - 1], windows[i]];
      kit.panels("glass", [side(xa, la), side(xa, ua), side(xb, ub), side(xb, lb)]);
    }

    const patch = (part: Part, xa: number, xb: number, z0: number, z1: number, off?: number) =>
      kit.panels(part, [flank(xa, z0, off), flank(xa, z1, off), flank(xb, z1, off), flank(xb, z0, off)]);

    // Door shuts, flush handles and the dark sill.
    for (const x of [0.92, -0.2]) {
      const bends = [0.32, ...body(x).ring.slice(2, 5).map(([, z]) => z - 0.001)];
      for (let i = 1; i < bends.length; i++) patch("trim", x, x - 0.014, bends[i - 1], bends[i], 0.01);
    }
    for (const x of [0.02, -0.9]) patch("grey", x, x - 0.2, 0.8, 0.825, 0.014);
    kit.boxes("trim", [2.1, 0.06, 0.1], [0.09, 0.9, 0.24]);

    // Head lamps: a dark sliver round each corner, filled with pixels.
    const lamp = [2.37, 2.3, 2.2, 2.08];
    for (let i = 1; i < lamp.length; i++) patch("trim", lamp[i - 1], lamp[i], 0.535, 0.63);
    for (const x of [2.355, 2.32, 2.28, 2.235, 2.185]) {
      patch("head", x, x - 0.03, 0.587, 0.622, 0.024);
      patch("head", x, x - 0.03, 0.543, 0.578, 0.024);
    }
    // Low black intake with a pixel row at each end; the nose above it stays bare.
    kit.box("trim", [0.05, 1.06, 0.13], [NOSE, 0, 0.37]);
    for (const x of [2.36, 2.27]) patch("trim", x, x - 0.09, 0.32, 0.45);
    for (const y of [0.34, 0.39, 0.44, 0.49]) kit.boxes("head", [0.02, 0.032, 0.032], [NOSE + 0.03, y, 0.4]);

    // Ducktail, with the full-width pixel bar under its lip.
    kit.box("trim", [0.04, 1.32, 0.13], [TAIL, 0, 0.93]);
    patch("trim", -2.3, -2.42, 0.865, 0.985);
    for (let i = 0; i < 13; i++) {
      const y = i * 0.05;
      for (const z of [0.905, 0.955]) {
        const pixel = (at: number): Vec3[] =>
          [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]) => [TAIL - 0.032, at + a * 0.02, z + b * 0.02]);
        if (i === 0) kit.panel("tail", pixel(0));
        else kit.panels("tail", pixel(y));
      }
    }
    for (const x of [-2.31, -2.35, -2.39]) {
      patch("tail", x, x - 0.03, 0.885, 0.925, 0.024);
      patch("tail", x, x - 0.03, 0.935, 0.975, 0.024);
    }
    // Upper spoiler at the foot of the rear window, with the high brake light.
    kit.box("trim", [0.18, 1.0, 0.03], [-1.9, 0, 1.112]);
    kit.box("tail", [0.02, 0.5, 0.02], [-1.995, 0, 1.112]);
    kit.box("trim", [0.05, 1.24, 0.2], [TAIL, 0, 0.47]);
    kit.box("white", [0.02, 0.52, 0.11], [TAIL - 0.012, 0, 0.7]);

    kit.boxes("paint", [0.13, 0.2, 0.1], [0.92, 0.98, 1.03]);
    kit.boxes("trim", [0.08, 0.16, 0.03], [0.92, 0.89, 0.965]);
    kit.wheels(AXLES, 0.805, WHEEL, 0.235);
  },
};
