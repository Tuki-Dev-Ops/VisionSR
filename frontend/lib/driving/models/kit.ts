/**
 * Sculpting kit for the vehicles and street furniture in the driving view.
 *
 * A model is code, not an asset: nothing to download, and every one ends up as at most
 * two geometries. `paint` takes a colour per instance; `detail` carries its own vertex
 * colours. A hundred cars of one model are therefore two draw calls.
 *
 * Axes are metres: x forward, y left, z up. The origin is on the ground at the centre.
 */
import * as THREE from "three";
import {
  mergeGeometries,
  toCreasedNormals,
} from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

/** Everything but `paint` has a fixed colour. */
const COLORS = {
  glass: 0x12161c,
  trim: 0x1c1f24,
  chrome: 0xb9bec7,
  tyre: 0x0c0d0f,
  head: 0xf4f7ff,
  tail: 0xe0252b,
  amber: 0xff9d1f,
  green: 0x2fae5f,
  white: 0xf1f3f5,
  grey: 0x7c828c,
  brown: 0x6b4a33,
  leaf: 0x3f6b3c,
  blue: 0x2d62c8,
  skin: 0xd0a27f,
} as const;

export type Part = "paint" | keyof typeof COLORS;

export interface Model {
  id: string;
  /** Overall size: length (x), width (y, without mirrors) and height (z). */
  size: Vec3;
  build: (kit: Kit) => void;
}

export interface Vehicle extends Model {
  brand: string;
  name: string;
  kind: "sedan" | "suv" | "hatch" | "van" | "truck" | "bus" | "taxi" | "emergency";
  /** Colours it is usually seen in on Korean roads. */
  paints: readonly number[];
}

export interface BuiltModel {
  paint: THREE.BufferGeometry | null;
  detail: THREE.BufferGeometry | null;
  triangles: number;
}

/** One slice across a body: half of its outline, from the bottom to the top, y >= 0. */
export interface Section {
  x: number;
  ring: readonly Vec2[];
}

export class Kit {
  private readonly parts: { part: Part; geometry: THREE.BufferGeometry }[] = [];

  private add(part: Part, geometry: THREE.BufferGeometry): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    flat.deleteAttribute("uv");
    this.parts.push({ part, geometry: flat });
  }

  /**
   * Skin stretched over sections, mirrored left to right and closed at both ends. This is
   * the tool for bodywork. Every ring needs the same number of points.
   */
  loft(part: Part, sections: readonly Section[]): void {
    const rings = sections.map(({ x, ring }) => [
      ...ring.map(([y, z]) => [x, -y, z] as Vec3),
      ...[...ring].reverse().map(([y, z]) => [x, y, z] as Vec3),
    ]);
    const count = rings[0].length;
    if (rings.some((ring) => ring.length !== count)) {
      throw new Error("loft: every section needs the same number of ring points");
    }
    const out: number[] = [];
    const triangle = (a: Vec3, b: Vec3, c: Vec3) => out.push(...a, ...b, ...c);
    for (let i = 1; i < rings.length; i++) {
      for (let k = 0; k < count; k++) {
        const n = (k + 1) % count;
        const [a, b, c, d] = [rings[i - 1][k], rings[i][k], rings[i][n], rings[i - 1][n]];
        triangle(a, b, c);
        triangle(a, c, d);
      }
    }
    for (const [ring, front] of [[rings[0], false], [rings[rings.length - 1], true]] as const) {
      for (let k = 1; k + 1 < count; k++) {
        if (front) triangle(ring[0], ring[k], ring[k + 1]);
        else triangle(ring[0], ring[k + 1], ring[k]);
      }
    }
    this.add(part, this.creased(out));
  }

  /** A flat or folded panel through 3 or more points, visible from both sides. */
  panel(part: Part, points: readonly Vec3[]): void {
    const out: number[] = [];
    for (let k = 1; k + 1 < points.length; k++) {
      out.push(...points[0], ...points[k], ...points[k + 1]);
    }
    this.add(part, this.creased(out));
  }

  /** `panel`, and its mirror image on the other side. */
  panels(part: Part, points: readonly Vec3[]): void {
    this.panel(part, points);
    this.panel(part, [...points].reverse().map(([x, y, z]) => [x, -y, z] as Vec3));
  }

  /** `size` and `at` are x, y, z; `at` is the centre. */
  box(part: Part, size: Vec3, at: Vec3): void {
    this.add(part, new THREE.BoxGeometry(...size).translate(...at));
  }

  /** `box`, and its mirror image on the other side. */
  boxes(part: Part, size: Vec3, at: Vec3): void {
    this.box(part, size, at);
    this.box(part, size, [at[0], -at[1], at[2]]);
  }

  /** `at` is the centre; `radiusEnd` makes a cone. */
  cylinder(
    part: Part,
    radius: number,
    length: number,
    at: Vec3,
    axis: "x" | "y" | "z" = "z",
    segments = 12,
    radiusEnd = radius,
  ): void {
    const geometry = new THREE.CylinderGeometry(radiusEnd, radius, length, segments);
    if (axis === "x") geometry.rotateZ(-Math.PI / 2);
    if (axis === "z") geometry.rotateX(Math.PI / 2);
    this.add(part, geometry.translate(...at));
  }

  sphere(part: Part, radius: number, at: Vec3, segments = 10): void {
    this.add(
      part,
      new THREE.IcosahedronGeometry(radius, segments > 10 ? 2 : 1).translate(...at),
    );
  }

  /** Axles at each `x`. `y` is the centre of the left tyre. */
  wheels(axles: readonly number[], y: number, radius = 0.34, width = 0.23): void {
    for (const x of axles) {
      for (const side of [-1, 1]) {
        this.cylinder("tyre", radius, width, [x, side * y, radius], "y", 18);
        this.cylinder("chrome", radius * 0.66, width + 0.02, [x, side * y, radius], "y", 10);
        this.cylinder("trim", radius * 0.2, width + 0.04, [x, side * y, radius], "y", 6);
      }
    }
  }

  finish(): BuiltModel {
    const merge = (parts: typeof this.parts) =>
      parts.length > 0 ? mergeGeometries(parts.map(({ geometry }) => geometry)) : null;
    for (const { part, geometry } of this.parts) {
      if (part === "paint") continue;
      const count = geometry.getAttribute("position").count;
      const { r, g, b } = new THREE.Color(COLORS[part]);
      const color = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) color.set([r, g, b], i * 3);
      geometry.setAttribute("color", new THREE.BufferAttribute(color, 3));
    }
    const paint = merge(this.parts.filter(({ part }) => part === "paint"));
    const detail = merge(this.parts.filter(({ part }) => part !== "paint"));
    const vertices = [paint, detail].reduce(
      (sum, geometry) => sum + (geometry?.getAttribute("position").count ?? 0),
      0,
    );
    return { paint, detail, triangles: vertices / 3 };
  }

  private creased(vertices: number[]): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    return toCreasedNormals(geometry, 0.5);
  }
}

export function buildModel(model: Model): BuiltModel {
  const kit = new Kit();
  model.build(kit);
  return kit.finish();
}
