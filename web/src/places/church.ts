// Church: a gabled hall with tall windows, and a steeple with a plain cross. Other faiths get the hall alone.
import type { PlaceBuilding } from '../formats.ts';
import type { Point } from '../types.ts';
import type { Kit, Opening, Paint, Plane } from '../buildings/kit.ts';
import type { Frame, MainRect, PlaceSite, Shell } from './common.ts';
import {
  K,
  WHITE,
  BRICKS,
  PALE,
  rgb,
  rng,
  plane,
  at,
  wall,
  wallQuad,
  board,
  opening,
  shell,
  mainRect,
  loc,
  flatRoof,
  letter,
  coping,
  walls,
  windows,
} from './common.ts';
import { roof } from '../buildings/kit.ts';

export interface Church extends Omit<Shell, 'front'> {
  christian: boolean;
  skin: Paint;
  N: Frame & { L: number; D: number }; // the hall
  wings: number; // how high the parts around the hall are, 0 without any
  hall: number;
  pitch: number;
  top: number;
  gable: Plane;
  front: { W: Plane; l: number };
  side: Opening[];
}

// How long, deep and high the hall is. A simple church is all hall; around the others stand lower wings.
function hallOf({ L, D }: MainRect, simple: boolean, H: number) {
  if (simple) return { L, D, wings: 0, hall: Math.min(H, 8) };
  const wings = Math.min(H, 6);
  return { L: Math.min(L, 44), D: Math.min(D, 19), wings, hall: Math.min(Math.max(H, wings + 2), 12) };
}
export function plan(P: Point[], e: PlaceBuilding, n: number, tile: PlaceSite): Church | null {
  const base = shell(P, e, n, tile),
    R = mainRect(P);
  if (!base || !R) return null;
  const r = rng(base.seed),
    simple = R.fill > 0.82 && R.L * R.D < 1300;
  const skin: Paint = r() < 0.7 ? [BRICKS[(r() * 4) | 0], K.BRICK] : [PALE[(r() * 4) | 0], K.STUCCO];
  const { L, D, wings, hall } = hallOf(R, simple, base.H);
  // The end nearest a street is the front.
  const d = (s: number) => {
    const p = loc(R, (s * R.L) / 2, 0),
      q = tile.streets.reduce((m, l) => {
        const u = Math.max(0, Math.min(1, ((p[0] - l.x) * l.dx + (p[1] - l.y) * l.dy) / l.l2));
        return Math.min(m, Math.hypot(l.x + l.dx * u - p[0], l.y + l.dy * u - p[1]));
      }, 1e9);
    return q;
  };
  const side = d(-1) < d(1) ? -1 : 1,
    mid = loc(R, (side * (R.L - L)) / 2, 0); // hall sits at the front end; x now points out of the front door
  const N = { cx: mid[0], cy: mid[1], ux: R.ux * side, uy: R.uy * side, L, D },
    pitch = D > 14 ? 0.6 : 0.85,
    f = loc(N, L / 2, -D / 2),
    WW = plane(f[0], f[1], -N.uy, N.ux); // the front wall in tile metres, for its name
  const S: Church = {
    ...base,
    christian: e[4] === 'church',
    skin,
    N,
    wings,
    hall,
    pitch,
    top: hall + (D / 2) * pitch,
    gable: plane(L / 2, -D / 2, 0, 1),
    front: { W: WW, l: D },
    side: [],
  };
  letter(S, WW, D / 2, Math.min(4.1, S.hall - 0.5), S.name, 0.62, D - 1.5, '#3a3530', S.wings ? 0.1 : -0.1);
  const m = Math.max(2, Math.round(L / 4.2));
  for (let i = 0; i < m; i++) {
    const s = ((i + 0.5) * L) / m;
    S.side.push({
      t: 'window',
      s0: s - 0.55,
      s1: s + 0.55,
      h0: 1.3,
      h1: S.hall - 1.5,
      style: 2,
      lit: (r() * 255) | 0,
      trim: WHITE,
    });
  }
  if (S.wings) {
    const H = S.H;
    S.H = S.wings;
    windows(S, 1, 4.4, { w: 1.2, tall: S.wings - 2.4, sill: 1.1, style: 2, trim: WHITE });
    S.H = H;
  }
  S.reach = Math.max(S.reach, Math.hypot(L, D) / 2 + 2);
  return S;
}

// A long side of the hall: tall windows with a pointed top, and buttresses where no wing stands before it.
function drawSide(k: Kit, S: Church, W: Plane, from: number, near: boolean) {
  const { hall, wings } = S,
    { L } = S.N,
    [c, kind] = S.skin,
    tall = wings
      ? S.side
          .map((o) => ({ ...o, h0: wings + 0.5, h1: Math.max(wings + 1.4, hall - 0.6) }))
          .filter((o) => o.h1 < hall - 0.1)
      : S.side;
  wall(k, W, 0, L, from, hall, tall, (b) => b.ink(c, kind), true);
  for (const o of tall) {
    opening(k, W, o, near);
    const m = (o.s0 + o.s1) / 2;
    k.ink(rgb('#46525c'), K.GLOW, 30);
    if (!wings) k.tri(at(W, o.s0, o.h1, 0.03), at(W, o.s1, o.h1, 0.03), at(W, m, o.h1 + 0.8, 0.03));
  }
  if (!near || wings) return;
  k.ink(c, kind);
  for (let i = 0; i <= S.side.length; i++) {
    const s = Math.min(L - 0.3, Math.max(0.3, (i * L) / S.side.length));
    board(k, W, s - 0.22, s + 0.22, S.low, hall - 0.9, 0.4);
  }
}
export function draw(k: Kit, S: Church, near: boolean) {
  const { N, hall, D } = { N: S.N, hall: S.hall, D: S.N.D },
    L = N.L,
    [c, kind] = S.skin;
  k.frame(0, 0, S.z, 1, 0);
  if (S.wings) {
    const H = S.H;
    S.H = S.wings;
    walls(k, S, S.wings, near, c, kind);
    flatRoof(k, S.P, S.wings - 0.35, S.roofC);
    if (near) coping(k, S, S.wings);
    S.H = H;
  }
  k.frame(N.cx, N.cy, S.z, N.ux, N.uy);
  const from = S.wings ? S.wings - 0.4 : S.low,
    skin = (b: Kit) => b.ink(c, kind),
    out = S.wings ? 0.2 : 0;
  drawSide(k, S, plane(-L / 2, -D / 2 - out, 1, 0), from, near);
  drawSide(k, S, plane(L / 2, D / 2 + out, -1, 0), from, near);
  const F = S.gable,
    m = D / 2,
    door: Opening[] = [
      { t: 'door', s0: m - 1.7, s1: m - 0.05, h0: 0.05, h1: 2.9, color: rgb('#6b3d2c'), lit: 0 },
      { t: 'door', s0: m + 0.05, s1: m + 1.7, h0: 0.05, h1: 2.9, color: rgb('#6b3d2c'), lit: 0 },
    ];
  wall(k, { ...F, x: F.x + out }, 0, D, S.low, hall, door, skin);
  for (const o of door) opening(k, { ...F, x: F.x + out }, o, near);
  wall(k, plane(-L / 2, D / 2, 0, -1), 0, D, from, hall, [], skin);
  k.ink(rgb('#52606c'), K.GLOW, 70);
  {
    const y = hall + D * S.pitch * 0.13,
      w = Math.min(1.5, D * 0.1);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2,
        b = ((i + 1) / 12) * Math.PI * 2;
      k.tri(
        at(F, m, y, out + 0.06),
        at(F, m + Math.cos(a) * w, y + Math.sin(a) * w, out + 0.06),
        at(F, m + Math.cos(b) * w, y + Math.sin(b) * w, out + 0.06),
      );
    }
  }
  roof(k, { x0: -L / 2, x1: L / 2, y0: -D / 2, y1: D / 2 }, 'x', {
    h: hall,
    pitch: S.pitch,
    ends: ['gable', 'gable'],
    roof: rgb('#5d5a57'),
    gable: skin,
    trim: WHITE,
    near,
  });
  if (!S.christian) return;
  const x = L / 2 - 3.4,
    w = Math.min(1.7, D * 0.13),
    t0 = S.top - w * S.pitch - 0.3,
    t1 = S.top + 2.6,
    tip = t1 + 6.5;
  k.ink(WHITE, K.SIDING);
  k.box(x - w, x + w, -w, w, t0, t1);
  k.ink(WHITE);
  k.box(x - w - 0.15, x + w + 0.15, -w - 0.15, w + 0.15, t1, t1 + 0.25, true);
  k.ink(rgb('#3d4348'), K.LOUVER);
  for (const [X, Y] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const W = plane(x + X * w + Y * 0.5, X * -0.5 + Y * w, -Y, X);
    wallQuad(k, W, 0, 1, t1 - 1.9, t1 - 0.5, 0.03);
  }
  k.ink(rgb('#5d5a57'), K.SHINGLE);
  const h = t1 + 0.25;
  for (const [a, b] of [
    [
      [-1, -1],
      [1, -1],
    ],
    [
      [1, -1],
      [1, 1],
    ],
    [
      [1, 1],
      [-1, 1],
    ],
    [
      [-1, 1],
      [-1, -1],
    ],
  ])
    k.tri([x + a[0] * w, a[1] * w, h], [x + b[0] * w, b[1] * w, h], [x, 0, tip], [0, 0, 2 * w, 0, w, tip - h]);
  k.ink(rgb('#e9e4d2'), K.GLOW, 60);
  k.box(x - 0.07, x + 0.07, -0.09, 0.09, tip - 0.2, tip + 1.7, true);
  k.box(x - 0.07, x + 0.07, -0.55, 0.55, tip + 0.95, tip + 1.13, true);
}
