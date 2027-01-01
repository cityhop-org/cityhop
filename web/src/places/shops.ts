// Small buildings with a glass front: petrol station store, fast food, bank. And the supermarket, a big box with a tall entrance.
import type { PlaceBuilding, Sign } from '../formats.ts';
import type { Point } from '../types.ts';
import type * as T from '../../vendor/three.module.min.js';
import type { Kit, Opening, Plane } from '../buildings/kit.ts';
import type { PlacedSign, PlaceSite, Shell } from './common.ts';
import * as block from '../buildings/block.ts';
import {
  K,
  WHITE,
  CONCRETE,
  DARK,
  STEEL,
  FRAME,
  BRICKS,
  PALE,
  rgb,
  rng,
  plane,
  at,
  board,
  wallQuad,
  opening,
  shell,
  letter,
  roadSign,
  drawRoadSign,
} from './common.ts';

export interface Shop extends block.Block {
  type: string;
  name: string;
  accent: string;
  front: block.Edge;
  portico?: block.Edge;
  lane?: { W: Plane; l: number; bank: boolean };
  portal?: { W: Plane; s: number; w: number; top: number };
  board?: PlacedSign;
}

// The names on it: those of its tenants, or else its own.
function namesOf(e: PlaceBuilding): Sign[] {
  if (e[6].length) return e[6];
  return e[5] ? [[0, 0, e[5], '']] : [];
}
const ink = (S: Shop) => (S.type === 'fast_food' ? '#f4f1e8' : S.accent);
// The walls and the band over the windows, for each kind of shop.
function dress(S: Shop, r: () => number) {
  if (S.type === 'bank') {
    S.color = BRICKS[(r() * 4) | 0];
    S.kind = K.BRICK;
    S.band = WHITE;
  }
  if (S.type === 'store') {
    S.color = PALE[(r() * 4) | 0];
    S.kind = K.STUCCO;
    S.band = WHITE;
  }
  if (S.type === 'fast_food') {
    S.color = r() < 0.5 ? BRICKS[(r() * 4) | 0] : PALE[(r() * 4) | 0];
    S.kind = r() < 0.5 ? K.BRICK : K.STUCCO;
    S.band = rgb(S.accent);
  }
  for (const g of S.signs) g.color = ink(S);
}
// One glass front, not one on every side near a road.
function closeOthers(S: Shop) {
  for (const x of S.edges)
    if (x.front && x !== S.front) {
      x.front = false;
      x.ops = [];
      S.signs = S.signs.filter((g) => g.W !== x.W);
    }
}
// A bank has plain windows in place of shop windows, and a porch where it is high enough.
function bankFront(S: Shop) {
  for (const o of S.front.ops) {
    if (o.t !== 'shop' || o.style) continue;
    const m = (o.s0 + o.s1) / 2;
    o.t = 'window';
    o.s0 = m - 0.7;
    o.s1 = m + 0.7;
    o.h0 = 0.9;
    o.h1 = Math.min(2.7, S.H - 1.4);
    o.style = 1;
    o.trim = WHITE;
  }
  if (S.H > 3.6) S.portico = S.front;
}
// Plain windows on the walls that have no shop front. A fast food place keeps its back, the kitchen, closed.
function plainWindows(S: Shop, r: () => number) {
  const bank = S.type === 'bank',
    rear = S.edges.reduce((a, b) => (b.face * b.l < a.face * a.l ? b : a));
  for (const x of S.edges) {
    if (x.ops.length || x.l <= 5 || (S.type === 'fast_food' && x === rear)) continue;
    const m = Math.floor(x.l / 3.6),
      w = x.l / m;
    for (let i = 0; i < m; i++)
      x.ops.push({
        t: 'window',
        s0: (i + 0.5) * w - 0.75,
        s1: (i + 0.5) * w + 0.75,
        h0: 0.9,
        h1: Math.min(2.7, S.H - 1.4),
        style: bank ? 1 : 0,
        lit: (r() * 255) | 0,
        trim: bank ? WHITE : FRAME,
      });
  }
}
// The name over the front if no sign hangs there, then all signs where this kind of shop has them: on a sloped band, or on the beam of a porch.
function placeSigns(S: Shop) {
  const main = S.front;
  if (S.name && !S.signs.some((g) => g.W === main.W))
    letter(S, main.W, main.l / 2, Math.min(S.H - 0.45, S.glassTop + 0.8), S.name, 0.72, main.l - 1, ink(S));
  if (S.type === 'fast_food')
    for (const g of S.signs) {
      const p = at(g.W, 0, 0, 0.52);
      g.at = g.W;
      g.W = { ...g.W, x: p[0], y: p[1] };
      g.z = S.z + S.H - 0.12;
    }
  if (S.portico)
    for (const g of S.signs)
      if (g.W === main.W) {
        const p = at(g.W, 0, 0, 2.1);
        g.W = { ...g.W, x: p[0], y: p[1] };
        g.s = main.l / 2;
        g.w = Math.min(6.4, main.l * 0.55);
        g.h = 0.42;
        g.z = S.z + Math.min(S.H - 0.5, 3.6) + 0.25;
      }
}

// A spot as the only road there is, for what has to look at it.
const streetAt = ({ x, y }: { x: number; y: number }): Pick<PlaceSite, 'aisles' | 'streets'> => ({
  aisles: [],
  streets: [{ x, y, dx: 0, dy: 0, l2: 1, w: 0 }],
});
// How good a front an edge makes: long, and facing the road.
const seenWell = (e: block.Edge) => (e.face + 1.2) * Math.min(e.l, 18);
function addLowSign(S: Shop, tile: PlaceSite) {
  if (!S.name) return;
  const w = Math.min(4, Math.max(2.6, S.name.length * 0.4));
  roadSign(S, tile, { w, bottom: 1.1, top: 2.6, low: true, color: S.accent });
}

export function plan(P: Point[], e: PlaceBuilding, n: number, tile: PlaceSite): Shop | null {
  const type = e[4],
    // A station's store looks at its pumps, everything else at the street.
    pumps = type === 'store' && tile.canopy(P),
    look = pumps ? streetAt(pumps) : null;
  const base = block.plan(P, [e[0], 3, e[2], 0, namesOf(e)], n, { ...tile, ...look, letters: true }),
    q = shell(P, e, n, tile, pumps);
  if (!base || !q) return null;
  const r = rng(q.seed),
    main = base.edges.reduce((a, b) => (seenWell(b) > seenWell(a) ? b : a)),
    S: Shop = { ...base, type, name: e[5], accent: pumps ? pumps.accent : q.accent, front: main };
  dress(S, r);
  if (type === 'market') return market(S, e[6].length);
  if (type !== 'fast_food') closeOthers(S);
  if (type === 'store') secondFront(S, shell(P, e, n, tile), main);
  for (const x of S.edges) for (const o of x.ops) o.awning = null;
  if (type === 'bank') bankFront(S);
  if (type !== 'store') plainWindows(S, r);
  placeSigns(S);
  if (e[7]) driveThrough(S, main, tile, n);
  if (type === 'fast_food') addLowSign(S, tile);
  return S;
}

// A store whose pumps are behind it still shows windows and its name to the street.
function secondFront(S: Shop, street: Shell | null, main: block.Edge) {
  if (!street) return;
  const i = street.edges.indexOf(street.front),
    e = S.edges[i];
  if (e === main || street.front.face < 0.6 || e.l < 7) return;
  const n = Math.round(e.l / 3.8),
    w = e.l / n;
  e.front = true;
  for (let j = 0; j < n; j++)
    e.ops.push({
      t: 'shop',
      s0: j * w + 0.5,
      s1: (j + 1) * w - 0.5,
      h0: 0.9,
      h1: S.glassTop,
      color: FRAME,
      trim: FRAME,
      style: 0,
      lit: (j * 53) % 255,
    });
  letter(S, e.W, e.l / 2, Math.min(S.H - 0.45, S.glassTop + 0.8), S.name, 0.72, e.l - 1, S.accent);
}

// A lane along one side wall, with a pay window, and a menu board (food) or a roof over the lanes (bank).
function driveThrough(S: Shop, main: block.Edge, tile: PlaceSite, n: number) {
  const bank = S.type === 'bank',
    reach = bank ? 8.5 : 5.2;
  const sides = S.edges
    .filter((x) => x !== main && x.l > 6 && Math.abs(x.W.dx * main.W.dx + x.W.dy * main.W.dy) < 0.5)
    .concat(S.edges.filter((x) => x !== main && x.l > 6))
    .sort(() => 0);
  for (const x of sides) {
    const spot = (s: number, out: number): Point => {
        const p = at(x.W, s, 0, out);
        return [p[0], p[1]];
      },
      c = spot(0, reach),
      d = spot(x.l, reach);
    if (tile.blocked(spot(0, 1.2), c, n) || tile.blocked(c, d, n)) continue;
    const lane = (out: number) => [spot(-5, out), spot(x.l + 5, out)];
    if (bank) tile.drives.push([lane(4.2), 7.4]);
    else tile.drives.push([lane(2.6), 3.6]);
    x.ops = [
      { t: 'window', s0: x.l * 0.62 - 0.7, s1: x.l * 0.62 + 0.7, h0: 1, h1: 2.3, style: 0, lit: 0, trim: WHITE },
    ];
    x.front = false;
    S.signs = S.signs.filter((g) => (g.at ?? g.W) !== x.W);
    S.lane = { W: x.W, l: x.l, bank };
    S.reach += reach;
    return;
  }
}

function market(S: Shop, tenants: number) {
  const g = S.signs.find((s) => s.name === S.name) ?? S.signs.at(0),
    best = S.edges.reduce((a, b) => (b.face * Math.min(b.l, 40) > a.face * Math.min(a.l, 40) ? b : a)),
    own = g && S.edges.find((x) => x.W === g.W),
    e = own && own.l > 18 ? own : best;
  const w = Math.min(16, e.l * 0.6),
    s = Math.min(e.l - w / 2, Math.max(w / 2, e === own && g ? g.s : e.l / 2)),
    top = Math.max(S.H + 1.6, 8.2);
  if (tenants < 2)
    for (const x of S.edges) {
      x.ops = [];
      x.front = false;
    } // one big shop: blank walls round a glass entrance
  e.ops = e.ops.filter((o) => o.s1 < s - w / 2 || o.s0 > s + w / 2);
  S.signs = S.signs.filter((x) => x !== g && (x.W !== e.W || Math.abs(x.s - s) > (w + x.w) / 2));
  S.front = e;
  S.portal = { W: e.W, s, w, top };
  S.reach += 2;
  if (S.name)
    S.signs.push({
      W: { ...e.W, x: at(e.W, 0, 0, 1.5)[0], y: at(e.W, 0, 0, 1.5)[1] },
      s,
      w: w - 1.4,
      h: 1.7,
      z: S.z + top - 1.7,
      name: S.name,
      color: S.accent,
    });
  return S;
}

export function draw(k: Kit, S: Shop, near: boolean) {
  block.draw(k, S, near);
  k.frame(0, 0, S.z, 1, 0);
  const ac = rgb(S.accent),
    { H } = S;
  if (S.type === 'store') {
    k.ink(ac, K.GLOW, 60);
    for (const e of S.edges) board(k, e.W, 0, e.l, H - 0.42, H - 0.14, 0.21);
  }
  if (S.type === 'fast_food')
    for (const e of S.edges) {
      // a sloped band round the top, the shape people know
      const W = e.W,
        a = H - 0.75,
        b = H + 0.55;
      k.ink(ac, K.SHINGLE);
      k.quad(at(W, -0.35, a, 0.6), at(W, e.l + 0.35, a, 0.6), at(W, e.l, b, 0.05), at(W, 0, b, 0.05), 0, 0, e.l, 1.4);
      k.ink(WHITE, K.GLOW, 60);
      wallQuad(k, W, -0.35, e.l + 0.35, a - 0.16, a, 0.6);
      k.ink(WHITE);
      k.shade(0.6);
      k.quad(
        at(W, 0, a - 0.16, 0),
        at(W, e.l, a - 0.16, 0),
        at(W, e.l + 0.35, a - 0.16, 0.6),
        at(W, -0.35, a - 0.16, 0.6),
      );
      k.shade(1);
    }
  if (S.portico) {
    // four white columns and a gable over the door
    const { W, l } = S.portico,
      m = l / 2,
      w = Math.min(7, l * 0.6),
      h = Math.min(H - 0.5, 3.6);
    k.ink(WHITE);
    for (let i = 0; i < 4; i++) {
      const s = m - w / 2 + 0.25 + (i * (w - 0.5)) / 3;
      board(k, W, s - 0.17, s + 0.17, S.low, h, 2.1, 1.76);
    }
    board(k, W, m - w / 2 - 0.1, m + w / 2 + 0.1, h, h + 0.5, 2.25, 0.01);
    const p = (d: number) => at(W, m, h + 0.5 + w * 0.24, d),
      c = (s: number, d: number) => at(W, s, h + 0.5, d),
      a = m - w / 2 - 0.2,
      b = m + w / 2 + 0.2;
    k.tri(c(a, 2.2), c(b, 2.2), p(2.2));
    k.ink(rgb('#6d6a64'), K.SHINGLE);
    k.quad(c(a, 2.35), c(a, 0), p(0), p(2.35), 0, 0, 2.3, w * 0.55);
    k.quad(c(b, 0), c(b, 2.35), p(2.35), p(0), 0, 0, 2.3, w * 0.55);
  }
  if (S.lane) lane(k, S, S.lane, ac);
  if (S.portal) portal(k, S, S.portal, ac);
  drawRoadSign(k, S);
}

function lane(k: Kit, S: Shop, { W, l, bank }: NonNullable<Shop['lane']>, ac: T.Color) {
  const m = l * 0.62;
  if (bank) {
    const h = Math.min(S.H - 0.7, 3.5),
      a = Math.max(0, m - 3.6),
      b = Math.min(l, m + 3.6);
    k.ink(WHITE);
    board(k, W, a, b, h, h + 0.75, 8.2, 0.02);
    k.ink(WHITE, K.GLOW, 140);
    k.quad(
      at(W, a + 0.3, h - 0.02, 0.3),
      at(W, a + 0.3, h - 0.02, 7.9),
      at(W, b - 0.3, h - 0.02, 7.9),
      at(W, b - 0.3, h - 0.02, 0.3),
    );
    for (const d of [4.1, 7.7]) {
      k.ink(CONCRETE, K.STONE);
      board(k, W, a + 0.3, b - 0.3, S.low, 0.22, d + 0.45, d - 0.45);
      k.ink(BRICKS[1], K.BRICK);
      for (const s of [a + 0.8, b - 0.8]) board(k, W, s - 0.3, s + 0.3, 0.2, h, d + 0.3, d - 0.3);
      k.ink(STEEL);
      board(k, W, m - 0.35, m + 0.35, 0.2, 1.6, d + 0.25, d - 0.25);
    }
    return;
  }
  k.ink(ac);
  board(k, W, m - 1.2, m + 1.2, 2.65, 2.9, 1.1); // shade over the pay window
  const s = Math.max(1.5, l * 0.18); // menu board on the far side of the lane, facing the driver
  k.ink(STEEL);
  for (const q of [s - 0.9, s + 0.9]) board(k, W, q - 0.06, q + 0.06, S.low, 1, 5.05, 4.93);
  k.ink(DARK);
  board(k, W, s - 1.45, s + 1.45, 0.9, 2.55, 5.15, 4.86);
  const v = at(W, s + 1.45, 0, 4.85),
    V = plane(v[0], v[1], -W.dx, -W.dy),
    tint = ['#e6d9b8', '#c9a27a', '#b9c7a4', '#d8b7a0'];
  k.ink(WHITE, K.GLOW, 170);
  wallQuad(k, V, 0.1, 2.8, 1, 2.45, 0.01);
  for (let c = 0; c < 3; c++) {
    k.ink(ac);
    wallQuad(k, V, 0.2 + c * 0.88, 0.95 + c * 0.88, 2.2, 2.38, 0.02);
    for (let i = 0; i < 4; i++) {
      k.ink(rgb(tint[(c + i) % 4]), K.GLOW, 120);
      wallQuad(k, V, 0.2 + c * 0.88, 0.42 + c * 0.88, 1.08 + i * 0.28, 1.28 + i * 0.28, 0.02);
      k.ink(FRAME);
      wallQuad(k, V, 0.5 + c * 0.88, 0.95 + c * 0.88, 1.15 + i * 0.28, 1.2 + i * 0.28, 0.02);
    }
  }
  k.ink(FRAME);
  board(k, W, s + 2, s + 2.25, S.low, 1.3, 4.9, 4.7);
}

function portal(k: Kit, S: Shop, { W, s, w, top }: NonNullable<Shop['portal']>, ac: T.Color) {
  const a = s - w / 2,
    b = s + w / 2,
    D = 1.45,
    F = { ...W, x: at(W, 0, 0, D)[0], y: at(W, 0, 0, D)[1] };
  const ops: Opening[] = [];
  const n = Math.max(2, Math.round((w - 3) / 2.6)),
    step = (w - 3) / n;
  for (let i = 0; i < n; i++)
    ops.push({
      t: 'shop',
      s0: a + 1.5 + i * step + 0.06,
      s1: a + 1.5 + (i + 1) * step - 0.06,
      h0: 0.03,
      h1: Math.min(4.6, top - 3),
      color: FRAME,
      trim: FRAME,
      style: Math.abs(i - (n - 1) / 2) < 1 ? 1 : 0,
      lit: 40 + i * 31,
    });
  k.ink(PALE[0], K.STUCCO); // two side walls, a back above the roof, and the front with its doors
  wallQuad(k, F, a, a + 1.5, S.low, top, 0);
  wallQuad(k, F, b - 1.5, b, S.low, top, 0);
  wallQuad(k, F, a + 1.5, b - 1.5, ops[0].h1, top, 0);
  for (const q of [a, b])
    k.quad(at(W, q, S.low, 0), at(W, q, S.low, D), at(W, q, top, D), at(W, q, top, 0), 0, 0, D, top);
  k.quad(at(W, b, S.H - 1, 0), at(W, a, S.H - 1, 0), at(W, a, top, 0), at(W, b, top, 0), 0, 0, w, 3);
  k.quad(at(W, a, top, D), at(W, b, top, D), at(W, b, top, 0), at(W, a, top, 0));
  k.ink(FRAME);
  wallQuad(k, F, a + 1.5, b - 1.5, S.low, ops[0].h1, -0.05);
  for (const o of ops) opening(k, F, o, false);
  k.ink(ac);
  board(k, F, a + 1.2, b - 1.2, ops[0].h1 + 0.05, ops[0].h1 + 0.4, 1.5);
  board(k, F, a - 0.1, b + 0.1, top - 0.35, top + 0.1, 0.12);
}
