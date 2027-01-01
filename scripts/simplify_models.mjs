// Reduce each material separately. Weight normals and baked colours to preserve
// panel creases and trim when collapsing vertices across shading seams.
import { readFileSync } from "node:fs";
import { MeshoptSimplifier } from "../frontend/node_modules/meshoptimizer/meshopt_simplifier.js";

await MeshoptSimplifier.ready;
const { budget, parts } = JSON.parse(readFileSync(0, "utf8"));
const original = parts.reduce((sum, p) => sum + p.indices.length, 0);
let remaining = budget * 3;
let total = original;
const result = [];
for (const { indices, positions, attributes } of parts) {
  // Small parts first so the larger surfaces can absorb any rounding error.
  const share = 3 * Math.floor(remaining * indices.length / total / 3);
  const target = Math.min(indices.length, Math.max(96, share));
  const [reduced] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(indices), new Float32Array(positions), 3,
    new Float32Array(attributes), 7, [0.01, 0.01, 0.01, 0.02, 0.02, 0.02, 0.05],
    null, target, 1, ["Permissive", "Prune"],
  );
  const kept = reduced.length ? reduced : indices;
  remaining -= kept.length;
  total -= indices.length;
  result.push(Array.from(kept));
}
process.stdout.write(JSON.stringify(result));
