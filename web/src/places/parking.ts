// Parking deck: open floors with dark gaps, a ramp showing on one side, a low entrance.
import type { PlaceBuilding } from '../formats.ts';
import type { Point } from '../types.ts';
import type { Kit, Plane } from '../buildings/kit.ts';
import type { Edge, PlaceSite, Shell } from './common.ts';
import { K, CONCRETE, DARK, rgb, at, wallQuad, board, shell, flatRoof, letter } from './common.ts';

export interface Deck extends Shell {
  floors: number;
  fh: number; // height of a floor
  ramp: Edge | undefined;
  door?: { s0: number; s1: number };
  stair: { x: number; y: number; ux: number; uy: number };
}

export function plan(P: Point[], e: PlaceBuilding, n: number, tile: PlaceSite): Deck | null {
  const base = shell(P, e, n, tile);
  if (!base) return null;
  const f = base.front,
    floors = Math.max(1, Math.round((base.H - 1) / 3.05)),
    p = at(f.W, 3.2, 0, -3.2);
  const S: Deck = {
    ...base,
    floors,
    fh: (base.H - 1.05) / floors,
    ramp: base.edges.filter((x) => x !== f && x.l > 18).sort((a, b) => b.l - a.l)[0],
    stair: { x: p[0], y: p[1], ux: f.W.dx, uy: f.W.dy },
  };
  if (f.l > 8) {
    S.door = { s0: f.l / 2 - 3.6, s1: f.l / 2 + 3.6 };
    letter(S, f.W, f.l / 2, S.fh + 0.52, 'Parking', 0.8, 7, '#26384d', 0.02);
  }
  return S;
}

const TONE = rgb('#beb8ab');
// One floor of a wall: the gap, dark by day and dimly lit at night, and the low wall under it with a way in.
function drawFloor(k: Kit, S: Deck, { W, l }: Edge, f: number, door: Deck['door'], near: boolean) {
  const { fh } = S,
    h0 = f * fh + (f ? 1.05 : 0.75),
    h1 = (f + 1) * fh;
  k.ink(rgb('#34342f'), K.GLOW, 200, 7);
  wallQuad(k, W, 0, l, f ? h0 - 0.4 : 0, h1, near ? -1.1 : 0);
  if (near) {
    k.ink(CONCRETE);
    k.shade(0.45);
    k.quad(at(W, 0, h1, -1.1), at(W, l, h1, -1.1), at(W, l, h1, 0), at(W, 0, h1, 0));
    k.shade(0.8);
    k.quad(at(W, 0, h0, 0), at(W, l, h0, 0), at(W, l, h0, -1.1), at(W, 0, h0, -1.1));
    k.shade(1);
  }
  k.ink(TONE, K.STONE);
  const from = f ? f * fh : S.low,
    slab = (a: number, b: number) => {
      if (!(b - a > 0.1)) return;
      if (near) board(k, W, a, b, from, h0, 0.12);
      else wallQuad(k, W, a, b, from, h0, 0.06);
    };
  if (!f && door) {
    slab(0, door.s0);
    slab(door.s1, l);
  } else slab(0, l);
}
// The ramp behind a wall: one floor's worth of slope across each gap.
function drawRamp(k: Kit, { W, l }: Edge, y: number, fh: number) {
  const a = l * 0.2,
    b = Math.min(l * 0.8, l * 0.2 + 34),
    p = (s: number, h: number) => at(W, s, h, 0.16);
  k.ink(TONE, K.STONE);
  k.shade(0.9);
  k.quad(p(a, y + 0.1), p(b, y + fh + 0.1), p(b, y + fh + 1), p(a, y + 1), a, 0, b, 1);
  k.shade(1);
}
// A yellow bar with dark stripes that says how low the way in is.
function drawBar(k: Kit, W: Plane, s0: number, s1: number, fh: number) {
  const h0 = Math.min(2.35, fh - 0.3),
    h1 = Math.min(2.6, fh - 0.05);
  k.ink(rgb('#d0a93a'));
  board(k, W, s0, s1, h0, h1, 0.3, 0.1);
  k.ink(DARK);
  for (let i = 0; i < 6; i++) wallQuad(k, W, s0 + i * 1.2 + 0.3, s0 + i * 1.2 + 0.8, h0, h1, 0.31);
}
function drawEdge(k: Kit, S: Deck, e: Edge, near: boolean) {
  const { W, l } = e,
    { H, fh } = S,
    door = e === S.front ? S.door : undefined;
  for (let f = 0; f < S.floors; f++) {
    drawFloor(k, S, e, f, door, near);
    if (e === S.ramp) drawRamp(k, e, f * fh, fh);
  }
  k.ink(TONE, K.STONE);
  // parapet of the top deck
  if (near) board(k, W, 0, l, H - 1.05, H, 0.12, -0.2);
  else wallQuad(k, W, 0, l, H - 1.05, H, 0.06);
  const m = Math.max(1, Math.round(l / 8.5));
  k.ink(CONCRETE, K.STONE);
  for (let i = 0; i <= m; i++) {
    const s = Math.min(l - 0.3, Math.max(0.3, (i * l) / m));
    if (door && s > door.s0 && s < door.s1) continue;
    if (near) board(k, W, s - 0.3, s + 0.3, S.low, H - 0.5, 0.05, -0.6);
    else wallQuad(k, W, s - 0.3, s + 0.3, S.low, H - 0.5, 0.08);
  }
  if (door) drawBar(k, W, door.s0, door.s1, fh);
}

export function draw(k: Kit, S: Deck, near: boolean) {
  const { H, stair: s } = S;
  k.frame(0, 0, S.z, 1, 0);
  for (const e of S.edges) drawEdge(k, S, e, near);
  flatRoof(k, S.P, H - 1, rgb('#a5a198'), K.STONE);
  k.frame(s.x, s.y, S.z, s.ux, s.uy);
  k.ink(TONE, K.STONE);
  k.box(-2.4, 2.4, -2.4, 2.4, H - 1, H + 2.6);
}
