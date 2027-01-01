// Small brick offices: one storey, a shingle roof that slopes on all sides, white porches with columns and a gable along the front.
// Behind the slope of a deep one the roof is flat, as laser scans of such buildings show. Local frame: x along the front, street towards -y.
import type * as Three from '../../vendor/three.module.min.js';
import type { PlaceBuilding } from '../formats.ts';
import type { Point, Vec3 } from '../types.ts';
import type { Kit, Opening, Plane } from '../buildings/kit.ts';
import type { Bed } from '../planting.ts';
import type { Frame, MainRect, PlaceSite, Shell } from './common.ts';
import { K, WHITE, rgb, rng, plane, wall, board, opening, shell, mainRect, loc, flatRoof, nearest } from './common.ts';
import { roof } from '../buildings/kit.ts';

interface Side {
  W: Plane;
  l: number;
  ops: Opening[];
}
export interface Office extends Shell {
  N: Frame & { L: number; D: number }; // the whole house, its front towards -y
  brick: Three.Color;
  trim: Three.Color;
  door: Three.Color;
  pitch: number;
  rise: number;
  in: number; // how far the slope of the roof reaches in from its edge
  porches: { x: number; w: number; h: number }[]; // middle, half the width, and the ground before it
  sides: Side[];
  beds: Bed[];
}

const BRICK = ['#8a5240', '#96604a', '#84503f', '#9c6a52'].map(rgb),
  SHINGLE = ['#47474a', '#4d4a48', '#3f4246'].map(rgb),
  CREAM = rgb('#e6dfcd'),
  DOORS = ['#5b2420', '#1f2528', '#7a2c24', '#2c3a33'].map(rgb),
  FLOOR = rgb('#8f5a47');
const UNIT = 11,
  DEEP = 2.5,
  WIDE = 4.4,
  OVER = 0.5,
  RISE = 2.9; // metres: front per tenant, porch depth and width, roof overhang, highest slope

// Which end is the front, -1 or 1: the side with a street or a lane close by.
function frontSide(R: MainRect, tile: PlaceSite) {
  const gap = (s: number) => {
    const p = loc(R, 0, (s * R.D) / 2),
      q = nearest(tile.streets, ...p, 90),
      l = nearest(tile.lanes, ...p, 60);
    return Math.min(q ? q.d - q.w / 2 : 99, l ? l.d - l.w / 2 + 3 : 99);
  };
  return gap(1) < gap(-1) ? -1 : 1;
}
function addWindow(S: Office, side: Side, s: number, r: () => number) {
  side.ops.push({
    t: 'window',
    s0: s - 0.55,
    s1: s + 0.55,
    h0: 0.6,
    h1: Math.min(2.45, S.H - 0.45),
    style: 2,
    lit: (r() * 255) | 0,
    trim: S.trim,
    lintel: S.brick,
  });
}
// The front of one tenant, its middle at s: a double door, or one with narrow windows beside it, and a window on both sides of the porch.
function addTenant(S: Office, front: Side, s: number, step: number, double: boolean, r: () => number) {
  const w = Math.min(WIDE, step - 3) / 2;
  for (const q of double ? [-0.5, 0.5] : [0])
    front.ops.push({
      t: 'door',
      s0: s + q - 0.48,
      s1: s + q + 0.48,
      h0: 0.02,
      h1: 2.15,
      color: S.door,
      lit: (r() * 255) | 0,
      style: 1,
      trim: S.trim,
    });
  if (!double)
    for (const q of [-1, 1])
      front.ops.push({
        t: 'window',
        s0: s + q * 0.85 - 0.2,
        s1: s + q * 0.85 + 0.2,
        h0: 0.3,
        h1: 2.15,
        lit: 90,
        style: 0,
        trim: S.trim,
      });
  for (const q of [-1, 1]) addWindow(S, front, s + q * (w + (step / 2 - w) / 2), r);
  return w;
}
// Where plants may stand, see garden.ts: the front beside the porches, both ends, the back.
function bedsOf({ N, sides, porches }: Office) {
  return sides.map((q, i): Bed => {
    const o = loc(N, q.W.x, q.W.y);
    return {
      W: plane(o[0], o[1], q.W.dx * N.ux - q.W.dy * N.uy, q.W.dx * N.uy + q.W.dy * N.ux),
      l: q.l,
      front: !i,
      no: i ? [] : porches.map((p): [number, number] => [p.x + N.L / 2 - p.w - 0.3, p.x + N.L / 2 + p.w + 0.3]),
    };
  });
}

export function plan(P: Point[], e: PlaceBuilding, n: number, tile: PlaceSite): Office | null {
  const base = shell(P, e, n, tile),
    R = mainRect(P);
  if (!base || !R) return null;
  // The colours go by the place and not the building, so that a group of them matches.
  const r = rng(base.seed),
    same = Math.abs(Math.round(R.cx / 200) * 7 + Math.round(R.cy / 200) * 13),
    f = frontSide(R, tile),
    N = { cx: R.cx, cy: R.cy, ux: R.ux * f, uy: R.uy * f, L: R.L, D: R.D },
    L = N.L,
    D = N.D,
    z = Math.min(base.hi, base.z + 1) + 0.15,
    pitch = 0.46,
    rise = Math.min(RISE, (D / 2 + OVER) * pitch);
  const m = Math.max(1, Math.round((L - 2) / UNIT)),
    step = L / m,
    sides: Side[] = [
      { W: plane(-L / 2, -D / 2, 1, 0), l: L, ops: [] },
      { W: plane(L / 2, -D / 2, 0, 1), l: D, ops: [] },
      { W: plane(L / 2, D / 2, -1, 0), l: L, ops: [] },
      { W: plane(-L / 2, D / 2, 0, -1), l: D, ops: [] },
    ];
  const S: Office = {
    ...base,
    N,
    z,
    low: Math.min(...P.map((q) => tile.ground(...q))) - z - 0.5,
    H: Math.max(2.9, Math.min(3.9, base.H - 0.7)),
    brick: BRICK[same % 4],
    roofC: SHINGLE[same % 3],
    trim: same % 5 < 3 ? CREAM : WHITE,
    door: DOORS[same % 4],
    pitch,
    rise,
    in: rise / pitch,
    porches: [],
    sides,
    beds: [],
    reach: Math.hypot(L, D) / 2 + DEEP,
  };
  for (let i = 0; i < m; i++) {
    const s = (i + 0.5) * step,
      x = s - L / 2,
      w = addTenant(S, sides[0], s, step, same % 2 === 1, r);
    S.porches.push({ x, w, h: Math.min(0, tile.ground(...loc(N, x, -D / 2 - DEEP - 0.3)) - z) });
  }
  for (const k of [1, 3]) {
    const c = Math.max(2, Math.round(D / 5));
    for (let i = 0; i < c; i++) addWindow(S, sides[k], ((i + 0.5) * D) / c, r);
  }
  for (let i = 0, c = Math.round(L / 5); i < c; i++) addWindow(S, sides[2], ((i + 0.5) * L) / c, r);
  // A path along the front joins the porches.
  const y = -D / 2 - DEEP - 1.5,
    a = loc(N, -L / 2 + 1, y),
    b = loc(N, L / 2 - 1, y);
  if (!tile.blocked(a, b, n) && !nearest(tile.streets, ...loc(N, 0, y), 5)) tile.drives.push([[a, b], 1.5]);
  S.beds = bedsOf(S);
  return S;
}

function column(k: Kit, x: number, y: number, h0: number, h1: number, r: number, near: boolean) {
  const n = near ? 8 : 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.2832,
      b = ((i + 1) / n) * 6.2832;
    k.quad(
      [x + Math.cos(a) * r, y + Math.sin(a) * r, h0],
      [x + Math.cos(b) * r, y + Math.sin(b) * r, h0],
      [x + Math.cos(b) * r, y + Math.sin(b) * r, h1],
      [x + Math.cos(a) * r, y + Math.sin(a) * r, h1],
    );
  }
  if (near)
    for (const [a, b] of [
      [h0, h0 + 0.16],
      [h1 - 0.16, h1],
    ])
      k.box(x - r - 0.06, x + r + 0.06, y - r - 0.06, y + r + 0.06, a, b, true);
}

function drawWall(k: Kit, S: Office, q: Side, near: boolean) {
  const { H } = S;
  wall(k, q.W, 0, q.l, S.low, H, q.ops, (b) => b.ink(S.brick, K.BRICK), true);
  for (const o of q.ops) opening(k, q.W, o, near);
  k.ink(S.trim);
  board(k, q.W, -0.06, q.l + 0.06, H - 0.34, H, 0.07);
  if (!near) return;
  // small blocks under the gutter, on the front only
  if (q === S.sides[0])
    for (let s = 0.15; s < q.l; s += 0.42) board(k, q.W, s, s + 0.16, H - 0.13, H - 0.02, 0.15, 0.07);
  k.ink(FLOOR, K.SOLDIER);
  board(k, q.W, 0, q.l, -0.02, 0.2, 0.03);
}
// Four slopes up to a ridge, or to the edge of a flat middle.
function drawRoof(k: Kit, S: Office, near: boolean) {
  const { L, D } = S.N,
    I = S.in,
    lo = S.H + 0.1,
    hi = lo + S.rise,
    x = L / 2 + OVER,
    y = D / 2 + OVER,
    len = Math.hypot(I, S.rise),
    ring = (d: number, h: number): Vec3[] => [
      [-x + d, -y + d, h],
      [x - d, -y + d, h],
      [x - d, y - d, h],
      [-x + d, y - d, h],
    ],
    A = ring(0, lo),
    B = ring(I, hi),
    C = ring(0, lo - 0.2);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4,
      l = i % 2 ? 2 * y : 2 * x;
    k.ink(S.roofC, K.SHINGLE);
    k.grow();
    const n = k.n;
    k.vert(...A[i], 0, 0);
    k.vert(...A[j], l, 0);
    k.vert(...B[j], l - I, len);
    k.vert(...B[i], I, len);
    k.flat(n, 4);
    k.four(n);
    k.ink(S.trim);
    k.quad(C[i], C[j], A[j], A[i]);
    if (near) {
      const E = ring(OVER, lo - 0.2);
      k.shade(0.6);
      k.quad(E[i], E[j], C[j], C[i]);
      k.shade(1);
    }
  }
  if (y - I <= 0.3) return;
  const d = hi - 0.9;
  flatRoof(k, ring(I + 0.25, 0), d, rgb('#8b8a86'));
  const Q = ring(I + 0.25, d),
    T = ring(I + 0.25, hi);
  k.ink(S.roofC);
  k.shade(0.7);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    k.quad(Q[i], Q[j], T[j], T[i]);
    k.quad(T[i], T[j], B[j], B[i]);
  }
  k.shade(1);
  if (near) {
    k.ink(rgb('#a9aaa8'), K.LOUVER);
    for (const s of [-0.3, 0.25]) k.box(s * L - 0.9, s * L + 0.9, -0.7, 0.7, d, d + 0.8);
  }
}
// The lamps on the wall beside a door.
function drawLamps(k: Kit, x: number, y1: number) {
  for (const s of [-1, 1]) {
    const a = x + s * 1.45;
    k.ink(rgb('#23272a'));
    k.box(a - 0.09, a + 0.09, y1 - 0.24, y1 - 0.06, 1.75, 2.1, true);
    k.ink(rgb('#fff0c8'), K.GLOW, 220);
    k.box(a - 0.06, a + 0.06, y1 - 0.21, y1 - 0.09, 1.8, 2.02);
  }
}
function drawPorch(k: Kit, S: Office, p: Office['porches'][0], near: boolean) {
  const { H, trim } = S,
    y1 = -S.N.D / 2,
    y0 = y1 - DEEP,
    top = H - 0.2,
    w = p.w,
    steps = Math.min(6, Math.round(-p.h / 0.17));
  k.ink(FLOOR, K.BRICK);
  k.box(p.x - w, p.x + w, y0, y1, S.low, 0);
  for (let i = 1; i <= steps; i++)
    k.box(p.x - w * 0.6, p.x + w * 0.6, y0 - i * 0.32, y0 - (i - 1) * 0.32, p.h - 0.3, -i * 0.17);
  k.ink(trim);
  for (const s of [-1, 1]) {
    for (const o of near ? [0.2, 0.62] : [0.4]) column(k, p.x + s * (w - o), y0 + 0.22, 0, top, 0.13, near);
    if (near) k.box(p.x + s * (w - 0.2) - 0.1, p.x + s * (w - 0.2) + 0.1, y1 - 0.12, y1, 0, top);
  }
  k.box(p.x - w, p.x + w, y0 + 0.04, y0 + 0.4, top, H + 0.12, true);
  for (const s of [-1, 1])
    k.box(p.x + s * (w - 0.18) - 0.18, p.x + s * (w - 0.18) + 0.18, y0 + 0.4, y1, top, H + 0.12, true);
  k.shade(0.7);
  k.quad([p.x - w, y0, top + 0.12], [p.x + w, y0, top + 0.12], [p.x + w, y1, top + 0.12], [p.x - w, y1, top + 0.12]);
  k.shade(1);
  const pitch = 0.52,
    up = (w + 0.42) * pitch;
  roof(k, { x0: p.x - w, x1: p.x + w, y0, y1 }, 'y', {
    h: H + 0.1,
    pitch,
    ends: ['gable', 'into'],
    into: [0, Math.min(S.in, up / S.pitch) + 0.1],
    roof: S.roofC,
    gable: (q) => q.ink(trim),
    trim,
    near: false,
  });
  if (near) drawLamps(k, p.x, y1);
}

export function draw(k: Kit, S: Office, near: boolean) {
  k.frame(S.N.cx, S.N.cy, S.z, S.N.ux, S.N.uy);
  for (const q of S.sides) drawWall(k, S, q, near);
  drawRoof(k, S, near);
  for (const p of S.porches) drawPorch(k, S, p, near);
}
