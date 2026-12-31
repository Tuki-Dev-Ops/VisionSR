/**
 * Hands the sculpted models to Blender.
 *
 *     node lib/driving/models/export.mjs out.json
 *
 * `scripts/build_models.py` reads the result, bevels and shades it, and writes the file the
 * app loads. The app itself never runs the sculpting code.
 */
import { readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildModel } from "./kit.ts";

const here = dirname(fileURLToPath(import.meta.url));
const models = [];

for (const folder of ["vehicles", "props"]) {
  for (const file of readdirSync(join(here, folder)).sort()) {
    const loaded = await import(join(here, folder, file));
    for (const model of Object.values(loaded)) {
      const { paint, detail } = buildModel(model);
      const { id, size, brand, name, kind, paints } = model;
      const list = (geometry, attribute) =>
        geometry
          ? Array.from(geometry.getAttribute(attribute).array, (v) => Number(v.toFixed(4)))
          : [];
      models.push({
        meta: { id, folder, size, brand, name, kind, paints },
        paint: list(paint, "position"),
        detail: list(detail, "position"),
        color: list(detail, "color"),
      });
    }
  }
}

writeFileSync(process.argv[2], JSON.stringify(models));
console.log(`${models.length} models`);
