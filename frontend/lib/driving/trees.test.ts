import assert from "node:assert/strict";
import test from "node:test";
import { RoadIndex, streetscape } from "./roads.ts";
import type { Drive } from "./world.ts";

test("tree coordinates stay on their surveyed positions, including off-road trees", () => {
  const drive = {
    path: [[0, 0], [100, 0]], trees: [[10.15, -8.2], [21, 12]],
    route_signals: [], bus_stops: [], subway: [], crossings: [], landmarks: [],
  } as unknown as Drive;
  const props = streetscape(drive, new RoadIndex([]));
  assert.deepEqual(props.map(({ x, y }) => [x, y]), drive.trees);
  assert.ok(props.every(({ model }) => model === "street-tree"));
});
