import * as THREE from "three";
import type { CityPart } from "./models.ts";

type Ring = [number, number][];
// scripts/build_city.py excludes footprints covered by dedicated landmark models.
export interface BuildingVolume {
  source?: "satellite" | "assumed" | "height" | "levels";
  ring: Ring;
  holes?: Ring[];
  low?: number;
  h: number;
  colour?: string;
}

const TILE = 100;

class Surface {
  positions: number[] = [];
  colors: number[] = [];
  uv: number[] = [];
  indices: number[] = [];

  vertex(p: THREE.Vector2, z: number, u: number, v: number, color: THREE.Color) {
    this.positions.push(p.x, p.y, z);
    this.uv.push(u, v);
    this.colors.push(color.r, color.g, color.b);
  }

  geometry() {
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    mesh.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    mesh.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    mesh.setIndex(this.indices);
    mesh.computeVertexNormals();
    mesh.computeBoundingBox();
    return mesh;
  }
}

function outline(ring: Ring, hole = false) {
  const points = ring.map(([x, y]) => new THREE.Vector2(x, y));
  if (points[0].equals(points.at(-1)!)) points.pop();
  // Keep solid space on the left of every wall.
  if (THREE.ShapeUtils.isClockWise(points) !== hole) points.reverse();
  return points;
}

function extrude(parts: Map<CityPart, Surface>, building: BuildingVolume) {
  function surface(part: CityPart) {
    if (!parts.has(part)) parts.set(part, new Surface());
    return parts.get(part)!;
  }
  const { h, low = 0 } = building;
  const outer = outline(building.ring);
  const holes = (building.holes ?? []).map((ring) => outline(ring, true));
  const color = new THREE.Color(building.colour ?? 0xffffff);
  const roof = surface("roof");
  const offset = roof.positions.length / 3;
  for (const face of THREE.ShapeUtils.triangulateShape(outer, holes)) {
    for (const i of face) roof.indices.push(offset + i);
  }
  for (const ring of [outer, ...holes]) {
    let u = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      roof.vertex(a, h, a.x, a.y, color);
      const end = u + a.distanceTo(b);
      function wall(part: CityPart, bottom: number, top: number) {
        const side = surface(part);
        const n = side.positions.length / 3;
        side.vertex(a, bottom, u, 1 - bottom, color);
        side.vertex(b, bottom, end, 1 - bottom, color);
        side.vertex(b, top, end, 1 - top, color);
        side.vertex(a, top, u, 1 - top, color);
        side.indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
      }
      if (low < 5) wall("shop", low, Math.min(5, h));
      if (h > 5) wall(h >= 50 ? "tower" : "office", Math.max(5, low), h);
      u = end;
    }
  }
}

export class City extends THREE.Group {
  private readonly tiles = new Map<THREE.Group, THREE.Box3>();

  constructor(buildings: BuildingVolume[], materials: Record<CityPart, THREE.Material>) {
    super();
    const batches = new Map<string, Map<CityPart, Surface>>();
    for (const building of buildings) {
      const [x, y] = building.ring[0];
      const prefix = building.source === "satellite" ? "sat:" : "";
      const key = prefix + Math.floor(x / TILE) + "," + Math.floor(y / TILE);
      if (!batches.has(key)) batches.set(key, new Map());
      extrude(batches.get(key)!, building);
    }
    for (const [key, parts] of batches) {
      const tile = new THREE.Group();
      tile.userData.satellite = key.startsWith("sat:");
      const bounds = new THREE.Box3();
      for (const [part, surface] of parts) {
        const geometry = surface.geometry();
        bounds.union(geometry.boundingBox!);
        tile.add(new THREE.Mesh(geometry, materials[part]));
      }
      this.tiles.set(tile, bounds);
      this.add(tile);
    }
  }

  cull(x: number, y: number, radius: number, satellite = true) {
    for (const [tile, { min, max }] of this.tiles) {
      const dx = Math.max(min.x - x, 0, x - max.x);
      const dy = Math.max(min.y - y, 0, y - max.y);
      tile.visible = (satellite || !tile.userData.satellite) && dx * dx + dy * dy <= radius * radius;
    }
  }
}
