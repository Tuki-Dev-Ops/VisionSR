import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { SnowCover, Snowfall } from "./effects/snow.ts";
import { ContactShadows } from "./effects/occlusion.ts";

test("switching drives keeps just one snow shader on shared vehicle paint", () => {
  const paint = new THREE.MeshStandardMaterial();
  const original = paint.onBeforeCompile;
  const first = new SnowCover(), next = new SnowCover();
  first.apply(paint, "object");
  const key = paint.customProgramCacheKey();
  next.apply(paint, "object");
  first.dispose();
  assert.equal(paint.customProgramCacheKey(), key);
  assert.notEqual(paint.onBeforeCompile, original);
  next.dispose();
  assert.equal(paint.onBeforeCompile, original);
});

test("snow fade uses floating point GLSL arguments", () => {
  const snow = new Snowfall();
  assert.match(snow.mesh.material.vertexShader, /smoothstep\(\d+\.\d+, \d+\.\d+, away\)\)/);
  snow.dispose();
});

test("contact shadows follow pavement height even after buffer growth", () => {
  const shadows = new ContactShadows(1);
  shadows.begin();
  shadows.add(0, 0, 0, 1, 1, 1, 1);
  shadows.add(1, 1, 0, 1, 1, 1, 1, true, 0.13);
  shadows.end();
  const z = shadows.mesh.geometry.getAttribute("baseZ");
  assert.equal(z.getX(0), 0);
  assert.equal(z.getX(1), Math.fround(0.13));
  shadows.dispose();
});
