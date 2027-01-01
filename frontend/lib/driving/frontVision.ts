import * as THREE from "three";
import { detectPaint, type Mark } from "./paintVision.ts";
import type { Box, Point, Pose } from "./world.ts";

// Original dashcam calibration in scripts/build_footage.py, before resizing to WebM.
export const DASH = { cx: 966 / 1920, cy: 642 / 1080, fx: 690 / 1920, fy: 690 / 1080,
  pitch: 0, height: 700 / 690, offset: 0.6 };
type Lens = typeof DASH;

export function mountedLens(fov: number, aspect: number, pitch: number, height: number, offset: number): Lens {
  const fy = 0.5 / Math.tan(fov * Math.PI / 360);
  return { cx: 0.5, cy: 0.5, fx: fy / aspect, fy, pitch, height, offset };
}

/** Inverse perspective mapping onto the local road plane, metres ahead and right. */
export function roadPoint(lens: Lens, u: number, v: number): Point | null {
  const c = Math.cos(lens.pitch), s = Math.sin(lens.pitch);
  const down = (v - lens.cy) / lens.fy;
  const depth = lens.height / (down * c - s);
  if (!(depth > 0 && depth < 55)) return null;
  const right = depth * (u - lens.cx) / lens.fx;
  if (Math.abs(right) > 14) return null;
  return [lens.offset + depth * (c + down * s), right];
}

export function project(lens: Lens, ahead: number, right: number, z: number): Point | null {
  const c = Math.cos(lens.pitch), s = Math.sin(lens.pitch);
  const x = ahead - lens.offset, h = z - lens.height;
  const depth = x * c + h * s;
  if (depth <= 0.15) return null;
  return [lens.cx + lens.fx * right / depth, lens.cy + lens.fy * (x * s - h * c) / depth];
}

const colors = { lane: "#37e8ff", stop: "#ff9b47", crosswalk: "#84f7bb", symbol: "#d9a0ff" };
const W = 512, H = 288;

/** Pixel input never includes our own annotations. Output stays in world space between scans. */
export class FrontVision {
  readonly lines = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }));
  private readonly pixels = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D;
  private readonly positions = new THREE.BufferAttribute(new Float32Array(65536 * 3), 3);
  private readonly tints = new THREE.BufferAttribute(new Float32Array(65536 * 3), 3);
  private count = 0;

  constructor() {
    this.pixels.width = W;
    this.pixels.height = H;
    this.ctx = this.pixels.getContext("2d", { willReadFrequently: true })!;
    this.lines.geometry.setAttribute("position", this.positions.setUsage(THREE.DynamicDrawUsage));
    this.lines.geometry.setAttribute("color", this.tints.setUsage(THREE.DynamicDrawUsage));
    this.lines.frustumCulled = false;
    this.clear();
  }

  clear() {
    this.count = 0;
    this.lines.geometry.setDrawRange(0, 0);
  }

  private edge(a: Point, b: Point, z1: number, z2: number, color: THREE.Color) {
    if (this.count + 2 > this.positions.count) return;
    this.positions.setXYZ(this.count, ...a, z1);
    this.positions.setXYZ(this.count + 1, ...b, z2);
    this.tints.setXYZ(this.count++, color.r, color.g, color.b);
    this.tints.setXYZ(this.count++, color.r, color.g, color.b);
  }

  scan(source: HTMLVideoElement | HTMLCanvasElement, output: HTMLCanvasElement,
    lens: Lens, ego: Pose, objects: readonly Box[], lanes: boolean) {
    const ctx = output.getContext("2d");
    if (!ctx || !output.width || !output.height) return;
    this.clear();
    if (source !== output) ctx.clearRect(0, 0, output.width, output.height);
    const mask = this.ctx;
    if (lanes) {
      mask.drawImage(source, 0, 0, W, H);
      // The dashcam's bottom strip contains the bonnet, wipers and privacy mask.
      if (lens === DASH) mask.clearRect(0, 0.84 * H, W, 0.16 * H);
    }
    const c = Math.cos(ego.heading), s = Math.sin(ego.heading);
    const world = ([a, r]: Point): Point => [ego.x + c * a + s * r, ego.y + s * a - c * r];
    ctx.save();
    ctx.scale(output.width, output.height);
    ctx.lineWidth = 1.8 / output.height;
    ctx.lineJoin = "round";
    const tint = new THREE.Color();
    const labels: { x: number; y: number; width: number }[] = [];
    for (const { pose, length, width, height, kind } of objects) {
      const dx = pose.x - ego.x, dy = pose.y - ego.y;
      const a = c * dx + s * dy, r = s * dx - c * dy;
      if (a <= 0 || a > 75 || Math.abs(r) > 20) continue;
      const yaw = pose.heading - ego.heading;
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      const base: Point[] = [[-1,-1], [1,-1], [1,1], [-1,1]].map(([i,j]) =>
        [a + (i * length * cos + j * width * sin) / 2, r + (j * width * cos - i * length * sin) / 2]);
      const screen = [0, height].flatMap(z => base.map(([x,y]) => project(lens,x,y,z)));
      if (!screen.every((p): p is Point => p !== null)) continue;
      const xs = screen.map(p => p[0]), ys = screen.map(p => p[1]);
      const left = Math.min(...xs), top = Math.min(...ys), right = Math.max(...xs), bottom = Math.max(...ys);
      if (left > 1 || top > 1 || right < 0 || bottom < 0) continue;
      if (lanes) mask.fillRect(left * W, top * H, (right-left)*W, (bottom-top)*H);
      ctx.strokeStyle = kind === "person" ? "#ffbb64" : "#40f7ae";
      tint.set(ctx.strokeStyle);
      const corners = base.map(world);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        for (const k of [0, 4]) {
          ctx.moveTo(...screen[i+k]);
          ctx.lineTo(...screen[j+k]);
          this.edge(corners[i], corners[j], k ? height : 0.05, k ? height : 0.05, tint);
        }
        ctx.moveTo(...screen[i]);
        ctx.lineTo(...screen[i+4]);
        this.edge(corners[i], corners[i], 0.05, height, tint);
      }
      ctx.stroke();
      if (right - left > 0.11 && top > 0.1 && left >= 0) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const label = `${Math.round(a)} m`;
        const size = Math.max(11, Math.round(output.height * 0.044));
        ctx.font = `600 ${size}px system-ui`;
        const x = left * output.width, y = top * output.height;
        const span = ctx.measureText(label).width + 8;
        if (x + span > output.width || labels.some(b =>
          Math.abs(y - b.y) < size + 9 && x < b.x + b.width && x + span > b.x)) {
          ctx.restore();
          continue;
        }
        labels.push({ x, y, width: span });
        ctx.fillStyle = "rgba(4,18,25,0.85)";
        ctx.fillRect(x, y - size - 6, span, size + 6);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fillText(label, x + 4, y - 4);
        ctx.restore();
      }
    }
    const marks: Mark[] = lanes ? detectPaint(mask.getImageData(0,0,W,H).data, W,H,
      lens.cy + lens.fy * Math.tan(lens.pitch)) : [];
    for (const mark of marks) {
      if (mark.points.length < 3) continue;
      ctx.strokeStyle = mark.yellow ? "#ffda42" : colors[mark.kind];
      tint.set(ctx.strokeStyle);
      ctx.beginPath();
      ctx.moveTo(...mark.points[0]);
      let prev = roadPoint(lens, ...mark.points.at(-1)!);
      for (const point of mark.points) {
        ctx.lineTo(...point);
        const next = roadPoint(lens, ...point);
        if (prev && next) this.edge(world(prev), world(next), 0.055, 0.055, tint);
        prev = next;
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
    for (const attr of [this.positions, this.tints]) {
      attr.clearUpdateRanges();
      if (this.count) attr.addUpdateRange(0, this.count * 3);
      attr.needsUpdate = true;
    }
    this.lines.geometry.setDrawRange(0, this.count);
  }

  dispose() {
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }
}
