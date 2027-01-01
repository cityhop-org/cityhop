// Flat-roofed buildings on their real outline: offices and flats (kind 0), and shops (kind 3).
// Any of them may carry signs: [x, y, name, category] in tile metres.
import type { Sign } from '../formats.ts';
import type { Point, Site } from '../types.ts';
import * as T from '../../vendor/three.module.min.js';
import { K, paved } from '../materials.ts';
import { area, inside, nearest } from './footprint.ts';
import { here } from './region.ts';
import { rgb, rng, plane, at, wall, wallQuad, board, opening } from './kit.ts';
import type { Kit, Opening, Paint, Plane } from './kit.ts';
import { BOARD, boardWidth } from './signs.ts';
import type { SignBoard } from './signs.ts';
import { typeOf } from '../place-types.ts';

const WALL = ['#b9b2a6', '#a7836c', '#cfcac0', '#9aa3a8'].map(rgb),
  CITY = ['#7d4a3a', '#8f6350', '#6b4a40', '#b7a58a', '#a39a8c', '#9c5a45', '#c2b8a6', '#85786c'].map(rgb),
  GLASS = ['#8fa3ad', '#7f9a9a', '#a9a08f', '#98a2ab', '#b3aa9b'].map(rgb),
  FRAME = rgb('#33383c'),
  COPING = rgb('#d6d2c8'),
  STONE = rgb('#a9a498');
const PALEWALL = ['#d9d0bd', '#cbbca2', '#e2dccf', '#bfae95', '#c8c3b8'].map(rgb); // where most walls are plaster
const painted = (color: string, kind: number): Paint => [rgb(color), kind];
const SHOPWALL = [
  painted('#9a5f49', K.BRICK),
  painted('#c9b99c', K.STUCCO),
  painted('#8a5442', K.BRICK),
  painted('#d8cfbd', K.STUCCO),
  painted('#a98a6c', K.BRICK),
  painted('#bdb6a8', K.STUCCO),
];
const BAND = ['#e4ddcd', '#d5c8ae', '#efece4'].map(rgb),
  AWNING = ['#5a2b28', '#25402f', '#26384d', '#3a3d40'].map(rgb),
  INK = ['#b3231f', '#1d4f91', '#1f6b3a', '#22262a', '#8a3b12', '#5b2a6e', '#0f6470'];
const hash = (s: string) => {
  let h = 7;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
};

interface Hole extends Opening {
  awning?: T.Color | null;
}
// A wall. face is 1 when it looks straight at the road, more for the car park; front: it has the shop windows and signs.
export interface Edge {
  W: Plane;
  l: number;
  face: number;
  ops: Hole[];
  front: boolean;
  seed: number;
  signs?: { s: number; w: number; name: string; cat: string }[];
}
export interface Block {
  x: number;
  y: number;
  z: number;
  H: number;
  low: number;
  shop: boolean;
  tower: boolean;
  P: Point[];
  roofC: T.Color;
  edges: Edge[];
  signs: SignBoard[];
  reach: number;
  cx: number;
  cy: number;
  band: T.Color;
  color: T.Color;
  kind: number;
  glassTop: number;
  plant: number;
}
// What it looks at around it. letters: plain letters for signs, no boards.
export interface Around extends Pick<Site, 'ground' | 'aisles' | 'streets' | 'lanes'> {
  letters?: boolean;
}

export function plan(
  P: Point[],
  [ht, kind, roofRgb, , signs = []]: [height: number, kind: number, colour: number, shape: unknown, signs?: Sign[]],
  n: number,
  tile: Around,
): Block | null {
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
  const H = ht / 10,
    z = (lo + hi) / 2,
    r = rng(n * 331 + Math.round(cx * 5 + cy)),
    shop = kind === 3,
    k = (roofRgb + n * 7) % 997,
    reach = Math.max(...P.map((q) => Math.hypot(q[0] - cx, q[1] - cy))),
    band = BAND[(r() * 3) | 0],
    tower = !shop && H > 24,
    plaster = (here?.stucco ?? 0) > 0.5;
  const [color, skin]: Paint = tower
    ? [GLASS[(r() * GLASS.length) | 0], K.OFFICE]
    : shop
      ? SHOPWALL[plaster ? 1 + 2 * ((r() * 3) | 0) : (r() * SHOPWALL.length) | 0]
      : [plaster ? PALEWALL[k % 5] : paved.value ? CITY[k % 8] : WALL[k % 4], K.OFFICE];
  const awn = AWNING[(r() * 4) | 0],
    awnings = r() < 0.55,
    glassTop = H > 4.4 ? 3 : Math.max(2.2, H - 1.5),
    a = reach * 0.22;
  const S: Block = {
    x: 0,
    y: 0,
    z,
    H,
    low: lo - z - 0.5,
    shop,
    tower,
    P,
    roofC: rgb(roofRgb).lerp(rgb('#4c4a48'), 0.1),
    edges: [],
    signs: [],
    reach,
    cx,
    cy,
    band,
    color,
    kind: skin,
    glassTop,
    // Lift and plant room on tall roofs, where there is roof below all of it: the middle of a stadium is its field.
    plant:
      H > 16 &&
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
        [0, 0],
      ].every(([u, v]) => inside(P, cx + u * a, cy + v * a * 0.7))
        ? a
        : 0,
  };
  // A courtyard is joined to the outer wall by a cut, walked in and back out. There is no wall on it.
  const way = (a: Point, b: Point) => a.join() + ' ' + b.join(),
    walked = new Set(P.map((q, i) => way(q, P[(i + 1) % P.length])));
  P.forEach((q, i) => {
    const e = P[(i + 1) % P.length],
      l = Math.hypot(e[0] - q[0], e[1] - q[1]);
    if (l < 0.05 || walked.has(way(e, q))) return;
    const W = plane(q[0], q[1], (e[0] - q[0]) / l, (e[1] - q[1]) / l),
      m = at(W, l / 2, 0),
      lot = shop && nearest(tile.aisles, m[0], m[1], 40),
      near = lot || nearest(tile.streets, m[0], m[1], 260) || nearest(tile.lanes, m[0], m[1], 80);
    const face = near
      ? ((W.dy * (near.x - m[0]) - W.dx * (near.y - m[1])) / (near.d || 1)) * (lot ? 1.3 : 1)
      : i
        ? 0
        : 1; // 1 = looks straight at the road, more = at the car park
    S.edges.push({ W, l, face, ops: [], front: false, seed: (r() * 255) | 0 });
  });
  if (shop || signs.length) {
    const good = S.edges.filter((e) => e.l > 4),
      best = Math.max(...good.map((e) => e.face), -1);
    for (const e of good) e.front = e.face > 0.45 || e.face === best;
  }
  if (shop)
    for (const e of S.edges)
      if (e.front) {
        const n = Math.max(1, Math.round(e.l / 3.8)),
          w = e.l / n,
          d0 = (r() * 3) | 0;
        for (let i = 0; i < n; i++) {
          const door = (i + d0) % 3 === 0 || n === 1;
          e.ops.push({
            t: 'shop',
            s0: i * w + 0.3,
            s1: (i + 1) * w - 0.3,
            h0: door ? 0.02 : 0.45,
            h1: glassTop,
            color: FRAME,
            trim: FRAME,
            style: door ? 1 : 0,
            lit: (r() * 255) | 0,
            awning: awnings && r() < 0.6 ? awn : null,
          });
          if (H > 7.2 && w > 2.6)
            e.ops.push({
              t: 'window',
              s0: (i + 0.5) * w - 1,
              s1: (i + 0.5) * w + 1,
              h0: 5.3,
              h1: 6.8,
              style: 2,
              lit: (r() * 255) | 0,
              trim: S.band,
            });
        }
      }
  // Each sign goes on the closest front wall; along a wall they are pushed apart until none overlap.
  const fronts = S.edges.filter((e) => e.front);
  for (const [x, y, name, cat] of signs) {
    if (!name || !fronts.length) continue;
    let pick: Edge | null = null,
      bd = 1e9,
      bs = 0;
    for (const e of fronts) {
      const s = Math.max(0, Math.min(e.l, (x - e.W.x) * e.W.dx + (y - e.W.y) * e.W.dy)),
        p = at(e.W, s, 0),
        d = Math.hypot(p[0] - x, p[1] - y);
      if (d < bd) {
        bd = d;
        pick = e;
        bs = s;
      }
    }
    if (pick) (pick.signs ??= []).push({ s: bs, w: 0, name, cat });
  }
  for (const e of fronts)
    if (e.signs) {
      const A = e.signs.sort((a, b) => a.s - b.s),
        room = e.l / A.length,
        boards = !tile.letters,
        need = A.reduce((t, g) => t + boardWidth(g.name), 0),
        tight = Math.min(1, (e.l - 0.3 * (A.length + 1)) / need),
        h = boards ? BOARD : shop ? 0.72 : 1;
      for (const g of A)
        g.w = boards ? boardWidth(g.name) * tight : Math.min(g.name.length * h * 0.85 + 0.3, room - 0.3, 14);
      let x = 0.15;
      for (const g of A) {
        g.s = Math.max(g.s, x + g.w / 2);
        x = g.s + g.w / 2 + 0.3;
      }
      x = e.l - 0.15;
      for (const g of [...A].reverse()) {
        g.s = Math.min(g.s, x - g.w / 2);
        x = g.s - g.w / 2 - 0.3;
      }
      for (const g of A)
        if (g.w > 0.8)
          S.signs.push({
            W: e.W,
            s: g.s,
            w: g.w,
            h,
            z: z + (shop ? Math.min(H - 0.45, glassTop + 0.8) : Math.min(H - 0.8, 4.3)),
            name: g.name,
            board: boards && typeOf(g.cat || 'shop'),
            color: INK[hash(g.name) % INK.length],
          });
    }
  return S;
}

export function draw(k: Kit, S: Block, near: boolean) {
  const { H, P } = S;
  k.frame(0, 0, S.z, 1, 0);
  for (const e of S.edges) {
    const { W, l } = e;
    if (S.shop) {
      wall(k, W, 0, l, S.low, H, e.ops, (b) => b.ink(S.color, S.kind));
      for (const o of e.ops) opening(k, W, o, near);
      if (!e.front) continue;
      k.ink(S.band, K.STUCCO);
      board(k, W, 0, l, S.glassTop + 0.3, Math.min(H - 0.12, S.glassTop + 1.35), 0.18);
      for (const o of e.ops)
        if (o.awning) {
          const a = o.s0 - 0.1,
            b = o.s1 + 0.1,
            t = S.glassTop + 0.25;
          k.ink(o.awning);
          k.quad(at(W, a, t - 0.75, 1.25), at(W, b, t - 0.75, 1.25), at(W, b, t, 0.05), at(W, a, t, 0.05));
          k.shade(0.8);
          k.quad(
            at(W, a, t - 0.98, 1.25),
            at(W, b, t - 0.98, 1.25),
            at(W, b, t - 0.75, 1.25),
            at(W, a, t - 0.75, 1.25),
          );
          for (const s of [a, b]) k.tri(at(W, s, t - 0.75, 1.25), at(W, s, t, 0.05), at(W, s, t - 0.75, 0.05));
        }
      if (near) {
        k.ink(STONE, K.STONE);
        for (const o of e.ops) if (o.t === 'shop' && o.h0 > 0.1) board(k, W, o.s0, o.s1, S.low, 0.42, 0.06);
      }
    } else {
      const n = Math.max(1, Math.floor(H / 3.8 + 0.3)),
        fh = H / n,
        cols = l < 2 ? 0 : Math.max(1, Math.round(l / 3.6));
      k.ink(S.color, K.STUCCO);
      wallQuad(k, W, 0, l, S.low, 0, 0);
      if (!cols) {
        wallQuad(k, W, 0, l, 0, H, 0);
        continue;
      }
      for (let f = 0; f < n; f++) {
        k.ink(S.color, K.OFFICE, (e.seed + f * 37) & 255, 0, S.tower ? 1 : 0);
        wallQuad(k, W, 0, l, f * fh, (f + 1) * fh, 0, 0, 0, cols, 1);
      }
      if (near) {
        k.ink(S.color, K.STUCCO);
        for (let f = 0; f < n; f++)
          if (S.tower) {
            if (f % 4 === 3) board(k, W, 0, l, f * fh + fh * 0.94, f * fh + fh, 0.1);
          } else board(k, W, 0, l, f * fh + fh * 0.86, f * fh + fh * (f + 1 < n ? 1.2 : 1), 0.12);
        if (l > 6 && cols * n < 160)
          for (let c = 0; c <= cols; c += 2) {
            const s = Math.min(l - 0.12, Math.max(0.12, (c * l) / cols));
            board(k, W, s - 0.12, s + 0.12, 0, H, 0.16);
          }
      }
    }
    if (!S.shop && e.signs) {
      k.ink(S.band, K.STUCCO);
      const h = Math.min(H - 0.8, 4.3);
      board(k, W, 0, l, h - 0.75, h + 0.75, 0.18);
    }
    if (near) {
      k.ink(COPING);
      board(k, W, -0.05, l + 0.05, H - 0.12, H + 0.05, 0.07, -0.25);
    }
  }
  // Roof sits a little below the wall tops, which leaves a parapet.
  const rh = H - Math.min(0.5, H * 0.1),
    pts = P.map((q) => new T.Vector2(q[0], q[1]));
  k.ink(S.roofC, K.STUCCO);
  for (const t of T.ShapeUtils.triangulateShape(pts, [])) {
    const [a, b, c] = t.map((i) => P[i]);
    k.tri([a[0], a[1], rh], [b[0], b[1], rh], [c[0], c[1], rh], [...a, ...b, ...c]);
  }
  if (S.plant) {
    const a = S.plant;
    k.ink(S.color, K.STUCCO);
    k.shade(0.8);
    k.box(S.cx - a, S.cx + a, S.cy - a * 0.7, S.cy + a * 0.7, rh, H + 3.2);
  } // lift and plant room
}
