/**
 * Check a model and render it to a PNG, without a browser or a GPU.
 *
 *   node lib/driving/models/check.mjs vehicles/hyundai-sonata [out.png]
 *
 * Views: three-quarter front, three-quarter rear, side, front.
 */
import fs from "node:fs";
import zlib from "node:zlib";
import { buildModel } from "./kit.ts";

const MAX_TRIANGLES = 2500;
const [name, out] = process.argv.slice(2);
const model = Object.values(await import(`./${name}.ts`)).find((value) => value?.build);
const built = buildModel(model);
const triangles = [];
const low = [Infinity, Infinity, Infinity];
const high = [-Infinity, -Infinity, -Infinity];
const paint = model.paints?.[0] ?? 0xc8ccd2;
const channels = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => (v / 255) ** 2.2);

for (const [geometry, fixed] of [[built.paint, channels(paint)], [built.detail, null]]) {
  if (!geometry) continue;
  const p = geometry.getAttribute("position").array;
  const c = geometry.getAttribute("color")?.array;
  for (let i = 0; i < p.length; i += 9) {
    triangles.push({
      v: [0, 3, 6].map((k) => [p[i + k], p[i + k + 1], p[i + k + 2]]),
      color: fixed ?? [c[i], c[i + 1], c[i + 2]],
    });
  }
  for (let i = 0; i < p.length; i++) {
    if (!Number.isFinite(p[i])) throw new Error("NaN in the geometry");
    low[i % 3] = Math.min(low[i % 3], p[i]);
    high[i % 3] = Math.max(high[i % 3], p[i]);
  }
}
const actual = low.map((v, k) => high[k] - v);
const problems = [];
if (built.triangles > MAX_TRIANGLES) problems.push(`${built.triangles} triangles, limit ${MAX_TRIANGLES}`);
if (Math.abs(low[2]) > 0.05) problems.push(`lowest point is at z=${low[2].toFixed(2)}, not on the ground`);
["length", "width", "height"].forEach((label, k) => {
  // Mirrors stick out sideways, so width gets more room.
  const slack = k === 1 ? 0.45 : 0.15;
  if (Math.abs(actual[k] - model.size[k]) > Math.max(slack, model.size[k] * 0.04)) {
    problems.push(`${label} is ${actual[k].toFixed(2)} m, size says ${model.size[k]}`);
  }
});
console.log(`${model.id}: ${built.triangles} triangles, ${actual.map((v) => v.toFixed(2)).join(" x ")} m`);

if (out) {
  const [W, H] = [1200, 800];
  const pixels = new Float32Array(W * H * 3).fill(0.32);
  const depth = new Float32Array(W * H).fill(-Infinity);
  const normal = ([a, b, c]) => {
    const u = b.map((v, k) => v - a[k]);
    const w = c.map((v, k) => v - a[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n) || 1;
    return n.map((v) => v / l);
  };
  const scale = Math.min(560 / Math.hypot(actual[0], actual[1]), 330 / Math.max(actual[2], actual[1]));
  [[-0.65, 0.35], [2.5, 0.35], [-Math.PI / 2, 0], [0, 0]].forEach(([yaw, pitch], view) => {
    const forward = [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)];
    const right = [-Math.sin(yaw), Math.cos(yaw), 0];
    const up = [-Math.cos(yaw) * Math.sin(pitch), -Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch)];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const [x0, y0] = [(view % 2) * 600, Math.floor(view / 2) * 400];
    const mid = low.map((v, k) => (v + high[k]) / 2);
    for (const { v, color } of triangles) {
      const n = normal(v);
      const facing = dot(n, forward) < 0 ? -1 : 1;
      const light = 0.45 + 0.6 * Math.max(0, facing * dot(n, [0.35, -0.45, 0.82]));
      const [a, b, c] = v.map((q) => {
        const r = q.map((value, k) => value - mid[k]);
        return [x0 + 300 + dot(r, right) * scale, y0 + 200 - dot(r, up) * scale, dot(r, forward)];
      });
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(area) < 1e-6) continue;
      for (let y = Math.max(y0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(y0 + 399, Math.max(a[1], b[1], c[1])); y++) {
        for (let x = Math.max(x0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(x0 + 599, Math.max(a[0], b[0], c[0])); x++) {
          const s = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area;
          const t = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area;
          if (s < 0 || t < 0 || s + t > 1) continue;
          const z = s * a[2] + t * b[2] + (1 - s - t) * c[2];
          const at = y * W + x;
          if (z <= depth[at]) continue;
          depth[at] = z;
          for (let k = 0; k < 3; k++) pixels[at * 3 + k] = color[k] * light;
        }
      }
    }
  });
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W * 3; x++) {
      raw[y * (W * 3 + 1) + 1 + x] = 255 * Math.min(pixels[y * W * 3 + x], 1) ** (1 / 2.2);
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([size, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(W, 0);
  header.writeUInt32BE(H, 4);
  header.set([8, 2, 0, 0, 0], 8);
  fs.writeFileSync(out, Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]));
}
if (problems.length > 0) {
  console.error(problems.map((p) => `FAIL ${p}`).join("\n"));
  process.exit(1);
}
