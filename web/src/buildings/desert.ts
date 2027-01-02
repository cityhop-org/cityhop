// What is only needed in deserts and casino cities: palms, walls of blocks around the yards, and the light of the hotels. Loaded by need() in
// region.ts, in the page and in the worker, so that nobody else waits for it.
import type { Building } from '../formats.ts';
import type { Point, Site } from '../types.ts';
import type { Around, Spot } from '../planting.ts';
import type { Planned } from '../tile-shape.ts';
import type { Block } from './block.ts';
import type { Kit } from './kit.ts';
import type * as T from '../../vendor/three.module.min.js';
import { K } from '../materials.ts';
import { dice, pieces, row } from '../planting.ts';
import { freeFor, insideAny } from '../real-trees.ts';
import { area } from './footprint.ts';
import { rgb, rng, wallQuad } from './kit.ts';
import { done, limb, start } from './trees.ts';
export { finishOf } from './finish.ts';
// A palm: a thin trunk, old leaves hanging below the top, and fronds that rise and then bend down. near: with each frond in three pieces.
export function palm(near: boolean) {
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
  return done(G);
}
let made: [near: T.BufferGeometry, mid: T.BufferGeometry, far: T.BufferGeometry] | null = null;
export const palms = () => (made ??= [palm(true), palm(false), palm(false)]);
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
// A line of light along the top of the walls, a wider one on a tower, and up its corners.
export function drawGlow(k: Kit, S: Block, glow: T.Color) {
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
