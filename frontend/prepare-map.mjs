import { copyFile } from "node:fs/promises";

// Keep the worker outside Turbopack's module transformation in dev and static exports.
for (const name of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]) {
  await copyFile(new URL("./node_modules/maplibre-gl/dist/" + name, import.meta.url),
    new URL("./public/" + name, import.meta.url));
}
