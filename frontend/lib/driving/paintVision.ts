type Point = [number, number];
export type Mark = {
  kind: "lane" | "stop" | "crosswalk" | "symbol";
  yellow: boolean;
  points: Point[];
};

// Reuse the working set across synchronous calls. Returned polygons own their points.
function workspace(size: number) {
  return {
    chroma: new Float64Array(size),
    sum: new Float64Array(size),
    count: new Uint32Array(size),
    mask: new Uint8Array(size),
    queue: new Int32Array(size),
  };
}
let scratch = workspace(0);

// Walk exposed pixel edges clockwise, keeping the component on the right.
// The one-cell border permits unchecked neighbor reads even at the image edge.
function outline(
  start: number,
  stride: number,
  area: number,
  tolerance: number,
) {
  const { mask } = scratch;
  const step = [1, stride, -1, -stride];
  const right = [0, -1, -stride - 1, -stride];
  const path: Point[] = [];
  let p = start,
    dir = 0,
    far = 0,
    longest = 0;
  const x0 = p % stride,
    y0 = Math.floor(p / stride);
  for (let i = 0; i <= area * 4; i++) {
    const x = p % stride,
      y = Math.floor(p / stride);
    const distance = (x - x0) ** 2 + (y - y0) ** 2;
    if (distance > longest) {
      longest = distance;
      far = path.length;
    }
    path.push([x - 1, y - 1]);
    p += step[dir];
    if (p === start) break;
    const left = (dir + 3) & 3;
    if (mask[p + right[left]] === 3) dir = left;
    else if (mask[p + right[dir]] !== 3) dir = (dir + 1) & 3;
  }

  // Simplify the two arcs independently to preserve concave glyphs.
  path.push(path[0]);
  const result: Point[] = [];
  function arc(a: number, b: number) {
    const [x, y] = path[a];
    const dx = path[b][0] - x,
      dy = path[b][1] - y;
    let best = tolerance * Math.sqrt(dx * dx + dy * dy),
      split = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dx * (path[i][1] - y) - dy * (path[i][0] - x));
      if (d > best) {
        best = d;
        split = i;
      }
    }
    if (split < 0) result.push(path[a]);
    else {
      arc(a, split);
      arc(split, b);
    }
  }
  arc(0, far);
  arc(far, path.length - 1);
  return result;
}

/** Canvas RGBA, with transparent or black cutouts for masked objects. */
export function detectPaint(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  horizon: number,
): Mark[] {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 3 ||
    height < 3 ||
    data.length < width * height * 4 ||
    !Number.isFinite(horizon)
  )
    return [];
  const top = Math.max(0, Math.ceil(height * horizon));
  if (top >= height) return [];
  const stride = width + 2,
    size = stride * (height + 2);
  if (scratch.mask.length < size) scratch = workspace(size);
  const { chroma, sum, count, mask, queue } = scratch;
  mask.fill(0, 0, size);
  chroma.fill(0, top * stride, (top + 1) * stride);
  sum.fill(0, top * stride, (top + 1) * stride);
  count.fill(0, top * stride, (top + 1) * stride);
  const scale = width / 512;
  // Integral images exclude masked pixels so cutouts don't brighten their rims.
  for (let y = top; y < height; y++) {
    let tint = 0,
      s = 0,
      n = 0,
      p = (y + 1) * stride,
      k = y * width * 4;
    chroma[p] = sum[p] = count[p] = 0;
    for (let x = 0; x < width; x++, k += 4) {
      p++;
      const r = data[k],
        g = data[k + 1],
        b = data[k + 2];
      const l = (r + 2 * g + b) >> 2;
      if (data[k + 3] >= 128 && l > 10) {
        tint += g - b;
        s += l;
        n++;
      }
      chroma[p] = chroma[p - stride] + tint;
      sum[p] = sum[p - stride] + s;
      count[p] = count[p - stride] + n;
    }
  }
  for (let y = top; y < height; y++) {
    const radius = Math.max(5, Math.round(9 * scale + (y - top) * 0.14));
    const above = Math.max(top, y - radius) * stride;
    const below = Math.min(height, y + radius + 1) * stride;
    for (let x = 0, k = y * width * 4; x < width; x++, k += 4) {
      const r = data[k],
        g = data[k + 1],
        b = data[k + 2];
      const l = (r + 2 * g + b) >> 2;
      if (l < 68 || data[k + 3] < 128) continue;
      const yellow = r >= g - 6 && g - b > 28 && r - b > 44 && g > r * 0.56;
      if (!yellow && (l < 92 || Math.max(r, g, b) - Math.min(r, g, b) > 42))
        continue;
      const a = Math.max(0, x - radius),
        z = Math.min(width, x + radius + 1);
      const n =
        count[below + z] -
        count[above + z] -
        count[below + a] +
        count[above + a];
      const mean =
        (sum[below + z] - sum[above + z] - sum[below + a] + sum[above + a]) / n;
      if (
        yellow
          ? l >= mean - 9 &&
            g - b >
              16 +
                (chroma[below + z] -
                  chroma[above + z] -
                  chroma[below + a] +
                  chroma[above + a]) /
                  n
          : l >= mean + Math.max(19, mean * 0.16)
      )
        mask[(y + 1) * stride + x + 1] = yellow ? 2 : 1;
    }
  }

  const marks: Mark[] = [];
  const bars: { mark: Mark; x: number; y: number; w: number; h: number }[] = [];
  const neighbors = [-stride, -1, 1, stride];
  for (let start = (top + 1) * stride; start < (height + 1) * stride; start++) {
    const color = mask[start];
    if (!color) continue;
    mask[start] = 3;
    queue[0] = start;
    let area = 1,
      min = width,
      max = 0,
      bottom = 0;
    let sx = 0,
      sy = 0,
      xx = 0,
      yy = 0,
      xy = 0;
    const y0 = Math.floor(start / stride);
    for (let i = 0; i < area; i++) {
      const p = queue[i],
        x = p % stride,
        y = Math.floor(p / stride);
      min = Math.min(min, x);
      max = Math.max(max, x);
      bottom = Math.max(bottom, y);
      sx += x;
      sy += y;
      xx += x * x;
      yy += y * y;
      xy += x * y;
      for (const offset of neighbors) {
        const q = p + offset;
        if (mask[q] === color) {
          mask[q] = 3;
          queue[area++] = q;
        }
      }
    }
    const w = max - min + 1,
      h = bottom - y0 + 1;
    const span = Math.max(w, h);
    // Reject distant roadside clutter and reflections in the lower corners.
    const lateral = Math.abs((min + max) / 2 - width / 2);
    const inRoad =
      lateral <= width * 0.15 + 4 * (bottom - top) &&
      !(
        bottom > height * 0.86 &&
        lateral > width * 0.37 &&
        w < width * 0.14 &&
        h < height * 0.12
      );
    if (
      inRoad &&
      area >= Math.max(8, 16 * scale ** 2) &&
      span >= 9 * scale &&
      area < width * height * 0.09 &&
      area >= span * 1.15
    ) {
      const x = sx / area,
        y = sy / area;
      const vx = xx / area - x * x,
        vy = yy / area - y * y,
        cov = xy / area - x * y;
      const diff = Math.hypot(vx - vy, 2 * cov);
      const thin = vx + vy + diff > 10 * (vx + vy - diff);
      const yellow = color === 2;
      const horizontal = w >= 4 * h && Math.abs(cov) < vx * 0.12;
      const kind =
        horizontal && !yellow && w >= 38 * scale
          ? "stop"
          : thin
            ? "lane"
            : "symbol";
      const points = outline(
        start,
        stride,
        area,
        Math.min(1.5 * scale, (area / span) * 0.45),
      );
      if (points.length >= 3 && points.length <= 96) {
        for (const point of points) {
          point[0] /= width;
          point[1] /= height;
        }
        const mark: Mark = { kind, yellow, points };
        marks.push(mark);
        if (!yellow && (h >= w * 0.85 || horizontal) && area > w * h * 0.42)
          bars.push({ mark, x, y, w, h });
      }
    }
    for (let i = 0; i < area; i++) mask[queue[i]] = 0;
  }
  for (const a of bars) {
    let peers = 0;
    for (const b of bars) {
      const aligned =
        a.w >= 4 * a.h
          ? Math.abs(a.x - b.x) < a.w * 0.3 && Math.abs(a.y - b.y) < a.h * 8
          : Math.abs(a.y - b.y) < a.h * 0.4 && Math.abs(a.x - b.x) < a.w * 8;
      if (
        a !== b &&
        aligned &&
        b.h > a.h * 0.6 &&
        b.h < a.h * 1.65 &&
        b.w > a.w * 0.5 &&
        b.w < a.w * 2
      )
        peers++;
    }
    if (peers >= 2) a.mark.kind = "crosswalk";
  }
  return marks;
}
