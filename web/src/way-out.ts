// Solid walls and someone inside them: they switched walls on in there, or came down into a building. They go to the street beside it. Fetched
// when that first happens.
import type { Point, Solid, Spot, Tile } from './types.ts';
import { inside } from './buildings/footprint.ts';
import { onStreet } from './nearby.ts';
import { around, STEP, WIDE } from './walls.ts';
import { at, tiles } from './world.ts';
// How far a spot is from a line between two corners.
function off([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) {
  const dx = bx - ax,
    dy = by - ay,
    u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + dx * u - x, ay + dy * u - y);
}
// Whether someone can stand there without being in a building, or so close to one that they could not move.
export const free = (p: Point, list: Solid[], ground: number) =>
  list.every(
    ({ P, top }) =>
      top <= ground + STEP || (!inside(P, ...p) && P.every((a, i) => off(p, a, P[(i + 1) % P.length]) >= WIDE)),
  );
const RING = 2,
  FAR = 250,
  WAYS = 24;
// The closest spot outside, in rings, for where no street is close by. It looks back at the building.
export function outside(x: number, y: number, open: (p: Point) => boolean): Spot | null {
  for (let r = RING; r <= FAR; r += RING)
    for (let i = 0; i < WAYS; i++) {
      const a = (i / WAYS) * 2 * Math.PI,
        p: Point = [x + Math.sin(a) * r, y + Math.cos(a) * r];
      if (open(p)) return [...p, a + Math.PI];
    }
  return null;
}
export function wayOut(x: number, y: number, squares: Map<string, Tile> = tiles): Spot | null {
  const open = (p: Point) => {
      const h = at(...p);
      return h !== null && free(p, around(squares, ...p, ...p), h);
    },
    street = onStreet(x, y, FAR);
  if (!street) return outside(x, y, open);
  // A building can stand over its street. Then it is the closest free spot from there.
  return open([street[0], street[1]]) ? street : outside(street[0], street[1], open);
}
