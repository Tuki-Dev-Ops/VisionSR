import assert from "node:assert/strict";
import test from "node:test";
import { DASH, mountedLens, project, roadPoint } from "./frontVision.ts";

for (const lens of [DASH, mountedLens(58, 16 / 9, -0.05, 1.25, 2.45)]) {
  test(`front camera ground projection round-trips for offset ${lens.offset}`, () => {
    for (const [ahead, right] of [[7, -1.6], [15, 2.8], [34, 0]]) {
      const pixel = project(lens, ahead, right, 0)!;
      const metres = roadPoint(lens, ...pixel)!;
      assert.ok(Math.abs(metres[0] - ahead) < 1e-6);
      assert.ok(Math.abs(metres[1] - right) < 1e-6);
    }
    assert.equal(roadPoint(lens, 0.5, 0.1), null);
    assert.equal(project(lens, -1, 0, 1), null);
    assert.equal(roadPoint(lens, ...project(lens, 100, 0, 0)!), null);
  });
}
