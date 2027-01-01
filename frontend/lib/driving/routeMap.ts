import { Track, type Drive, type Point } from "./world.ts";

/** Metres in a degree at this latitude; the same ellipsoid as the server's LocalFrame. */
export function degrees([lon, lat]: Point) {
  const e2 = 0.00669438002;
  const phi = (lat * Math.PI) / 180;
  const w = Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const unit = (Math.PI / 180) * 6378137;
  const east = (unit * Math.cos(phi)) / w;
  const north = (unit * (1 - e2)) / w ** 3;
  return (x: number, y: number): [number, number] => [lon + x / east, lat + y / north];
}

/** Use the replay's interpolation at both cuts and keep all bends between them. */
export function drivenPath({ path, progress }: Pick<Drive, "path" | "progress">): Point[] {
  const track = new Track(path);
  const from = progress[0];
  const to = progress[progress.length - 1];
  const start = track.at(from);
  const end = track.at(to);
  const bends: Point[] = [];
  let along = 0;
  for (let i = 1; i < path.length; i++) {
    const [x, y] = path[i];
    along += Math.hypot(x - path[i - 1][0], y - path[i - 1][1]);
    if (along >= Math.max(from, to)) break;
    if (along > Math.min(from, to)) bends.push(path[i]);
  }
  if (from > to) bends.reverse();
  return [[start.x, start.y], ...bends, [end.x, end.y]];
}
