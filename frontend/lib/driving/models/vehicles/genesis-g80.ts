import type { Section, Vec2, Vec3, Vehicle } from "../kit.ts";

/** Body slice. `shoulder` is the crease that falls in one long arc from lamp to lamp. */
const slice = (
  x: number,
  half: number,
  sill: number,
  shoulder: number,
  belt: number,
  deck: number,
): Section => ({
  x,
  ring: [
    [half * 0.88, sill],
    [half * 0.98, sill + 0.09],
    [half, (sill + shoulder) / 2],
    [half * 0.99, shoulder],
    [half * 0.92, belt],
    [half * 0.6, deck - 0.012],
    [0.02, deck],
  ],
});

const BODY = [
  slice(-2.5, 0.78, 0.4, 0.7, 0.99, 1.06),
  slice(-2.43, 0.86, 0.31, 0.7, 1.0, 1.07),
  slice(-2.1, 0.925, 0.24, 0.71, 1.0, 1.055),
  slice(-1.365, 0.95, 0.2, 0.745, 0.985, 1.04),
  slice(-0.5, 0.95, 0.18, 0.79, 0.965, 1.0),
  slice(0.4, 0.95, 0.18, 0.825, 0.95, 0.99),
  slice(1.05, 0.95, 0.18, 0.84, 0.93, 0.99),
  slice(1.645, 0.95, 0.2, 0.835, 0.9, 0.955),
  slice(2.05, 0.93, 0.21, 0.815, 0.865, 0.91),
  slice(2.32, 0.87, 0.23, 0.78, 0.82, 0.865),
  slice(2.44, 0.77, 0.26, 0.745, 0.785, 0.82),
  slice(2.5, 0.6, 0.3, 0.71, 0.75, 0.77),
];

/** Side glass: x, half width and height at the bottom, then at the top. */
const GLASS = [
  [-2.05, 0.7, 0.98, 0.66, 1.07],
  [-1.15, 0.82, 0.95, 0.595, 1.385],
  [-0.7, 0.845, 0.94, 0.61, 1.428],
  [-0.25, 0.85, 0.93, 0.62, 1.442],
  [0.2, 0.845, 0.92, 0.61, 1.405],
  [1.02, 0.79, 0.9, 0.74, 0.965],
] as const;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Half width of the body at a point, so that trim can follow the skin. */
function skin(x: number, z: number): number {
  const i = Math.max(1, BODY.findIndex((s) => s.x >= x));
  const [a, b] = [BODY[i - 1], BODY[i]];
  const t = (x - a.x) / (b.x - a.x);
  const ring = a.ring.map(([y, h], k): Vec2 => [mix(y, b.ring[k][0], t), mix(h, b.ring[k][1], t)]);
  const k = Math.max(1, ring.findIndex(([, h]) => h >= z));
  const [low, high] = [ring[k - 1], ring[k]];
  return mix(low[0], high[0], (z - low[1]) / (high[1] - low[1]));
}

/** A point just outside the side glass, `t` of the way up. */
function pane(x: number, t: number): Vec3 {
  const i = Math.max(1, GLASS.findIndex((g) => g[0] >= x));
  const [a, b] = [GLASS[i - 1], GLASS[i]];
  const at = (k: number) => mix(a[k], b[k], (x - a[0]) / (b[0] - a[0]));
  return [x, mix(at(1), at(3), t) + 0.016, mix(at(2), at(4), t) + 0.004];
}

export const genesisG80: Vehicle = {
  id: "genesis-g80",
  brand: "Genesis",
  name: "G80 (RG3)",
  kind: "sedan",
  size: [5.005, 1.925, 1.465],
  paints: [0xf0f1f2, 0x15171a, 0x6f757d, 0x24382f, 0x23304a],
  build(kit) {
    /** Band along the skin through the given x positions; `inner` starts it on the flat end. */
    const band = (
      part: "head" | "tail" | "trim" | "chrome" | "amber",
      xs: readonly number[],
      z0: number,
      z1: number,
      out: number,
      inner?: number,
    ) => {
      const point = (x: number, z: number): Vec3 => [
        x + (Math.abs(x) > 2.3 ? Math.sign(x) * out : 0),
        skin(x, z) + out,
        z,
      ];
      const columns = xs.map((x) => [point(x, z0), point(x, z1)] as const);
      if (inner !== undefined) {
        const x = xs[0] + Math.sign(xs[0]) * out;
        columns.unshift([[x, inner, z0], [x, inner, z1]]);
      }
      for (let i = 1; i < columns.length; i++) {
        const [a, b] = [columns[i - 1], columns[i]];
        kit.panels(part, [a[0], b[0], b[1], a[1]]);
      }
    };

    kit.loft("paint", BODY);
    kit.loft("glass", GLASS.map(([x, base, z0, top, z1]) => ({ x, ring: [[base, z0], [top, z1]] })));
    kit.loft(
      "paint",
      GLASS.slice(1, 5).map(([x, , , top, z1]) => ({
        x,
        ring: [
          [top + 0.03, z1 - 0.035],
          [top - 0.02, z1 + 0.012],
          [0.02, z1 + 0.023],
        ],
      })),
    );
    // Broad C-pillar running into the boot, which gives the fastback look.
    kit.panels("paint", [pane(-2.05, 0), pane(-1.55, 0), pane(-1.15, 0.72), pane(-1.15, 1), pane(-2.05, 1)]);
    kit.panels("paint", [pane(-1.15, 1), pane(-1.15, 0.72), pane(-0.85, 1)]);
    kit.panels("paint", [
      [-1.13, 0.615, 1.4],
      [-1.13, 0.53, 1.402],
      [-2.05, 0.58, 1.085],
      [-2.05, 0.68, 1.078],
    ]);
    // A-pillars.
    kit.panels("paint", [
      [0.18, 0.628, 1.415],
      [1.02, 0.756, 0.972],
      [1.02, 0.7, 0.982],
      [0.18, 0.56, 1.425],
    ]);
    kit.panels("paint", [pane(0.2, 1), pane(1.02, 1), pane(1.02, 0.2), pane(0.86, 0.45), pane(0.2, 0.9)]);
    // B-pillar and the bright line under the windows.
    kit.panels("trim", [pane(-0.36, 0), pane(-0.27, 0), pane(-0.27, 0.95), pane(-0.36, 0.95)]);
    const bright = [-1.6, -1.15, -0.7, -0.25, 0.2, 0.8].map((x) => {
      const z = mix(1.0, 0.965, (x + 1.6) / 2.4);
      return [x, skin(x, z - 0.03) - 0.005, z] as Vec3;
    });
    for (let i = 1; i < bright.length; i++) {
      const [a, b] = [bright[i - 1], bright[i]];
      const lift = ([x, y, z]: Vec3): Vec3 => [x, y - 0.012, z + 0.022];
      kit.panels("chrome", [a, b, lift(b), lift(a)]);
    }

    // Crest grille: a shield that comes to a point just above the road.
    const crest = (x: number, grow: number): Vec3[] => {
      const half: Vec2[] = [
        [0.4 + grow, 0.755 + grow],
        [0.49 + grow, 0.65],
        [0.42 + grow, 0.48 - grow],
        [0.2 + grow / 2, 0.32 - grow],
      ];
      return [
        ...half.map(([y, z]) => [x, y, z] as Vec3),
        [x, 0, 0.255 - grow],
        ...[...half].reverse().map(([y, z]) => [x, -y, z] as Vec3),
      ];
    };
    kit.panel("chrome", crest(2.512, 0.02));
    kit.panel("trim", crest(2.524, 0));
    // Diamond mesh, kept inside the shield.
    const edge = (z: number) =>
      z > 0.65 ? mix(0.49, 0.4, (z - 0.65) / 0.105)
      : z > 0.48 ? mix(0.42, 0.49, (z - 0.48) / 0.17)
      : z > 0.32 ? mix(0.2, 0.42, (z - 0.32) / 0.16)
      : mix(0, 0.2, (z - 0.255) / 0.065);
    for (let start = -0.9; start < 0.5; start += 0.115) {
      const inside: Vec2[] = [];
      for (let z = 0.28; z <= 0.735; z += 0.0065) {
        const y = start + (z - 0.28) * 1.1;
        if (Math.abs(y) < edge(z) - 0.02) inside.push([y, z]);
      }
      if (inside.length < 8) continue;
      const [[y0, z0], [y1, z1]] = [inside[0], inside[inside.length - 1]];
      kit.panels("grey", [
        [2.535, y0, z0],
        [2.535, y0 + 0.012, z0],
        [2.535, y1 + 0.012, z1],
        [2.535, y1, z1],
      ]);
    }
    // Lower intakes either side of the shield.
    band("trim", [2.5, 2.44, 2.36], 0.36, 0.45, 0.012, 0.44);

    // Two lines everywhere: head lamps, front wings, tail lamps.
    const nose = [2.5, 2.44, 2.32, 2.05];
    const rear = [-2.5, -2.43, -2.1];
    for (const z of [0.585, 0.68]) {
      band("trim", nose, z - 0.036, z + 0.036, 0.012, 0.535);
      band("head", nose, z - 0.021, z + 0.021, 0.026, 0.545);
      band("amber", [1.0, 1.2], z - 0.01, z + 0.01, 0.014);
    }
    for (const z of [0.8, 0.9]) {
      band("trim", rear, z - 0.03, z + 0.03, 0.012, 0.37);
      band("tail", rear, z - 0.02, z + 0.02, 0.024, 0.38);
    }

    // Plate, diffuser and exhausts.
    kit.box("white", [0.03, 0.52, 0.11], [-2.51, 0, 0.58]);
    kit.box("trim", [0.12, 1.3, 0.13], [-2.455, 0, 0.375]);
    kit.boxes("chrome", [0.04, 0.2, 0.075], [-2.51, 0.5, 0.385]);
    kit.boxes("tyre", [0.04, 0.16, 0.045], [-2.522, 0.5, 0.385]);

    band("chrome", [-0.95, -0.5, 0.4, 1.15], 0.27, 0.29, 0.014);
    for (const x of [-1.02, -0.2, 0.95]) {
      const seam = [0.32, 0.5, 0.78, 0.92].map((z) => [x, skin(x, z) + 0.011, z] as Vec3);
      for (let i = 1; i < seam.length; i++) {
        const [a, b] = [seam[i - 1], seam[i]];
        kit.panels("trim", [a, [x + 0.012, a[1], a[2]], [x + 0.012, b[1], b[2]], b]);
      }
    }
    kit.boxes("chrome", [0.2, 0.03, 0.022], [-0.02, 0.945, 0.86]);
    kit.boxes("chrome", [0.2, 0.03, 0.022], [-0.88, 0.945, 0.84]);

    kit.boxes("trim", [0.08, 0.16, 0.03], [0.72, 0.92, 0.975]);
    kit.boxes("paint", [0.13, 0.2, 0.12], [0.74, 1.03, 1.03]);
    kit.boxes("glass", [0.02, 0.17, 0.09], [0.67, 1.03, 1.03]);

    const axles = [1.645, -1.365];
    for (const x of axles) {
      const arch = Array.from({ length: 13 }, (_, k): Vec3 => {
        const angle = mix(-0.35, Math.PI + 0.35, k / 12);
        return [x + 0.4 * Math.cos(angle), 0.962, 0.36 + 0.4 * Math.sin(angle)];
      });
      kit.panels("trim", arch);
      // Gaps between the five spokes.
      for (let k = 0; k < 5; k++) {
        const spoke = (angle: number, r: number): Vec3 => {
          const a = (k * 2 * Math.PI) / 5 + angle;
          return [x + r * Math.cos(a), 0.995, 0.36 + r * Math.sin(a)];
        };
        kit.panels("trim", [spoke(0, 0.08), spoke(-0.42, 0.21), spoke(0.42, 0.21)]);
      }
    }
    kit.wheels(axles, 0.86, 0.36);
  },
};
