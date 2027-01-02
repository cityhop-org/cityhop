// Flat-roofed buildings on their real outline: offices and flats (kind 0), and shops (kind 3).
// Any of them may carry signs: [x, y, name, category] in tile metres.
import type { Sign } from '../formats.ts';
import type { Point, Site, Vec3 } from '../types.ts';
import * as T from '../../vendor/three.module.min.js';
import { K, paved } from '../materials.ts';
import { officeBays } from './bays.ts';
import { counterclockwise, footing, inside, nearest } from './footprint.ts';
import { finishOf } from './finish.ts';
import type { Facts } from './finish.ts';
import { here } from './region.ts';
import { rgb, rng, plane, at, wall, wallQuad, board, opening } from './kit.ts';
import type { Kit, Opening, Paint, Plane } from './kit.ts';
import { BOARD, boardWidth } from './signs.ts';
import type { SignBoard } from './signs.ts';
import { typeOf } from '../place-types.ts';

type Look = Pick<Facts, 'colour' | 'glass' | 'hotel'>;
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
  floors: number;
  style: number;
  glow: T.Color | null; // the light along its edges at night
  screen: T.Color | null;
}
// What it looks at around it. letters: plain letters for signs, no boards.
export interface Around extends Pick<Site, 'ground' | 'aisles' | 'streets' | 'lanes' | 'levels' | 'looks'> {
  letters?: boolean;
}

// What the walls are made of: glass for towers, brick or plaster for shops, and for the rest what is usual around here. Where the map knows
// more, and for the hotels of a casino city, finish.ts has the last word.
function walling(S: Pick<Block, 'shop' | 'tower'>, r: () => number, k: number): Paint {
  const plaster = (here?.stucco ?? 0) > 0.5;
  if (S.tower) return [GLASS[(r() * GLASS.length) | 0], K.OFFICE];
  if (S.shop) return SHOPWALL[plaster ? 1 + 2 * ((r() * 3) | 0) : (r() * SHOPWALL.length) | 0];
  if (plaster) return [PALEWALL[k % 5], K.OFFICE];
  return [paved.value ? CITY[k % 8] : WALL[k % 4], K.OFFICE];
}
// The same with what the map says about this very building.
function dressed(S: Pick<Block, 'shop' | 'tower'>, r: () => number, key: number, height: number, known?: Look) {
  const [color, skin] = walling(S, r, key);
  if (S.shop || !known) return { color, skin, style: S.tower ? 1 : 0, glow: null, screen: null };
  const { wall, kind, style, glow, screen } = finishOf({ seed: (key * 0.618) % 1, height, ...known });
  return { color: wall, skin: kind, style, glow, screen };
}
// How straight the middle m of wall i looks at a road: 1 is straight at it, more is at the car park of a shop.
function facing(W: Plane, m: Vec3, i: number, shop: boolean, tile: Around) {
  const lot = shop && nearest(tile.aisles, m[0], m[1], 40),
    near = lot || nearest(tile.streets, m[0], m[1], 260) || nearest(tile.lanes, m[0], m[1], 80);
  if (near) return ((W.dy * (near.x - m[0]) - W.dx * (near.y - m[1])) / (near.d || 1)) * (lot ? 1.3 : 1);
  return i ? 0 : 1;
}
function edgesOf(P: Point[], shop: boolean, tile: Around, r: () => number) {
  // A courtyard is joined to the outer wall by a cut, walked in and back out. There is no wall on it.
  const way = (a: Point, b: Point) => a.join() + ' ' + b.join(),
    walked = new Set(P.map((q, i) => way(q, P[(i + 1) % P.length]))),
    edges: Edge[] = [];
  P.forEach((q, i) => {
    const e = P[(i + 1) % P.length],
      l = Math.hypot(e[0] - q[0], e[1] - q[1]);
    if (l < 0.05 || walked.has(way(e, q))) return;
    const W = plane(q[0], q[1], (e[0] - q[0]) / l, (e[1] - q[1]) / l),
      face = facing(W, at(W, l / 2, 0), i, shop, tile);
    edges.push({ W, l, face, ops: [], front: false, seed: (r() * 255) | 0 });
  });
  return edges;
}
function chooseFronts(edges: Edge[]) {
  const good = edges.filter((e) => e.l > 4),
    best = Math.max(...good.map((e) => e.face), -1);
  for (const e of good) e.front = e.face > 0.45 || e.face === best;
}
// Shop windows and doors along a front wall, some under an awning, and windows above them where there is room.
function shopWindows(S: Block, e: Edge, awning: T.Color | null, r: () => number) {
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
      h1: S.glassTop,
      color: FRAME,
      trim: FRAME,
      style: door ? 1 : 0,
      lit: (r() * 255) | 0,
      awning: awning && r() < 0.6 ? awning : null,
    });
    if (S.H > 7.2 && w > 2.6)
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
// Puts a sign on the closest front wall.
function hang([x, y, name, cat]: Sign, fronts: Edge[]) {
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
// Pushes the signs along a wall apart until none overlap, and adds them to the building. boards: as boards, or else as plain letters.
function spread(S: Block, e: Edge, signs: NonNullable<Edge['signs']>, boards: boolean) {
  const A = signs.sort((a, b) => a.s - b.s),
    room = e.l / A.length,
    need = A.reduce((t, g) => t + boardWidth(g.name), 0),
    tight = Math.min(1, (e.l - 0.3 * (A.length + 1)) / need),
    letters = S.shop ? 0.72 : 1,
    h = boards ? BOARD : letters;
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
        z: S.z + (S.shop ? Math.min(S.H - 0.45, S.glassTop + 0.8) : Math.min(S.H - 0.8, 4.3)),
        name: g.name,
        board: boards && typeOf(g.cat || 'shop'),
        color: INK[hash(g.name) % INK.length],
      });
}
function putUpSigns(S: Block, signs: Sign[], fronts: Edge[], boards: boolean) {
  if (!fronts.length) return;
  for (const g of signs) if (g[2]) hang(g, fronts);
  for (const e of fronts) if (e.signs) spread(S, e, e.signs, boards);
}
const CORNERS_AND_MIDDLE = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
  [0, 0],
];

export function plan(
  outline: Point[],
  [ht, kind, roofRgb, , signs = []]: [height: number, kind: number, colour: number, shape: unknown, signs?: Sign[]],
  n: number,
  tile: Around,
): Block | null {
  if (outline.length < 3) return null;
  const P = counterclockwise(outline),
    { lo, hi, cx, cy } = footing(P, tile.ground),
    H = ht / 10,
    z = (lo + hi) / 2,
    r = rng(n * 331 + Math.round(cx * 5 + cy)),
    shop = kind === 3,
    reach = Math.max(...P.map((q) => Math.hypot(q[0] - cx, q[1] - cy))),
    band = BAND[(r() * 3) | 0],
    tower = !shop && H > 24,
    key = (roofRgb + n * 7) % 997,
    { color, skin, style, glow, screen } = dressed({ shop, tower }, r, key, H, tile.looks?.get(n)),
    awn = AWNING[(r() * 4) | 0],
    awning = r() < 0.55 ? awn : null,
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
    edges: edgesOf(P, shop, tile, r),
    signs: [],
    reach,
    cx,
    cy,
    band,
    color,
    kind: skin,
    glassTop: H > 4.4 ? 3 : Math.max(2.2, H - 1.5),
    style,
    glow,
    screen,
    floors: tile.levels?.get(n) ?? Math.max(1, Math.floor(H / 3.8 + 0.3)),
    // Lift and plant room on tall roofs, where there is roof below all of it: the middle of a stadium is its field.
    plant: H > 16 && CORNERS_AND_MIDDLE.every(([u, v]) => inside(P, cx + u * a, cy + v * a * 0.7)) ? a : 0,
  };
  if (shop || signs.length) chooseFronts(S.edges);
  const fronts = S.edges.filter((e) => e.front);
  if (shop) for (const e of fronts) shopWindows(S, e, awning, r);
  putUpSigns(S, signs, fronts, !tile.letters);
  return S;
}

// A sloped cloth over a shop window, from s0 to s1, with its front edge and both sides.
function drawAwning(k: Kit, W: Plane, { s0, s1 }: Hole, glassTop: number, color: T.Color) {
  const a = s0 - 0.1,
    b = s1 + 0.1,
    t = glassTop + 0.25;
  k.ink(color);
  k.quad(at(W, a, t - 0.75, 1.25), at(W, b, t - 0.75, 1.25), at(W, b, t, 0.05), at(W, a, t, 0.05));
  k.shade(0.8);
  k.quad(at(W, a, t - 0.98, 1.25), at(W, b, t - 0.98, 1.25), at(W, b, t - 0.75, 1.25), at(W, a, t - 0.75, 1.25));
  for (const s of [a, b]) k.tri(at(W, s, t - 0.75, 1.25), at(W, s, t, 0.05), at(W, s, t - 0.75, 0.05));
}
function drawShopWall(k: Kit, S: Block, e: Edge, near: boolean) {
  const { W, l } = e;
  wall(k, W, 0, l, S.low, S.H, e.ops, (b) => b.ink(S.color, S.kind));
  for (const o of e.ops) opening(k, W, o, near);
  if (!e.front) return;
  k.ink(S.band, K.STUCCO);
  board(k, W, 0, l, S.glassTop + 0.3, Math.min(S.H - 0.12, S.glassTop + 1.35), 0.18);
  for (const o of e.ops) if (o.awning) drawAwning(k, W, o, S.glassTop, o.awning);
  if (!near) return;
  k.ink(STONE, K.STONE);
  for (const o of e.ops) if (o.t === 'shop' && o.h0 > 0.1) board(k, W, o.s0, o.s1, S.low, 0.42, 0.06);
}
// Bands between the floors of an office wall, every fourth one on a tower, and ribs between its windows.
function drawBands(k: Kit, S: Block, { W, l }: Edge, floors: number, cols: number) {
  const fh = S.H / floors;
  k.ink(S.color, K.STUCCO);
  for (let f = 0; f < floors; f++)
    if (!S.tower) board(k, W, 0, l, f * fh + fh * 0.86, f * fh + fh * (f + 1 < floors ? 1.2 : 1), 0.12);
    else if (f % 4 === 3) board(k, W, 0, l, f * fh + fh * 0.94, f * fh + fh, 0.1);
  if (l <= 6 || cols * floors >= 160) return;
  for (let c = 0; c <= cols; c += 2) {
    const s = Math.min(l - 0.12, Math.max(0.12, (c * l) / cols));
    board(k, W, s - 0.12, s + 0.12, 0, S.H, 0.16);
  }
}
function drawOfficeWall(k: Kit, S: Block, e: Edge, near: boolean) {
  const { W, l } = e,
    { H } = S,
    n = S.floors,
    fh = H / n,
    cols = officeBays(l);
  k.ink(S.color, K.STUCCO);
  wallQuad(k, W, 0, l, S.low, 0, 0);
  if (!cols) {
    wallQuad(k, W, 0, l, 0, H, 0);
    return;
  }
  for (let f = 0; f < n; f++) {
    k.ink(S.color, K.OFFICE, (e.seed + f * 37) & 255, 0, S.style);
    wallQuad(k, W, 0, l, f * fh, (f + 1) * fh, 0, 0, 0, cols, 1);
  }
  if (near) drawBands(k, S, e, n, cols);
  if (!e.signs) return;
  const h = Math.min(H - 0.8, 4.3);
  k.ink(S.band, K.STUCCO);
  board(k, W, 0, l, h - 0.75, h + 0.75, 0.18);
}

// A line of light along the top of the walls, a wider one on a tower, and up its corners.
function drawGlow(k: Kit, S: Block, glow: T.Color) {
  const high = S.tower ? Math.min(3.2, 0.8 + S.H * 0.018) : 0.55;
  k.ink(glow, K.NEON, 210, S.tower ? 1 : 0);
  for (const { W, l } of S.edges) {
    if (l < 2) continue;
    wallQuad(k, W, 0, l, S.H - 0.3 - high, S.H - 0.3, 0.2);
    if (S.screen && l > 24 && S.H > 6) {
      // A bright panel now and then, with nothing on it: what it says would be somebody's name.
      k.ink(S.screen, K.NEON, 190, 0);
      for (let s = 9; s + 11 < l; s += 38) wallQuad(k, W, s, s + 11, S.H * 0.42, S.H * 0.8, 0.22);
      k.ink(glow, K.NEON, 210, 0);
    }
    if (S.tower && l > 9) for (const s of [0, l - 0.7]) wallQuad(k, W, s, s + 0.7, S.H * 0.12, S.H - high, 0.2);
  }
}
export function draw(k: Kit, S: Block, near: boolean) {
  const { H, P } = S;
  k.frame(0, 0, S.z, 1, 0);
  for (const e of S.edges) {
    if (S.shop) drawShopWall(k, S, e, near);
    else drawOfficeWall(k, S, e, near);
    if (near && (S.shop ? e.front : officeBays(e.l))) {
      k.ink(COPING);
      board(k, e.W, -0.05, e.l + 0.05, H - 0.12, H + 0.05, 0.07, -0.25);
    }
  }
  if (S.glow) drawGlow(k, S, S.glow);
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
