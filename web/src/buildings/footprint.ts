// Reads a building outline: its rectangles, and which way it faces. No drawing here.
import type { Point, Rect, Segment } from '../types.ts';

// Smallest rectangle around a footprint. u is its x direction; x0..x1 and y0..y1 are measured along u and across it.
export interface Box extends Rect {
  A: number;
  u: Point;
}
export function box(P: Point[]): Box | undefined {
  let best: Box | undefined;
  for (let i = 0; i < P.length; i++) {
    const a = P[i],
      b = P[(i + 1) % P.length],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1) continue;
    const u: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    let x0 = 1e9,
      x1 = -1e9,
      y0 = 1e9,
      y1 = -1e9;
    for (const q of P) {
      const s = q[0] * u[0] + q[1] * u[1],
        t = -q[0] * u[1] + q[1] * u[0];
      x0 = Math.min(x0, s);
      x1 = Math.max(x1, s);
      y0 = Math.min(y0, t);
      y1 = Math.max(y1, t);
    }
    const A = (x1 - x0) * (y1 - y0);
    if (!best || A < best.A) best = { A, u, x0, x1, y0, y1 };
  }
  return best;
}

export const area = (P: Point[]) =>
  P.reduce((s, q, i) => {
    const r = P[(i + 1) % P.length];
    return s + (q[0] * r[1] - r[0] * q[1]) / 2;
  }, 0);

export function inside(P: Point[], x: number, y: number) {
  let yes = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [a, b] = P[i],
      [c, d] = P[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) yes = !yes;
  }
  return yes;
}

// Merge nearly equal coordinates, so a 20 cm jog in the outline does not become its own wall.
function lines(v: number[], tol = 0.8) {
  const s = [...v].sort((a, b) => a - b),
    out: number[] = [];
  for (let i = 0; i < s.length;) {
    let j = i,
      sum = 0;
    while (j < s.length && s[j] - s[i] < tol) sum += s[j++];
    out.push(sum / (j - i));
    i = j;
  }
  return out;
}

// Split a right-angled outline into rectangles, largest first. Returns null when the outline is not right-angled enough.
export function rects(P: Point[]): Rect[] | null {
  const X = lines(P.map((p) => p[0])),
    Y = lines(P.map((p) => p[1])),
    nx = X.length - 1,
    ny = Y.length - 1;
  if (nx < 1 || ny < 1 || nx * ny > 144) return null;
  const free: boolean[] = [];
  let sum = 0;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const yes = inside(P, (X[i] + X[i + 1]) / 2, (Y[j] + Y[j + 1]) / 2);
      free.push(yes);
      if (yes) sum += (X[i + 1] - X[i]) * (Y[j + 1] - Y[j]);
    }
  if (Math.abs(sum - Math.abs(area(P))) > 0.09 * sum) return null;
  const out: Rect[] = [];
  while (out.length < 12) {
    let best: { A: number; i: number; j: number; i2: number; j2: number } | null = null;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        if (!free[j * nx + i]) continue;
        let wide = nx;
        for (let j2 = j; j2 < ny; j2++) {
          let i2 = i;
          while (i2 < wide && free[j2 * nx + i2]) i2++;
          wide = i2;
          if (wide === i) break;
          const A = (X[wide] - X[i]) * (Y[j2 + 1] - Y[j]);
          if (!best || A > best.A) best = { A, i, j, i2: wide, j2: j2 + 1 };
        }
      }
    if (!best) break;
    for (let j = best.j; j < best.j2; j++) for (let i = best.i; i < best.i2; i++) free[j * nx + i] = false;
    out.push({ x0: X[best.i], x1: X[best.i2], y0: Y[best.j], y1: Y[best.j2] });
  }
  return out;
}

// Nearest point on any of these road pieces: {d, x, y, w} or null. Long lists get a grid of 64 m cells, made once, and are
// searched outwards from the spot, because this runs for every wall of every building.
const CELL = 64,
  grids = new WeakMap<Segment[], Grid>();
interface Grid extends Rect {
  n: number;
  cells: Map<number, number[]>;
}
function gridOf(segs: Segment[]): Grid {
  const old = grids.get(segs);
  if (old?.n === segs.length) return old;
  const g: Grid = { n: segs.length, cells: new Map(), x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
  segs.forEach((s, n) => {
    const a = Math.floor(Math.min(s.x, s.x + s.dx) / CELL),
      b = Math.floor(Math.max(s.x, s.x + s.dx) / CELL),
      c = Math.floor(Math.min(s.y, s.y + s.dy) / CELL),
      d = Math.floor(Math.max(s.y, s.y + s.dy) / CELL);
    g.x0 = Math.min(g.x0, a);
    g.x1 = Math.max(g.x1, b);
    g.y0 = Math.min(g.y0, c);
    g.y1 = Math.max(g.y1, d);
    for (let i = a; i <= b; i++)
      for (let j = c; j <= d; j++) {
        const k = i * 4096 + j,
          l = g.cells.get(k);
        if (l) l.push(n);
        else g.cells.set(k, [n]);
      }
  });
  grids.set(segs, g);
  return g;
}
export interface Nearest {
  d: number;
  x: number;
  y: number;
  w: number;
}
export function nearest(segs: Segment[], x: number, y: number, max: number): Nearest | null {
  let best: Nearest | null = null,
    bd = max,
    at = Infinity;
  const look = (n: number) => {
    const s = segs[n],
      u = Math.max(0, Math.min(1, ((x - s.x) * s.dx + (y - s.y) * s.dy) / s.l2)),
      px = s.x + s.dx * u,
      py = s.y + s.dy * u,
      d = Math.hypot(px - x, py - y);
    if (d < bd || (d === bd && best && n < at)) {
      bd = d;
      at = n;
      best = { d, x: px, y: py, w: s.w };
    }
  };
  if (segs.length < 24) {
    for (let n = 0; n < segs.length; n++) look(n);
    return best;
  }
  const g = gridOf(segs),
    ci = Math.floor(x / CELL),
    cj = Math.floor(y / CELL);
  for (let r = 0; (r - 1) * CELL < bd; r++) {
    // everything in ring r is at least (r - 1) cells away
    if (ci - r < g.x0 && ci + r > g.x1 && cj - r < g.y0 && cj + r > g.y1) break;
    for (let i = ci - r; i <= ci + r; i++)
      for (let j = cj - r; j <= cj + r; j += r && i > ci - r && i < ci + r ? 2 * r : 1) {
        const l = g.cells.get(i * 4096 + j);
        if (l) for (const n of l) look(n);
      }
  }
  return best;
}
