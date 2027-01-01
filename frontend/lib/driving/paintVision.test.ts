import assert from "node:assert/strict";
import { test } from "node:test";
import { detectPaint } from "./paintVision.ts";

const width = 512,
  height = 288;
function scene() {
  const data = new Uint8ClampedArray(width * height * 4);
  function rect(
    x: number,
    y: number,
    w: number,
    h: number,
    color = [240, 240, 240, 255],
  ) {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) data.set(color, 4 * (j * width + i));
  }
  rect(0, 0, width, height, [75, 75, 75, 255]);
  return { data, rect, read: () => detectPaint(data, width, height, 0.5) };
}

test("slanted white and yellow lanes retain normalized open vertex lists", () => {
  const { rect, read } = scene();
  for (let i = 0; i < 80; i++) {
    rect(220 - i, 170 + i, 6, 1, [116, 116, 116, 255]);
    rect(300 + i, 170 + i, 6, 1, [155, 124, 30, 255]);
  }
  const marks = read();
  assert.deepEqual(
    marks.map((m) => [m.kind, m.yellow]),
    [
      ["lane", false],
      ["lane", true],
    ],
  );
  for (const { points } of marks) {
    assert.ok(points.length >= 3);
    assert.notDeepEqual(points[0], points.at(-1));
    for (const [x, y] of points)
      assert.ok(x >= 0 && x <= 1 && y >= 0.5 && y <= 1);
  }
});

test("groups parallel bars separately from a stop line", () => {
  const { rect, read } = scene();
  for (let i = 0; i < 5; i++) rect(175 + 35 * i, 180, 14, 32);
  rect(110, 235, 280, 7);
  assert.deepEqual(
    read().map((m) => m.kind),
    [...Array(5).fill("crosswalk"), "stop"],
  );
});

test("a T glyph retains its concave outline at the frame boundary", () => {
  const { rect, read } = scene();
  rect(230, 230, 52, 10);
  rect(250, 240, 12, 48);
  const marks = read();
  assert.equal(marks.length, 1);
  assert.equal(marks[0].kind, "symbol");
  assert.equal(marks[0].points.length, 8);
  assert.ok(marks[0].points.some((p) => p[1] === 1));
});

test("ignores noise, masked areas, flat bright pavement and sky", () => {
  const { rect, read, data } = scene();
  rect(0, 144, width, 144, [160, 160, 160, 255]);
  rect(200, 90, 100, 35);
  rect(230, 170, 35, 75, [255, 255, 255, 0]);
  rect(100, 190, 60, 50, [0, 0, 0, 255]);
  for (let i = 0; i < 100; i++) rect(i * 5, 200 + (i % 35), 2, 2);
  assert.deepEqual(read(), []);
  assert.deepEqual(detectPaint(data, width, height, 1), []);
});

test("handles changing frame sizes and horizon between calls", () => {
  const { rect, read, data } = scene();
  rect(200, 165, 110, 6);
  const saved = read();
  assert.equal(saved.length, 1);
  assert.deepEqual(
    detectPaint(new Uint8ClampedArray(128 * 72 * 4), 128, 72, 0),
    [],
  );
  assert.deepEqual(detectPaint(data, width, height, 0.7), []);
  assert.deepEqual(read(), saved);
});
