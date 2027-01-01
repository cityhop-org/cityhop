// What the place files share: outlines, which side faces the street, lettering, small parts.
import type { PlaceBuilding } from '../formats.ts';
import type { Point, Site, Vec3 } from '../types.ts';
import * as T from '../../vendor/three.module.min.js';
import { K } from '../materials.ts';
import { area, box, nearest, rects } from '../buildings/footprint.ts';
import { rgb, rng, plane, at, wall, wallQuad, board, opening } from '../buildings/kit.ts';
import type { Kit, Opening, Plane } from '../buildings/kit.ts';
import type { SignBoard } from '../buildings/signs.ts';

export const WHITE = rgb('#eceae3'),
  CONCRETE = rgb('#b5b0a5'),
  DARK = rgb('#17191b'),
  STEEL = rgb('#8d9296'),
  FRAME = rgb('#33383c'),
  BRICKS = ['#8f4f3c', '#9a5f49', '#a5735a', '#7f4a3a'].map(rgb),
  PALE = ['#d8cfbd', '#c9b99c', '#cfcac0', '#bdb6a8'].map(rgb);
// One muted colour per place, picked by its position. Deliberately none of the bright colours big chains use.
const ACCENTS = ['#2f6f73', '#5f5363', '#a8623a', '#44546a', '#66584c', '#7a4450'];
export const accent = (x: number, y: number) => ACCENTS[Math.abs(Math.round(x * 7 + y * 13)) % ACCENTS.length];

// The pump roof of a petrol station, for the store that belongs to it.
export interface Pumps {
  x: number;
  y: number;
  accent: string;
}
// What a place may ask about its square.
export interface PlaceSite extends Site {
  canopy: (P: Point[]) => Pumps | null;
}
// Where a rectangle lies: its middle in tile metres, and the way its x runs.
export interface Frame {
  cx: number;
  cy: number;
  ux: number;
  uy: number;
}
export interface MainRect extends Frame {
  L: number;
  D: number;
  fill: number;
  whole: number;
}
export interface Edge {
  W: Plane;
  l: number;
  ops: (Opening & { floor?: number })[];
  face: number;
}
interface RoadSign {
  w: number;
  bottom: number;
  top: number;
  color: string;
  rows?: string[];
  low?: boolean;
}
// A road sign that has its spot: see roadSign().
export interface PlacedSign extends RoadSign {
  x: number;
  y: number;
  z: number;
  bx: number;
  by: number;
}
// What every place knows about itself. Each file adds its own parts.
export interface Shell {
  P: Point[];
  cx: number;
  cy: number;
  z: number;
  hi: number;
  H: number;
  low: number;
  name: string;
  seed: number;
  reach: number;
  signs: SignBoard[];
  edges: Edge[];
  front: Edge;
  roofC: T.Color;
  accent: string;
}

// Ground, middle, size and edges of an outline. An edge's face is 1 when it looks straight at the street.
export function shell(
  P: Point[],
  e: PlaceBuilding,
  n: number,
  tile: Pick<Site, 'ground' | 'streets' | 'lanes'>,
  look?: { x: number; y: number } | false | null,
): Shell | null {
  if (P.length < 3) return null;
  if (area(P) < 0) P = [...P].reverse();
  let lo = 1e9,
    hi = -1e9,
    cx = 0,
    cy = 0;
  for (const q of P) {
    const h = tile.ground(...q);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
    cx += q[0] / P.length;
    cy += q[1] / P.length;
  }
  const z = (lo + hi) / 2,
    edges: Edge[] = [];
  P.forEach((q, i) => {
    const r = P[(i + 1) % P.length],
      l = Math.hypot(r[0] - q[0], r[1] - q[1]);
    if (l < 0.05) return;
    const W = plane(q[0], q[1], (r[0] - q[0]) / l, (r[1] - q[1]) / l),
      m = at(W, l / 2, 0),
      to = look || nearest(tile.streets, m[0], m[1], 260) || nearest(tile.lanes, m[0], m[1], 80);
    edges.push({
      W,
      l,
      ops: [],
      face: to ? (W.dy * (to.x - m[0]) - W.dx * (to.y - m[1])) / (Math.hypot(to.x - m[0], to.y - m[1]) || 1) : 0,
    });
  });
  return {
    P,
    cx,
    cy,
    z,
    hi,
    H: e[0] / 10,
    low: lo - z - 0.5,
    name: e[5],
    seed: Math.round(cx * 5 + cy * 3) + n * 331,
    reach: Math.max(...P.map((q) => Math.hypot(q[0] - cx, q[1] - cy))),
    signs: [],
    edges,
    front: [...edges].sort((a, b) => (b.face + 1.2) * Math.min(b.l, 18) - (a.face + 1.2) * Math.min(a.l, 18))[0],
    roofC: rgb(e[2]).lerp(rgb('#77736c'), 0.35),
    accent: accent(cx, cy),
  };
}

// The largest rectangle inside an outline, long side along x. loc() turns its coordinates into tile metres.
export function mainRect(P: Point[]): MainRect | null {
  const b = box(P);
  if (!b) return null;
  let [ux, uy] = b.u;
  const Q = P.map(([x, y]): Point => [x * ux + y * uy, y * ux - x * uy]),
    all = { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 },
    r = rects(Q)?.[0] || all;
  const mx = (r.x0 + r.x1) / 2,
    my = (r.y0 + r.y1) / 2,
    cx = mx * ux - my * uy,
    cy = mx * uy + my * ux;
  let L = r.x1 - r.x0,
    D = r.y1 - r.y0;
  if (D > L) {
    [L, D] = [D, L];
    [ux, uy] = [-uy, ux];
  }
  return {
    cx,
    cy,
    ux,
    uy,
    L,
    D,
    fill: Math.abs(area(P)) / b.A,
    whole: ((r.x1 - r.x0) * (r.y1 - r.y0)) / Math.abs(area(P)),
  };
}
export const loc = (R: Frame, x: number, y: number): Point => [R.cx + x * R.ux - y * R.uy, R.cy + x * R.uy + y * R.ux];

export function flatRoof(k: Kit, P: (Point | Vec3)[], h: number, color: T.Color, kind = K.STUCCO, a = 0) {
  k.ink(color, kind, a);
  for (const t of T.ShapeUtils.triangulateShape(
    P.map((q) => new T.Vector2(q[0], q[1])),
    [],
  )) {
    const [p, q, r] = t.map((i) => P[i]);
    k.tri([p[0], p[1], h], [q[0], q[1], h], [r[0], r[1], h], [...p, ...q, ...r]);
  }
}
export const post = (k: Kit, x: number, y: number, h0: number, h1: number, r: number) => {
  k.box(x - r, x + r, y - r, y + r, h0, h1);
};

// Name on a wall, in the plain letters all signs share. z is the height of the letters' middle above S.z.
export function letter(
  S: Pick<Shell, 'signs' | 'z'>,
  W: Plane,
  s: number,
  z: number,
  name: string,
  h: number,
  max: number,
  color = '#22262a',
  out = 0,
) {
  if (name)
    S.signs.push({
      W: out ? { ...W, x: at(W, 0, 0, out)[0], y: at(W, 0, 0, out)[1] } : W,
      s,
      w: Math.min(name.length * h * 0.85 + 0.3, max),
      h,
      z: S.z + z,
      name,
      color,
    });
}

interface Windows {
  w: number;
  tall: number;
  sill: number;
  style?: number;
  trim?: T.Color;
  skip?: (e: Edge, floor: number, s: number) => boolean;
}
// Rows of windows on every wall. room = metres per window, o = {w, tall, sill, style, trim, skip(edge, floor, s)}.
export function windows(S: Pick<Shell, 'seed' | 'H' | 'edges'>, floors: number, room: number, o: Windows) {
  const r = rng(S.seed),
    fh = S.H / floors;
  for (const e of S.edges) {
    const cols = Math.floor((e.l - 0.8) / room);
    if (cols < 1) continue;
    const step = e.l / cols;
    for (let f = 0; f < floors; f++)
      for (let c = 0; c < cols; c++) {
        const s = (c + 0.5) * step;
        if (o.skip?.(e, f, s)) continue;
        e.ops.push({
          t: 'window',
          s0: s - o.w / 2,
          s1: s + o.w / 2,
          h0: f * fh + o.sill,
          h1: f * fh + Math.min(fh - 0.35, o.sill + o.tall),
          style: o.style ?? 1,
          lit: (r() * 255) | 0,
          trim: o.trim,
          floor: f,
        });
      }
  }
}
export function walls(
  k: Kit,
  S: Pick<Shell, 'edges' | 'low'>,
  H: number,
  near: boolean,
  color: T.Color,
  kind: number,
  edges = S.edges,
) {
  for (const e of edges) {
    wall(k, e.W, 0, e.l, S.low, H, e.ops, (b) => b.ink(color, kind));
    for (const o of e.ops) opening(k, e.W, o, near);
  }
}
export function coping(k: Kit, S: Pick<Shell, 'edges'>, h: number, color = WHITE) {
  k.ink(color);
  for (const e of S.edges) board(k, e.W, -0.05, e.l + 0.05, h - 0.3, h + 0.06, 0.09, -0.25);
}

// A free standing sign: a pole or low base, a lit panel, the name, and rows under it. Finds a clear spot by the street.
export function roadSign(
  S: Pick<Shell, 'cx' | 'cy' | 'z' | 'name' | 'signs' | 'reach'> & { board?: PlacedSign },
  tile: Site,
  o: RoadSign,
) {
  const st = nearest(tile.streets, S.cx, S.cy, 140);
  if (!st) return;
  const bx = (S.cx - st.x) / st.d,
    by = (S.cy - st.y) / st.d,
    off = Math.min(st.w / 2 + 3.6 + o.w / 2, st.d - 3);
  for (const s of [9, -9, 14, -14, 20, -20, 27, -27, 0]) {
    const x = st.x + bx * off - by * s,
      y = st.y + by * off + bx * s,
      half = [(bx * o.w) / 2, (by * o.w) / 2],
      a: Point = [x - half[0], y - half[1]],
      b: Point = [x + half[0], y + half[1]];
    if (tile.blocked(a, b, -1) || x < 1 || y < 1 || x > 511 || y > 511) continue;
    if (
      [...tile.lanes, ...tile.streets].some((l) => {
        const c = nearest([l], x, y, 40);
        return c && c.d < c.w / 2 + o.w / 2 + 0.4;
      })
    )
      continue;
    const z = tile.ground(x, y);
    S.board = { x, y, z: z - S.z, bx, by, ...o };
    for (const d of [1, -1]) {
      const W = plane(x - ((bx * o.w) / 2) * d, y - ((by * o.w) / 2) * d, bx * d, by * d);
      let h = o.top - 0.55;
      letter({ ...S, z }, W, o.w / 2, h, S.name, 0.6, o.w - 0.3, o.color);
      for (const row of o.rows ?? []) {
        h -= 0.72;
        letter({ ...S, z }, W, o.w / 2, h, row, 0.33, o.w - 0.3);
      }
    }
    S.reach = Math.max(S.reach, Math.hypot(x - S.cx, y - S.cy));
    return;
  }
}
export function drawRoadSign(k: Kit, S: Pick<Shell, 'z'> & { board?: PlacedSign }) {
  const b = S.board;
  if (!b) return;
  k.frame(b.x, b.y, S.z + b.z, b.bx, b.by);
  k.ink(STEEL);
  if (b.low) k.box(-b.w / 2 + 0.1, b.w / 2 - 0.1, -0.18, 0.18, -0.4, b.bottom);
  else for (const s of [-1, 1]) k.box(s * b.w * 0.36 - 0.11, s * b.w * 0.36 + 0.11, -0.11, 0.11, -0.4, b.bottom);
  k.ink(rgb(b.color));
  k.box(-b.w / 2 - 0.1, b.w / 2 + 0.1, -0.2, 0.2, b.bottom - 0.1, b.top + 0.12, true);
  k.ink(WHITE, K.GLOW, 90);
  for (const s of [-1, 1]) {
    const y = s * 0.215;
    k.quad(
      [(-s * -b.w) / 2, y, b.bottom],
      [(-s * b.w) / 2, y, b.bottom],
      [(-s * b.w) / 2, y, b.top],
      [(-s * -b.w) / 2, y, b.top],
    );
  }
}
export { T, K, rgb, rng, plane, at, wall, wallQuad, board, opening, nearest };
