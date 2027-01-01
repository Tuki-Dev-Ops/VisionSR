import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as THREE from "three";
import { City } from "./city.ts";
import { loadCity } from "./models.ts";

const wall = new THREE.MeshBasicMaterial();
const materials = { tower: wall, office: wall, shop: wall, roof: new THREE.MeshBasicMaterial() };

for (const id of ["wonju-bugwon-ro", "sapyeong-daero", "teheran-ro"]) {
  test(`render local snapshot ${id}`, async (t) => {
    const file = id + ".json.gz";
    const bytes = readFileSync(new URL("../../public/driving/city/" + file, import.meta.url));
    assert.deepEqual(bytes, readFileSync(new URL("../../../ai/configs/driving/city/" + file, import.meta.url)));
    t.mock.method(globalThis, "fetch", async (url: string) => {
      assert.equal(url, "/driving/city/" + file);
      return new Response(bytes);
    });
    const buildings = await loadCity(id);
    const city = new City(buildings, materials);
    assert.ok(city.children.length > 1 && city.children.length < buildings.length);
    const expected = buildings.flatMap(({ ring, holes = [], h }) =>
      [ring, ...holes].flatMap(points => points.map(([x, y]) => [x, y, h].map(Math.fround).join()))
    );
    const actual: string[] = [];
    city.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh) || mesh.material !== materials.roof) return;
      const positions = mesh.geometry.getAttribute("position");
      for (let i = 0; i < positions.count; i++) {
        actual.push(new THREE.Vector3().fromBufferAttribute(positions, i).toArray().join());
      }
    });
    assert.deepEqual(actual.sort(), expected.sort());
    city.cull(...buildings[0].ring[0], 350);
    assert.ok(city.children.some(tile => tile.visible));
    assert.ok(city.children.some(tile => !tile.visible));
  });
}

test("courtyard stays open and culling includes walls beyond the tile edge", () => {
  const city = new City([{
    ring: [[95, 0], [95, 20], [115, 20], [115, 0]],
    holes: [[[100, 5], [110, 5], [110, 15], [100, 15]]],
    low: 3, h: 15,
  }], materials);
  const down = (x: number) => new THREE.Raycaster(
    new THREE.Vector3(x, 10, 40), new THREE.Vector3(0, 0, -1)
  ).intersectObject(city);
  assert.equal(down(105).length, 0);
  assert.equal(down(97)[0].point.z, 15);
  assert.equal(new THREE.Box3().setFromObject(city).min.z, 3);
  city.cull(125, 10, 10);
  assert.ok(city.children[0].visible);
  city.cull(126, 10, 10);
  assert.ok(!city.children[0].visible);
});
