// Solid buildings: what stops a rider, and which roof they stand on. Positions are metres from the town's origin. No drawing here.
import { S, hgt } from './tile-mesh.ts';
import { inside } from './buildings/footprint.ts';
import { row } from './buildings/townhouse.ts';
import type { Point, Solid, Tile, Wall } from './types.ts';
const CELL = 16,
  ROW = 2,
  PLACE = 4,
  OPEN = new Set(['canopy', 'roof']); // a roof on posts: people ride under it
export const WIDE = 0.7,
  HEAD = 2.5, // metres: what begins higher is passed below
  STEP = 1.2; // how close to a wall the middle of a rider gets, and how high a step they simply take
// The buildings of a square in a grid, made when someone first comes near: {P, top, box}. top is metres above the sea.
export function solids(t: Tile) {
  const { outlines, H } = t;
  if (t.solids || !outlines || !t.entries || !H) return t.solids;
  const grid = (t.solids = new Map<string, Wall[]>()),
    land = { H },
    X = t.i * S,
    Y = t.j * S;
  const put = (b: Wall) => {
    const { box } = b;
    for (let i = Math.floor((box[0] - 1) / CELL); i <= Math.floor((box[2] + 1) / CELL); i++)
      for (let j = Math.floor((box[1] - 1) / CELL); j <= Math.floor((box[3] + 1) / CELL); j++) {
        const k = `${i}_${j}`,
          l = grid.get(k);
        if (l) l.push(b);
        else grid.set(k, [b]);
      }
  };
  t.parts?.alone.forEach(put);
  t.entries.forEach((e, n) => {
    const parts = t.parts?.of.get(n);
    if (parts) parts.walls.forEach(put);
    if (parts || t.parts?.also.has(n)) return;
    if (e[1] === PLACE && OPEN.has(e[4])) return;
    let P = outlines[n];
    if (e[1] === ROW) {
      const r = row(e[3]),
        L = r.L / 2;
      P = [r.world(-L, -r.F), r.world(L, -r.F), r.world(L, r.F), r.world(-L, r.F)];
    }
    if (!P) return;
    let lo = 1e9,
      hi = -1e9;
    const box: Wall['box'] = [1e9, 1e9, -1e9, -1e9],
      W = P.map(([x, y]): Point => {
        const h = hgt(land, x, y),
          u = x + X,
          v = y + Y;
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
        box[0] = Math.min(box[0], u);
        box[1] = Math.min(box[1], v);
        box[2] = Math.max(box[2], u);
        box[3] = Math.max(box[3], v);
        return [u, v];
      });
    put({ P: W, top: (lo + hi) / 2 + e[0] / 10, box });
  });
  return grid;
}
function collect(grid: Map<string, Wall[]>, i0: number, i1: number, j0: number, j1: number, out: Set<Wall>) {
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const q of grid.get(`${i}_${j}`) || []) out.add(q);
}
// Every building that a move from one spot to another could touch. One that stands over the edge of its square is found too.
export function around(tiles: Map<string, Tile>, x: number, y: number, nx: number, ny: number) {
  const out = new Set<Wall>(),
    i0 = Math.floor((Math.min(x, nx) - WIDE) / CELL),
    i1 = Math.floor((Math.max(x, nx) + WIDE) / CELL),
    j0 = Math.floor((Math.min(y, ny) - WIDE) / CELL),
    j1 = Math.floor((Math.max(y, ny) + WIDE) / CELL),
    a = Math.floor(x / S),
    b = Math.floor(y / S);
  for (let u = a - 1; u <= a + 1; u++)
    for (let v = b - 1; v <= b + 1; v++) {
      const t = tiles.get(`${u}_${v}`),
        g = t && solids(t);
      if (g) collect(g, i0, i1, j0, j1, out);
    }
  return [...out];
}
// Where a move ends when walls are in the way: up to the first wall, then along it. feet is the rider's height above the sea. Someone who
// is inside a building already, because they landed or switched gravity on there, can walk out.
export function slide(from: Point, to: Point, list: Solid[], feet: number): Point {
  let [x, y] = from,
    [nx, ny] = to;
  const walls = list.filter(
    (b) => b.top > feet + STEP && !(b.low && b.low > feet + HEAD) && !inside(b.P, from[0], from[1]),
  );
  for (let n = 0; n < 4; n++) {
    let first: { k: number; vx: number; vy: number; e: number } | null = null;
    const mx = nx - x,
      my = ny - y;
    if (!mx && !my) break;
    for (const { P } of walls)
      for (let i = 0; i < P.length; i++) {
        const [ax, ay] = P[i],
          [bx, by] = P[(i + 1) % P.length],
          l = Math.hypot(bx - ax, by - ay);
        if (l < 0.01) continue;
        const ux = (bx - ax) / l,
          uy = (by - ay) / l;
        let vx = -uy,
          vy = ux,
          d = (x - ax) * vx + (y - ay) * vy;
        if (d < 0) {
          vx = -vx;
          vy = -vy;
          d = -d;
        }
        const e = (nx - ax) * vx + (ny - ay) * vy;
        if (e >= WIDE || e >= d - 1e-9) continue;
        const k = Math.max(0, (d - WIDE) / (d - e)),
          s = (x + mx * k - ax) * ux + (y + my * k - ay) * uy;
        if (s < -WIDE || s > l + WIDE) continue;
        if (!first || k < first.k) first = { k, vx, vy, e };
      }
    if (!first) return [nx, ny];
    x += mx * first.k;
    y += my * first.k;
    const push = (nx - x) * first.vx + (ny - y) * first.vy;
    nx -= first.vx * push;
    ny -= first.vy * push;
  }
  return [x, y];
}
// The top of the highest building under this spot that is not above the rider, or null.
export function roofUnder(x: number, y: number, list: Solid[], feet: number) {
  let top: number | null = null;
  for (const b of list) if (b.top <= feet + STEP && (top === null || b.top > top) && inside(b.P, x, y)) top = b.top;
  return top;
}
