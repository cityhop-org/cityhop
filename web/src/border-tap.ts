// Whether a click is on a line. It is thin, so a few pixels beside it count too, more for a finger. What stands in front of the line wins.
import type { Met } from './border-signs.ts';
import type { Run } from './areas.ts';
import type { Tile, Vec3 } from './types.ts';
import { at } from './world.ts';
import { around } from './walls.ts';
import { inside } from './buildings/footprint.ts';
const STEP = 2, // metres between two spots of a line that are tried
  FAR = 1500,
  MOUSE = 9, // pixels
  FINGER = 18;
// Whether a building stands between the eye and a spot.
function hidden(tiles: Map<string, Tile>, from: Vec3, to: Vec3) {
  const l = Math.hypot(to[0] - from[0], to[1] - from[1]),
    n = Math.ceil(l / STEP);
  for (let i = 1; i < n; i++) {
    const t = i / n,
      x = from[0] + (to[0] - from[0]) * t,
      y = from[1] + (to[1] - from[1]) * t,
      z = from[2] + (to[2] - from[2]) * t;
    if (around(tiles, x, y, x, y).some((b) => b.top > z && inside(b.P, x, y))) return true;
  }
  return false;
}
type Spot = Omit<Met, 'cost'>;
// from, way: the line of sight, with the height last. off: how far beside it still counts, in metres a metre away.
export function struck(
  runs: Run[],
  { from, way }: { from: Vec3; way: Vec3 },
  off: number,
  tiles: Map<string, Tile>,
): Spot | null {
  const found: { m: Spot; spot: Vec3 }[] = []; // the last one is the closest to the click
  let least = off;
  const look = ({ kind }: Run, [ax, ay]: number[], [bx, by]: number[]) => {
    const l = Math.hypot(bx - ax, by - ay),
      n = Math.ceil(l / STEP);
    if (Math.hypot(ax - from[0], ay - from[1]) > FAR) return;
    for (let s = 0; s < n; s++) {
      const x = ax + ((bx - ax) * (s + 0.5)) / n,
        y = ay + ((by - ay) * (s + 0.5)) / n,
        z = (at(x, y) ?? 0) + 0.3,
        to = [x - from[0], y - from[1], z - from[2]],
        along = to[0] * way[0] + to[1] * way[1] + to[2] * way[2];
      if (along < 1) continue;
      const beside = Math.sqrt(Math.max(0, to[0] ** 2 + to[1] ** 2 + to[2] ** 2 - along ** 2)) / along;
      if (beside >= least) continue;
      least = beside;
      found.push({ m: { x, y, nx: (ay - by) / l, ny: (bx - ax) / l, kind }, spot: [x, y, z] });
    }
  };
  for (const r of runs) for (let i = 1; i < r.points.length; i++) look(r, r.points[i - 1], r.points[i]);
  const best = found.at(-1);
  return best && !hidden(tiles, from, best.spot) ? best.m : null;
}
// pixel: how large one is a metre away.
export const reach = (pixel: number) => pixel * (matchMedia('(pointer:coarse)').matches ? FINGER : MOUSE);
