import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { degrees, drivenPath } from "./routeMap.ts";
import type { Point } from "./world.ts";

const path: Point[] = [[0, 0], [3, 4], [3, 14], [8, 14]];

test("Wonju pin uses the first video sample and lies within the satellite crop", () => {
  const snapshot = new URL("../../../ai/configs/driving/wonju-bugwon-ro.json.gz", import.meta.url);
  const { origin, route, progress } = JSON.parse(gunzipSync(readFileSync(snapshot)).toString());
  const [[x, y]] = drivenPath({ path: route, progress });
  const [lon, lat] = degrees(origin)(x, y);
  // The API offsets and smooths this road centreline to form the replay lane.
  const offsetMetres = Math.hypot((lon - 127.964137) * 88500, (lat - 37.423990) * 111000);
  assert.ok(offsetMetres < 2);
  const crop = new URL("../../public/driving/satellite/wonju-bugwon-ro.json", import.meta.url);
  const { bounds: [w, s, e, n] } = JSON.parse(readFileSync(crop, "utf8"));
  assert.ok(w < x && x < e && s < y && y < n);
});

test("cuts at replay distances and keeps interior turns", () => {
  assert.deepEqual(drivenPath({ path, progress: [2.5, 17] }),
    [[1.5, 2], [3, 4], [3, 14], [5, 14]]);
  assert.deepEqual(drivenPath({ path, progress: [5, 15] }), [[3, 4], [3, 14]]);
});

test("short and stationary drives have two endpoints", () => {
  assert.deepEqual(drivenPath({ path, progress: [7, 8] }), [[3, 6], [3, 7]]);
  assert.deepEqual(drivenPath({ path, progress: [7] }), [[3, 6], [3, 6]]);
});

test("local east and north project to longitude and latitude", () => {
  const project = degrees([127, 37.5]);
  assert.deepEqual(project(0, 0), [127, 37.5]);
  const [lon, lat] = project(88.43, -111);
  assert.ok(Math.abs(lon - 127.001) < 0.000001);
  assert.ok(Math.abs(lat - 37.499) < 0.000001);
});
