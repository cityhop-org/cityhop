// Petrol station: pump roof, islands with pumps, price sign, paving. Also plain roofs on posts, without any of that.
import type { PlaceBuilding } from '../formats.ts';
import type * as T from '../../vendor/three.module.min.js';
import type { Point, Segment, Site } from '../types.ts';
import type { Kit } from '../buildings/kit.ts';
import type { Frame, MainRect, PlacedSign, PlaceSite, Shell } from './common.ts';
import type { Pool } from './index.ts';
import {
  K,
  plane,
  opening,
  WHITE,
  CONCRETE,
  DARK,
  STEEL,
  rgb,
  wallQuad,
  shell,
  mainRect,
  loc,
  flatRoof,
  post,
  letter,
  nearest,
  roadSign,
  drawRoadSign,
} from './common.ts';

const ROWS = ['Regular  - - -', 'Plus  - - -', 'Diesel  - - -']; // never a real price

// A post. lx and ly count from the middle of the roof, h is the ground below it.
interface Post {
  x: number;
  y: number;
  lx: number;
  ly: number;
  h: number;
}
export interface Canopy extends Shell {
  R: MainRect;
  pumps: boolean;
  deep: number;
  posts: Post[];
  islands: { x: number; len: number; h: number; pumps: number[] }[];
  booth?: { x: number; w: number; h: number };
  pool?: Pool;
  board?: PlacedSign;
}

function stand(S: Canopy, tile: Site, x: number, y: number) {
  const p = loc(S.R, x, y);
  S.posts.push({ x: p[0], y: p[1], lx: x, ly: y, h: tile.ground(p[0], p[1]) - S.z });
}
// Posts along both long sides, or in one row under a narrow roof.
function plainPosts(S: Canopy, tile: Site) {
  const { L, D } = S.R,
    m = Math.max(1, Math.round((L - 1.4) / 7));
  for (let i = 0; i <= m; i++)
    for (const s of D > 3 ? [-1, 1] : [0]) stand(S, tile, -L / 2 + 0.7 + (i * (L - 1.4)) / m, s * (D / 2 - 0.6));
}
function local(R: Frame, x: number, y: number): Point {
  return [(x - R.cx) * R.ux + (y - R.cy) * R.uy, (y - R.cy) * R.ux - (x - R.cx) * R.uy];
}
// Where lanes cross the middle line of the roof, along it.
function crossings(R: MainRect, lanes: Segment[]) {
  const cross: number[] = [];
  for (const l of lanes) {
    const a = local(R, l.x, l.y),
      b = local(R, l.x + l.dx, l.y + l.dy);
    if (a[1] * b[1] < 0 && Math.abs(a[1] - b[1]) > Math.abs(a[0] - b[0])) {
      const x = a[0] + ((b[0] - a[0]) * a[1]) / (a[1] - b[1]);
      if (Math.abs(x) < R.D / 2 + R.L / 2 && !cross.some((c) => Math.abs(c - x) < 4)) cross.push(x);
    }
  }
  return cross.sort((a, b) => a - b);
}
// Pump islands lie across the roof, between the lanes when the map has them.
function islandSpots(R: MainRect, lanes: Segment[]) {
  const cross = crossings(R, lanes),
    xs = cross.length > 2 ? cross.slice(1).map((x, i) => (x + cross[i]) / 2) : [];
  if (xs.length > 1) {
    const g = (cross[cross.length - 1] - cross[0]) / (cross.length - 1);
    return [xs[0] - g, ...xs, xs[xs.length - 1] + g].filter((x) => Math.abs(x) < R.L / 2 - 1.2);
  }
  const m = Math.max(1, Math.round((R.L - 2) / 8.5)),
    g = R.L / m;
  return Array.from({ length: m }, (_, i) => (i + 0.5) * g - R.L / 2);
}
const storeNearby = (R: MainRect, tile: Site) =>
  tile.entries.some(
    (b, i) =>
      b[1] === 4 && b[4] === 'store' && tile.outlines[i]?.some((q) => Math.hypot(q[0] - R.cx, q[1] - R.cy) < 50),
  );
function addIslands(S: Canopy, tile: Site) {
  const { R } = S,
    half = R.D / 2,
    xs = islandSpots(R, tile.lanes),
    len = Math.min(half - 1.1, 5.2),
    // No store on the map near this roof: a small booth takes the place of the middle pumps.
    booth = !storeNearby(R, tile) && xs.length > 1 ? xs[xs.length >> 1] : null;
  for (const x of xs) {
    const h = tile.ground(...loc(R, x, 0)) - S.z;
    if (x === booth) {
      const w = Math.min(half - 1.3, 3.4);
      S.booth = { x, w, h };
      for (const s of [-1, 1]) stand(S, tile, x, s * (w + 0.5));
      continue;
    }
    S.islands.push({ x, len, h, pumps: len > 3 ? [-len * 0.5, len * 0.5] : [0] });
    for (const s of len > 3 ? [-1, 1] : [1]) stand(S, tile, x, s * (len - 0.45));
  }
}
// Paving around the pumps, light on it, and the name on the roof and by the road.
function addForecourt(S: Canopy, tile: Site) {
  const { R } = S,
    m = 6.5,
    st = nearest(tile.streets, R.cx, R.cy, 90),
    room = st ? Math.max(2, Math.min(m, st.d - st.w / 2 - R.D / 2 - 1.5)) : m;
  tile.drives.push([[loc(R, -R.L / 2 - m, 0), loc(R, R.L / 2 + m, 0)], R.D + 2 * room]);
  S.pool = { R, L: R.L + 14, D: R.D + 14 };
  S.edges
    .filter((q) => q.l > 7)
    .sort((a, b) => b.l - a.l)
    .slice(0, 4)
    .forEach((q) => {
      letter(S, q.W, q.l / 2, S.H - 0.42, S.name, 0.74, q.l - 1, S.accent, -0.16);
    });
  roadSign(S, tile, { w: 2.7, bottom: 2.4, top: 5.7, color: S.accent, rows: ROWS });
}

export function plan(P: Point[], e: PlaceBuilding, n: number, tile: PlaceSite): Canopy | null {
  const base = shell(P, e, n, tile),
    R = mainRect(P);
  if (!base || !R) return null;
  const pumps = e[4] === 'canopy',
    S: Canopy = { ...base, z: base.hi, R, pumps, deep: pumps ? 0.95 : 0.45, posts: [], islands: [] };
  if (pumps) {
    addIslands(S, tile);
    addForecourt(S, tile);
  } else plainPosts(S, tile);
  return S;
}

// One side of a pump, s is -1 or 1: a dark panel and a screen, and close by the hoses.
function drawPumpSide(k: Kit, x: number, y: number, h: number, s: number, near: boolean) {
  const X = x + s * 0.31,
    q = (y0: number, y1: number, h0: number, h1: number) => {
      k.quad([X, y0 * s + y, h + h0], [X, y1 * s + y, h + h0], [X, y1 * s + y, h + h1], [X, y0 * s + y, h + h1]);
    };
  k.ink(DARK);
  q(-0.4, 0.4, 0.5, 0.95);
  k.ink(rgb('#a9c4c9'), K.GLOW, 120);
  q(-0.3, 0.3, 1.25, 1.55);
  if (!near) return;
  k.ink(DARK);
  for (const y0 of [-0.42, 0.3]) k.box(X - 0.05, X + 0.09, y + y0, y + y0 + 0.12, h + 0.75, h + 1.2);
  k.box(X - 0.02, X + 0.05, y + 0.56, y + 0.62, h + 0.45, h + 1.7);
}
function drawIsland(k: Kit, { x, len, h, pumps }: Canopy['islands'][0], accent: T.Color, near: boolean) {
  k.ink(CONCRETE, K.STONE);
  k.box(x - 0.65, x + 0.65, -len, len, h - 0.4, h + 0.3);
  for (const y of pumps) {
    k.ink(rgb('#d9d9d4'));
    k.box(x - 0.3, x + 0.3, y - 0.52, y + 0.52, h + 0.3, h + 1.75);
    k.ink(accent);
    k.box(x - 0.34, x + 0.34, y - 0.58, y + 0.58, h + 1.75, h + 2.1);
    for (const s of [-1, 1]) drawPumpSide(k, x, y, h, s, near);
  }
  if (!near) return;
  k.ink(rgb('#c9a43a'));
  for (const s of [-1, 1]) post(k, x, s * (len + 0.35), h - 0.3, h + 1, 0.09);
}
function drawBooth(k: Kit, { x, w, h }: NonNullable<Canopy['booth']>, accent: T.Color) {
  const a = 1.35,
    top = h + 2.9,
    n = Math.max(1, Math.round(w));
  k.ink(WHITE);
  k.box(x - a, x + a, -w, w, h - 0.4, top);
  k.ink(accent);
  k.box(x - a - 0.12, x + a + 0.12, -w - 0.12, w + 0.12, top - 0.35, top + 0.05);
  for (const s of [-1, 1]) {
    const W = plane(x + s * (a + 0.03), -s * w, 0, s);
    for (let i = 0; i < n; i++)
      opening(
        k,
        W,
        {
          t: 'shop',
          s0: (i * 2 * w) / n + 0.15,
          s1: ((i + 1) * 2 * w) / n - 0.15,
          h0: h + (i ? 0.8 : 0.05),
          h1: h + 2.35,
          color: DARK,
          trim: STEEL,
          style: 0,
          lit: 90 + i * 50,
        },
        false,
      );
  }
}
function drawLamps(k: Kit, R: MainRect, under: number) {
  const m = Math.max(2, Math.round(R.L / 5));
  k.ink(WHITE, K.GLOW, 255);
  for (let a = 0; a < m; a++)
    for (const s of [-1, 1]) {
      const x = ((a + 0.5) * R.L) / m - R.L / 2,
        y = s * R.D * 0.24;
      k.quad(
        [x - 0.45, y + 0.45, under - 0.03],
        [x + 0.45, y + 0.45, under - 0.03],
        [x + 0.45, y - 0.45, under - 0.03],
        [x - 0.45, y - 0.45, under - 0.03],
      );
    }
}
function drawRoof(k: Kit, S: Canopy, under: number, accent: T.Color) {
  const { H } = S;
  for (const { W, l } of S.edges) {
    k.ink(WHITE);
    wallQuad(k, W, 0, l, under, H, 0);
    if (!S.pumps) continue;
    k.ink(accent, K.GLOW, 70);
    wallQuad(k, W, 0, l, under, under + 0.24, 0.03);
    k.ink(accent);
    wallQuad(k, W, 0, l, H - 0.09, H, 0.03);
  }
  flatRoof(k, S.P, H - 0.08, rgb('#c9c7c0'));
  flatRoof(k, S.P, under, WHITE, K.GLOW, S.pumps ? 150 : 40);
}

export function draw(k: Kit, S: Canopy, near: boolean) {
  const { R } = S,
    under = S.H - S.deep,
    accent = rgb(S.accent);
  k.frame(0, 0, S.z, 1, 0);
  drawRoof(k, S, under, accent);
  k.frame(R.cx, R.cy, S.z, R.ux, R.uy);
  for (const p of S.posts) {
    k.ink(S.pumps ? WHITE : STEEL);
    post(k, p.lx, p.ly, p.h - 0.3, under, S.pumps ? 0.2 : 0.13);
    if (S.pumps) {
      k.ink(accent);
      post(k, p.lx, p.ly, p.h, p.h + 1.1, 0.23);
    }
  }
  for (const i of S.islands) drawIsland(k, i, accent, near);
  if (S.booth) drawBooth(k, S.booth, accent);
  if (S.pumps && near) drawLamps(k, R, under);
  drawRoadSign(k, S);
}
