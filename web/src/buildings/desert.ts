// What is only needed in deserts and casino cities: palms, walls of blocks around the yards, and the light of the hotels. Loaded by need() in
// region.ts, in the page and in the worker, so that nobody else waits for it.
import type { Building } from '../formats.ts';
import type { Ground, Point, Segment, Site, Vec3 } from '../types.ts';
import type { Around, Spot } from '../planting.ts';
import type { Planned } from '../tile-shape.ts';
import type { Block } from './block.ts';
import type { Plane } from './kit.ts';
import type * as T from '../../vendor/three.module.min.js';
import { K, LIT } from '../materials.ts';
import { dice, pieces, row } from '../planting.ts';
import { freeFor, insideAny } from '../real-trees.ts';
import { area } from './footprint.ts';
import { Kit, at, rgb, rng, wallQuad } from './kit.ts';
import { done, limb, start } from './trees.ts';
export { finishOf } from './finish.ts';
// A palm: a thin trunk, old leaves hanging below the top, and fronds that rise and then bend down. near: with each frond in three pieces.
export function palm(near: boolean, lit = false) {
  const G = start(),
    r = rng(3),
    LEAF = rgb('#6f8748'),
    DEAD = rgb('#9a7d55');
  limb(G, [0, 0, 0], [0.04, 0.93, 0.02], 0.11, 0.075, rgb('#8d7a64'), near ? 7 : 4);
  limb(G, [0.04, 0.8, 0.02], [0.04, 0.93, 0.02], 0.13, 0.21, DEAD, near ? 7 : 4);
  const fronds = near ? 26 : 11,
    bends = near ? [0, 0.38, 0.72, 1] : [0, 0.55, 1];
  for (let i = 0; i < fronds; i++) {
    const a = i * 2.39996 + r() * 0.3,
      up = near ? 1 - (i / fronds) * 1.5 : 0.7 - (i / fronds) * 1.1,
      c = Math.cos(a),
      s = Math.sin(a),
      wide = near ? 0.17 : 0.3,
      k = 0.75 + r() * 0.45,
      n = G.p.length / 3;
    bends.forEach((t, j) => {
      const out = t * (0.72 + 0.28 * (1 - Math.abs(up))),
        h = 0.93 + 0.1 * (up * t - t * t * (0.62 + 0.3 * up)),
        w = wide * Math.sin(0.35 + t * 2.5) * (j === bends.length - 1 ? 0.25 : 1);
      for (const side of [-1, 1]) {
        G.p.push(0.04 + c * out - s * w * side, h - Math.abs(w) * 0.05, 0.02 + s * out + c * w * side);
        G.n.push(c * 0.4, 0.9, s * 0.4);
        G.c.push(LEAF.r * k, LEAF.g * k, LEAF.b * k);
        G.u.push(0.02, 0.02);
      }
      if (j) G.i.push(n + j * 2 - 2, n + j * 2 - 1, n + j * 2, n + j * 2, n + j * 2 - 1, n + j * 2 + 1);
    });
  }
  if (lit) for (let i = 0; i < G.u.length; i += 2) G.u[i] = LIT;
  return done(G);
}
type Palms = [near: T.BufferGeometry, mid: T.BufferGeometry, far: T.BufferGeometry];
const made: { dark?: Palms; lit?: Palms } = {};
export const palms = (lit = false) =>
  (made[lit ? 'lit' : 'dark'] ??= [palm(true, lit), palm(false, lit), palm(false, lit)]);
// Walls of concrete blocks around the back yard of a house, as nearly every one in a desert town has. No map has them. Halfway to the next house,
// or a usual distance out, from a third of the way along its side to behind it. None stands on a street, a drive or in a building.
const PIECE = 4,
  CELL = 3; // metres: pieces this close, and as long as each other, are one wall that two neighbours share
export function blockWalls(out: Spot[], c: Around, specs: Planned[]) {
  const shapes = [...c.outlines, ...specs.map(row)].filter((P) => P !== null),
    solid = insideAny(shapes),
    free = freeFor(
      { ways: [...c.streets, ...c.lanes, ...pieces(c.drives), ...c.paths], shapes, bays: [], wet: null },
      0.22,
    ),
    there = new Map<string, Spot[]>();
  const stand = (x: number, y: number, turn: number, l: number, tint: number) => {
    const i = Math.floor(x / CELL),
      j = Math.floor(y / CELL);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const w of there.get(`${a}_${b}`) ?? [])
          if (Math.hypot(w[0] - x, w[1] - y) < PIECE * 0.6 && Math.abs(Math.sin(w[2] - turn)) < 0.4) return;
    for (const d of [-0.4, 0, 0.4]) if (!free(x + Math.cos(turn) * d * l, y + Math.sin(turn) * d * l)) return;
    const w: Spot = [x, y, turn, l, tint],
      k = `${i}_${j}`,
      here = there.get(k);
    out.push(w);
    if (here) here.push(w);
    else there.set(k, [w]);
  };
  for (const s of specs) around(s, solid, stand);
}
type Stand = (x: number, y: number, turn: number, length: number, tint: number) => void;
function around({ x, y, u, yard }: Planned, solid: (x: number, y: number) => boolean, stand: Stand) {
  if (x === undefined || y === undefined || !u || !yard) return;
  const { x0, x1, y0, y1 } = yard,
    world = (a: number, b: number): Point => [x + a * u[0] - b * u[1], y + a * u[1] + b * u[0]],
    mid = (y0 + y1) / 2,
    // How far the next building is that way, halved.
    room = (a: number, b: number, dx: number, dy: number, most: number) => {
      for (let d = 1.2; d < most * 2; d += 0.6)
        if (solid(...world(a + dx * d, b + dy * d))) return Math.max(0.6, d / 2);
      return most;
    },
    left = x0 - room(x0, mid, -1, 0, 2.2),
    right = x1 + room(x1, mid, 1, 0, 2.2),
    back = y1 + room((x0 + x1) / 2, y1, 0, 1, 7.5),
    front = y0 + (y1 - y0) * 0.35,
    tint = dice(x, y, 11),
    run = (a: Point, b: Point) => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]),
        n = Math.max(1, Math.round(l / PIECE)),
        turn = Math.atan2(u[1], u[0]) + Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        stand(...world(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), turn, l / n, tint);
      }
    };
  run([left, front], [left, back]);
  run([left, back], [right, back]);
  run([right, back], [right, front]);
  run([x0, front], [left, front]);
  run([x1, front], [right, front]);
}
const TALL = 300; // decimetres
// In a casino city the map often names one building of a hotel. What stands close to it and is a shop, tall or very wide belongs to it. That is a guess.
const BESIDE = 110, // metres
  WIDE = 4500; // square metres
export function resorts(looks: NonNullable<Site['looks']>, all: Building[], outlines: (Point[] | null)[]) {
  const middle = (P: Point[]): Point => [
      P.reduce((s, q) => s + q[0], 0) / P.length,
      P.reduce((s, q) => s + q[1], 0) / P.length,
    ],
    hotels = [...looks].flatMap(([n, l]) => {
      const P = outlines[n];
      return l.hotel && P?.length ? [middle(P)] : [];
    });
  outlines.forEach((P, n) => {
    const [high, kind] = all[n];
    if (!P?.length || looks.has(n) || kind === 1) return;
    if (kind !== 3 && high < TALL && Math.abs(area(P)) < WIDE) return;
    // To its closest corner: the halls of a casino reach far from the tower above them.
    if (hotels.some((h) => P.some((q) => Math.hypot(h[0] - q[0], h[1] - q[1]) < BESIDE)))
      looks.set(n, { glass: false, hotel: true });
  });
}
const RIB = rgb('#dcdedd'),
  LAMP = rgb('#ffe3b3'),
  WARM = rgb('#ffd9a0'),
  FRAME = rgb('#2c2622');
// A line of light along the top of the walls, a wider one on a tower, and up its corners. Where a wall looks at a street, people go in: a lit
// front with a roof over the sidewalk. No names and no pictures, for they would be somebody's.
export function drawGlow(k: Kit, S: Block, glow: T.Color, near: boolean) {
  const high = S.tower ? Math.min(3.2, 0.8 + S.H * 0.018) : 0.55;
  for (const { W, l, front } of S.edges) {
    if (l < 2) continue;
    k.ink(glow, K.NEON, 210, S.tower ? 1 : 0);
    wallQuad(k, W, 0, l, S.H - 0.3 - high, S.H - 0.3, 0.2);
    if (S.tower && l > 9) corners(k, S, W, l, high);
    if (S.screen && l > 24 && S.H > 9) screens(k, S.screen, W, l, S.H);
    if (front && !S.shop && l > 8 && S.H > 6) entrance(k, S, W, l, glow, near);
  }
}
function screens(k: Kit, c: T.Color, W: Plane, l: number, H: number) {
  k.ink(c, K.NEON, 190, 0);
  for (let s = 9; s + 11 < l; s += 38) wallQuad(k, W, s, s + 11, Math.max(6.6, H * 0.5), H * 0.84, 0.22);
}
function corners(k: Kit, S: Block, W: Plane, l: number, high: number) {
  for (const s of [0, l - 0.7]) wallQuad(k, W, s, s + 0.7, S.H * 0.12, S.H - high, 0.2);
}
function entrance(k: Kit, S: Block, W: Plane, l: number, glow: T.Color, near: boolean) {
  const n = Math.max(1, Math.round((l - 1) / 4.2)),
    w = (l - 1) / n,
    out = 3.2, // metres that the roof stands over the sidewalk
    other = S.screen ?? WARM;
  for (let i = 0; i < n; i++) {
    k.ink(FRAME, K.SHOP, (i * 53) % 90, 0, i % 3 === 1 ? 1 : 0);
    wallQuad(k, W, 0.5 + i * w + 0.12, 0.5 + (i + 1) * w - 0.12, 0.1, 3.7, 0.1, 0, 0, 1, 1);
  }
  // The underside is full of bulbs, and a line of light runs along the edge.
  k.ink(WARM, K.GLOW, 235, 0);
  k.quad(at(W, 0, 4.2, 0), at(W, 0, 4.2, out), at(W, l, 4.2, out), at(W, l, 4.2, 0));
  k.ink(glow, K.NEON, 230, 0);
  wallQuad(k, W, 0, l, 4.2, 4.75, out);
  k.ink(other, K.NEON, 215, 0);
  wallQuad(k, W, 0, l, 4.85, 5.1, out - 0.1);
  k.ink(S.color, K.STUCCO);
  k.quad(at(W, 0, 4.75, out), at(W, l, 4.75, out), at(W, l, 4.9, 0), at(W, 0, 4.9, 0));
  if (!near || S.H < 11) return;
  // Blades of light that stand out from the wall.
  for (let i = 0, s = 6; s < l - 4; s += 13, i++) {
    k.ink(i % 2 ? other : glow, K.NEON, 220, 0);
    const a = at(W, s, 0, 0.15),
      b = at(W, s, 0, 1.5),
      top = Math.min(S.H - 1, 11.5);
    k.quad([a[0], a[1], 5.6], [b[0], b[1], 5.6], [b[0], b[1], top], [a[0], a[1], top]);
  }
}

// Roofs over streets for feet, such as the one over Fremont Street. The map has the street and that it is covered. How wide and high is a guess from
// the room between the buildings: from one side to the other and a little higher than wide, which is what a laser scan shows there.
export interface Covers {
  geometry: T.BufferGeometry | null;
  floors: [path: Point[], width: number][];
  under: (x: number, y: number) => boolean; // what a scan takes for trees there is the roof
}
const USUAL = 26, // metres between the buildings where none can be seen
  ARC = 8;
const SHOW = ['#ff3d9a', '#a45bff', '#3fb6ff', '#36e0c0', '#ffb24d', '#ff5a3c'].map(rgb);
const wallAt = (hit: (far: number) => boolean) => {
  for (let d = 3; d < 30; d++) if (hit(d)) return d;
  return 0;
};
function gapAlong(P: Point[], solid: Site['solid']) {
  const found: number[] = [];
  for (let i = 0; i + 1 < P.length; i++) {
    const [x, y] = P[i],
      l = Math.hypot(P[i + 1][0] - x, P[i + 1][1] - y),
      ux = (P[i + 1][0] - x) / (l || 1),
      uy = (P[i + 1][1] - y) / (l || 1);
    for (let s = 4; s < l; s += 12)
      for (const side of [-1, 1]) {
        const far = wallAt((e) => solid(x + ux * s - uy * e * side, y + uy * s + ux * e * side));
        if (far) found.push(far * 2);
      }
  }
  found.sort((a, b) => a - b);
  return found[found.length >> 1] ?? USUAL;
}
export const isRoof = (b: Building) => b[1] === 4 && b[4] === 'roof';
export function covers(
  lines: Point[][],
  { entries, outlines, ground }: Pick<Site, 'entries' | 'outlines' | 'ground'>,
): Covers {
  const k = new Kit(2048),
    solid = insideAny(outlines.filter((P, n): P is Point[] => !!P && !isRoof(entries[n]))),
    floors: Covers['floors'] = [];
  for (const P of lines) {
    const gap = Math.max(9, gapAlong(P, solid)),
      wide = gap * 0.47,
      top = Math.max(5, Math.min(30, gap * 1.12)),
      foot = top * 0.7;
    floors.push([P, gap * 0.96]);
    let gone = 0;
    for (let i = 0; i + 1 < P.length; i++) gone = vault(k, P[i], P[i + 1], { wide, top, foot, gone }, ground);
  }
  const ways = pieces(floors);
  return {
    geometry: k.geometry(),
    floors,
    under: (x, y) =>
      ways.some((s) => {
        const f = Math.max(0, Math.min(1, ((x - s.x) * s.dx + (y - s.y) * s.dy) / s.l2));
        return Math.hypot(x - s.x - s.dx * f, y - s.y - s.dy * f) < s.w / 2;
      }),
  };
}
// One straight stretch of such a roof: an arc with pictures of light on its inside, ribs, and columns along both sides.
function vault(
  k: Kit,
  a: Point,
  b: Point,
  { wide, top, foot, gone }: { wide: number; top: number; foot: number; gone: number },
  ground: Ground,
) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l < 1) return gone;
  const n = Math.max(1, Math.round(l / 7)),
    ux = (b[0] - a[0]) / l,
    uy = (b[1] - a[1]) / l,
    z0 = ground(...a),
    z1 = ground(...b),
    spot = (s: number, o: number, h: number): Vec3 => [o, s, z0 + ((z1 - z0) * s) / l + h],
    arc = (j: number): [number, number] => {
      const t = (j / ARC) * 2 - 1;
      return [t * wide, foot + (top - foot) * (1 - t * t)];
    };
  k.frame(a[0], a[1], 0, uy, -ux); // x to the right of the way, y along it
  for (let i = 0; i < n; i++) {
    const s0 = (i * l) / n,
      s1 = ((i + 1) * l) / n,
      far = (gone + s0) / 46;
    for (let j = 0; j < ARC; j++) {
      const [o0, h0] = arc(j),
        [o1, h1] = arc(j + 1),
        show = SHOW[Math.floor(far + j * 0.34) % SHOW.length]
          .clone()
          .lerp(SHOW[Math.floor(far * 1.7 + 3) % SHOW.length], 0.35);
      k.ink(show, K.NEON, 120 + ((i * 7 + j * 11) % 5) * 22, 0);
      k.quad(spot(s0, o0, h0), spot(s1, o0, h0), spot(s1, o1, h1), spot(s0, o1, h1));
    }
    k.ink(RIB);
    for (let j = 0; j < ARC; j++) {
      const [o0, h0] = arc(j),
        [o1, h1] = arc(j + 1);
      k.quad(spot(s0, o0, h0 - 0.5), spot(s0, o1, h1 - 0.5), spot(s0, o1, h1 + 0.4), spot(s0, o0, h0 + 0.4));
    }
    if (i % 3 === 0)
      for (const side of [-1, 1]) {
        const o = side * (wide - 0.3);
        k.quad(spot(s0 - 0.35, o, 0), spot(s0 + 0.35, o, 0), spot(s0 + 0.35, o, foot), spot(s0 - 0.35, o, foot));
        k.quad(spot(s0, o - 0.35, 0), spot(s0, o + 0.35, 0), spot(s0, o + 0.35, foot), spot(s0, o - 0.35, foot));
      }
  }
  return gone + l;
}

// What lights the ground at night in a casino city: the lamps of the boulevards, the fronts of the hotels and shops, and a covered street. All of it
// lies in the one mesh of light that a square has, which is only drawn when it is dark.
const PER_LAMP = 12,
  ARM = 3.1; // metres from the post to the lamp, a little more for the taller ones
class Glow {
  declare pos: number[];
  declare col: number[];
  declare idx: number[];
  declare ground: Ground;
  constructor(pos: number[], col: number[], idx: number[], ground: Ground) {
    this.pos = pos;
    this.col = col;
    this.idx = idx;
    this.ground = ground;
  }
  dot(x: number, y: number, h: number, c: T.Color, v: number) {
    this.pos.push(x, h, -y);
    this.col.push(c.r * v, c.g * v, c.b * v);
    return this.pos.length / 3 - 1;
  }
  // Light that is strongest along a line and gone so many metres beside it, to the right of the way from a to b.
  // end: how much of it is left at both ends.
  spill(a: Point, b: Point, far: number, c: T.Color, v: number, end = 0) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]),
      n = Math.max(1, Math.ceil(l / 6)),
      ox = (b[1] - a[1]) / l,
      oy = -(b[0] - a[0]) / l,
      strong = [v, v * 0.4, 0];
    for (let i = 0; i <= n; i++) {
      const x = a[0] + ((b[0] - a[0]) * i) / n,
        y = a[1] + ((b[1] - a[1]) * i) / n,
        here = i === 0 || i === n ? end : 1;
      [0, 0.35, 1].forEach((r, j) => {
        const u = x + ox * far * r,
          w = y + oy * far * r,
          m = this.dot(u, w, this.ground(u, w) + 0.25, c, strong[j] * here);
        if (i && j) this.idx.push(m - 4, m - 3, m, m - 4, m, m - 1);
      });
    }
  }
  // A lamp of a boulevard: a round patch on the ground, and the lamp itself as two small squares across each other.
  lamp(x: number, y: number, h: number) {
    const mid = this.dot(x, y, this.ground(x, y) + 0.26, LAMP, 0.13),
      one = mid + 1,
      two = one + PER_LAMP;
    for (const [r, v] of [
      [8, 0.07],
      [22, 0],
    ])
      for (let j = 0; j < PER_LAMP; j++) {
        const a = (j / PER_LAMP) * 6.2832,
          u = x + Math.cos(a) * r,
          w = y + Math.sin(a) * r;
        this.dot(u, w, this.ground(u, w) + 0.26, LAMP, v);
      }
    for (let j = 0; j < PER_LAMP; j++) {
      const q = (j + 1) % PER_LAMP;
      this.idx.push(mid, one + j, one + q, one + j, two + j, two + q, one + j, two + q, one + q);
    }
    for (const [dx, dy] of [
      [0.55, 0],
      [0, 0.55],
    ]) {
      const m = this.dot(x - dx, y - dy, h - 0.2, LAMP, 2.4);
      this.dot(x + dx, y + dy, h - 0.2, LAMP, 2.4);
      this.dot(x + dx, y + dy, h + 0.2, LAMP, 2.4);
      this.dot(x - dx, y - dy, h + 0.2, LAMP, 2.4);
      this.idx.push(m, m + 1, m + 2, m, m + 2, m + 3);
    }
  }
}
export const nightLight =
  (specs: Planned[], lamps: Float32Array = new Float32Array(), roofs: Covers, ground: Ground) =>
  (pos: number[], col: number[], idx: number[]) => {
    const g = new Glow(pos, col, idx, ground);
    for (const { glow, edges = [], H = 0 } of specs)
      if (glow)
        for (const { W, l, front } of edges)
          if (front && l > 4) {
            const [a, b] = [at(W, 0, 0), at(W, l, 0)];
            g.spill([a[0], a[1]], [b[0], b[1]], Math.min(22, 11 + H * 0.12), glow.clone().lerp(WARM, 0.5), 0.17);
          }
    for (let i = 0; i < lamps.length; i += 6) {
      const [x, y, , t, size] = lamps.subarray(i, i + 5);
      if (size > 1) g.lamp(x - Math.cos(t) * ARM, y - Math.sin(t) * ARM, ground(x, y) + 9.95);
    }
    for (const [P, w] of roofs.floors)
      P.slice(1).forEach((b, i) => {
        if (Math.hypot(b[0] - P[i][0], b[1] - P[i][1]) < 1) return;
        const c = SHOW[1].clone().lerp(WARM, 0.5);
        g.spill(P[i], b, w * 0.62, c, 0.15, 1);
        g.spill(b, P[i], w * 0.62, c, 0.15, 1);
      });
  };
// Which palms have a lamp at their foot: those along the boulevards and before a hotel.
export function litTrees(specs: Planned[], big: Segment[]) {
  const fronts = specs.flatMap((s) => (s.glow && s.edges ? s.edges.filter((e) => e.front) : []));
  return (x: number, y: number) =>
    big.some((s) => {
      const f = Math.max(0, Math.min(1, ((x - s.x) * s.dx + (y - s.y) * s.dy) / s.l2));
      return Math.hypot(x - s.x - s.dx * f, y - s.y - s.dy * f) < s.w / 2 + 14;
    }) ||
    fronts.some(({ W, l }) => {
      const f = Math.max(0, Math.min(l, (x - W.x) * W.dx + (y - W.y) * W.dy));
      return Math.hypot(x - W.x - W.dx * f, y - W.y - W.dy * f) < 25;
    });
}
