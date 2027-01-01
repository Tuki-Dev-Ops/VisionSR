import * as THREE from "three";
import type { Drive } from "./world.ts";

/** Split long edges for culling without moving any vertices off the surveyed line. */
export function barrierSegments(ways: Drive["barriers"] = []) {
  return ways.flatMap(({ id, kind, line, height, width }) => {
    if (line.length === 1) {
      const [x, y] = line[0];
      // Point gates have no mapped direction. Mark the hinge, not a guessed span.
      const diameter = kind.includes("gate") ? 0.16 : width;
      return [{ id, kind, height, width: diameter, length: diameter, pose: { x, y, heading: 0 } }];
    }
    return line.slice(1).flatMap(([x, y], i) => {
      const [a, b] = line[i];
      const dx = x - a, dy = y - b;
      const span = Math.hypot(dx, dy);
      const count = Math.ceil(span / 12);
      return Array.from({ length: count }, (_, j) => ({
        id, kind, height, width, length: span / count,
        pose: { x: a + dx * (j + 0.5) / count, y: b + dy * (j + 0.5) / count,
          heading: Math.atan2(dy, dx) },
      }));
    });
  });
}

export class Barriers extends THREE.Group {
  readonly segments: ReturnType<typeof barrierSegments>;
  private readonly tiles = new Map<THREE.InstancedMesh, THREE.Box3>();
  readonly surface = new THREE.MeshStandardMaterial({ roughness: 0.78 });

  constructor(ways: Drive["barriers"]) {
    super();
    this.segments = barrierSegments(ways);
    const tiles = new Map<string, { matrix: THREE.Matrix4; color: number }[]>();
    const box = new THREE.BoxGeometry();
    const transform = new THREE.Object3D();
    for (const { pose, length, width, height, kind } of this.segments) {
      const { x, y, heading } = pose;
      const key = Math.floor(x / 80) + "," + Math.floor(y / 80);
      if (!tiles.has(key)) tiles.set(key, []);
      const parts = tiles.get(key)!;
      const add = (offset: number, z: number, l: number, w: number, h: number, color: number) => {
        transform.position.set(x + Math.cos(heading) * offset, y + Math.sin(heading) * offset, z);
        transform.rotation.z = heading;
        transform.scale.set(l, w, h);
        transform.updateMatrix();
        parts.push({ matrix: transform.matrix.clone(), color });
      };
      if (kind === "fence" || kind === "guard_rail" || kind === "railing") {
        const count = Math.ceil(length / 2);
        for (let i = 0; i <= count; i++) {
          add(length * (i / count - 0.5), height / 2 - 0.03, 0.075, width, height + 0.06, 0x505c63);
        }
        const rails = kind === "guard_rail" ? 1 : 3;
        for (let i = 0; i < rails; i++) {
          add(0, height * (0.88 - i * 0.29), length, width, rails === 1 ? 0.22 : 0.055, 0x96a1a7);
        }
      } else {
        add(0, height / 2 - 0.03, length, width, height + 0.06, kind === "hedge" ? 0x456439 : 0xaba79d);
        if (kind === "wall") add(0, height - 0.04, length, width + 0.06, 0.08, 0x74736e);
      }
    }
    for (const parts of tiles.values()) {
      const mesh = new THREE.InstancedMesh(box, this.surface, parts.length);
      const tint = new THREE.Color();
      parts.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, tint.setHex(color));
      });
      mesh.computeBoundingBox();
      this.tiles.set(mesh, mesh.boundingBox!);
      this.add(mesh);
    }
  }

  cull(x: number, y: number, radius: number) {
    for (const [mesh, { min, max }] of this.tiles) {
      const dx = Math.max(min.x - x, 0, x - max.x);
      const dy = Math.max(min.y - y, 0, y - max.y);
      mesh.visible = dx * dx + dy * dy <= radius * radius;
    }
  }

  dispose() {
    for (const mesh of this.tiles.keys()) mesh.dispose();
    this.surface.dispose();
  }
}
