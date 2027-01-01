// Run with Node 24+ after build_models.py. Exercise the real GLB decoder and
// instance buffers without requiring WebGL or an HTTP server.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Matrix4, Vector3, Color } from "../frontend/node_modules/three/build/three.module.js";
import { Instances, loadModels } from "../frontend/lib/driving/models.ts";

const root = process.argv[2] ?? "frontend/public/driving";
globalThis.ProgressEvent ??= class extends Event {};
globalThis.Request = class extends Request {
  constructor(url, init) { super(new URL(url, "http://localhost"), init); }
};
globalThis.fetch = async (input) => {
  const file = (input.url ?? input).split("/").pop();
  return new Response(await readFile(resolve(root, file)));
};
const models = await loadModels();
const instances = new Instances(models);
const viewer = new Vector3();
instances.begin(viewer);
const expected = new Map();
function expectModel(model, level) {
  for (const geometry of model[level].values()) {
    // gltfpack can reuse one geometry for several named models.
    if (!expected.has(geometry)) expected.set(geometry, new Map());
    const batches = expected.get(geometry);
    const key = model.meta.id + level;
    batches.set(key, (batches.get(key) ?? 0) + 1);
  }
}
for (const [id, model] of models) {
  const { parts = [], folder } = model.meta;
  for (const level of ["near", "far"]) {
    assert.ok(model[level].size, id + " " + level);
    for (const geometry of model[level].values()) {
      assert.equal(geometry.getAttribute("color").itemSize, 4);
      geometry.computeBoundingSphere();
      assert.ok(Number.isFinite(geometry.boundingSphere.radius));
    }
    if (folder === "parts") continue;
    instances.add(id, level === "near" ? 0 : 10000, 0, 0, 0, null, false);
    expectModel(model, level);
    for (const [part] of parts) {
      assert.equal(models.get(part)?.meta.folder, "parts", id);
      expectModel(models.get(part), level);
    }
  }
}
instances.end();
for (const mesh of instances.group.children) {
  const batches = expected.get(mesh.geometry);
  const match = [...batches].find(([, count]) => count === mesh.count);
  assert.ok(match, JSON.stringify([...batches]));
  batches.delete(match[0]);
  if (!batches.size) expected.delete(mesh.geometry);
}
assert.equal(expected.size, 0);

const car = models.get("bmw-5series");
assert.equal(car.meta.parts.length, 4);
const [wheel, dx, dy, dz, turn, sx, sy, sz] = car.meta.parts[0];
instances.begin(viewer);
instances.add(car.meta.id, 1, 2, 3, Math.PI / 2, null, true);
instances.add("pedestrian-1", 0, 0, 0, 0, "#ff0000", false);
instances.end();
function find(id, part) {
  const geometry = models.get(id).near.get(part);
  return instances.group.children.find(mesh => mesh.geometry === geometry);
}
const matrix = new Matrix4();
find(wheel, "detail").getMatrixAt(0, matrix);
const target = new Matrix4().makeRotationZ(Math.PI / 2 + turn)
  .scale(new Vector3(sx, sy, sz)).setPosition(1 - dy, 2 + dx, 3 + dz);
matrix.elements.forEach((v, i) => assert.ok(Math.abs(v - target.elements[i]) < 1e-5));
const color = new Color();
find("pedestrian-body", "paint").getColorAt(0, color);
assert.equal(color.getHex(), 0xff0000);
instances.begin(viewer);
instances.end();
assert.ok(instances.group.children.every(mesh => !mesh.visible && mesh.count === 0));
instances.dispose();
assert.equal(instances.group.children.length, 0);
console.log("Verified", models.size, "models and shared parts at both detail levels");
