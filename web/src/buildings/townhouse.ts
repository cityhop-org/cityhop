// A row of townhouses, garages at the back. Each home steps with the slope; the row shares one palette.
// Local frame: x runs along the row, the garage side is towards -y, height 0 is that home's ground floor.
import type * as T from '../../vendor/three.module.min.js';
import type { Building, Line } from '../formats.ts';
import type { Ground, Point, Site } from '../types.ts';
import { K } from '../materials.ts';
import { rgb, rng, plane, wall, wallQuad, board, opening, roof } from './kit.ts';
import type { Kit, Opening, Plane, Skin } from './kit.ts';

const PALETTES = [
  ['#8a5546', '#7a4d41', '#c9c2b2'],
  ['#7d5a4c', '#8d6654', '#b9b3a6'],
  ['#945e4e', '#7f5346', '#d3cdbf'],
  ['#6f4e43', '#865a4b', '#aeb0a8'],
].map((p) => p.map(rgb));
const DOORS = ['#2a2d30', '#54241f', '#2b3a48', '#4b3222'].map(rgb),
  TRIM = rgb('#ece9e1'),
  STONE = rgb('#a9a498'),
  SHRUB = ['#3f5a2a', '#4c6531', '#35502b'].map(rgb),
  MULCH = rgb('#4b3427'),
  GREY = rgb('#6d6b68');
const HOME = 7.5,
  PITCH = 0.62;

interface Home {
  x0: number;
  x1: number;
  x: number;
  z: number;
  back: number;
  low: number;
  brick: T.Color;
  door: T.Color;
  lit: number[];
  left: number;
}
export interface Row {
  x: number;
  y: number;
  u: Point;
  F: number;
  H: number;
  w: number;
  floors: number;
  homes: Home[];
  siding: T.Color;
  ground: Ground;
  roofC: T.Color;
  reach: number;
}

// Where a row stands and how it is split into homes: N of them, each w wide and 2 * F deep.
export function row(shape: Line) {
  const [cx10, cy10, L10, D10, an, sg] = shape,
    units = shape.at(6), // only when overrides.json says how many homes
    L = L10 / 10,
    F = D10 / 20,
    cx = cx10 / 10,
    cy = cy10 / 10,
    u: Point = [-Math.cos(an) * sg, -Math.sin(an) * sg],
    N = units ?? Math.max(2, Math.round(L / HOME));
  return {
    L,
    F,
    cx,
    cy,
    u,
    N,
    w: L / N,
    world: (x: number, y: number): Point => [cx + x * u[0] - y * u[1], cy + x * u[1] + y * u[0]],
  };
}

export function plan(
  [ht, , roofRgb, shape]: Building,
  n: number,
  tile: Pick<Site, 'ground' | 'drives' | 'lawns'>,
): Row {
  const { L, F, cx, cy, u, N, w, world } = row(shape),
    H = ht / 10,
    r = rng(n * 7919 + Math.round(cx * 3 + cy));
  const pal = PALETTES[(r() * PALETTES.length) | 0],
    start = r() < 0.5 ? 0 : 1,
    homes: Home[] = [],
    floors = Math.max(2, Math.min(5, Math.round(H / 2.95)));
  for (let i = 0; i < N; i++) {
    const x0 = -L / 2 + i * w,
      x = x0 + w / 2,
      z = tile.ground(...world(x, -F - 1)),
      back = tile.ground(...world(x, F + 1.6)) - z;
    homes.push({
      x0,
      x1: x0 + w,
      x,
      z,
      back,
      low: Math.min(back, 0, tile.ground(...world(x0, F)) - z, tile.ground(...world(x0 + w, F)) - z) - 0.5,
      brick: pal[(i + start) % 2],
      door: DOORS[(r() * 4) | 0],
      lit: Array.from({ length: 20 }, () => (r() * 255) | 0),
      left: i % 2,
    });
    tile.drives.push([[world(x, -F), world(x, -F - 5.5)], Math.min(5.3, w * 0.74)]);
  }
  tile.lawns.push(
    [world(-L / 2, -F - 2.7), world(L / 2, -F - 2.7), 5.4],
    [world(-L / 2, F + 2.6), world(L / 2, F + 2.6), 5.2],
  );
  return {
    x: cx,
    y: cy,
    u,
    F,
    H,
    w,
    floors,
    homes,
    siding: pal[2],
    ground: (x, y) => tile.ground(...world(x, y)),
    roofC: rgb(roofRgb).lerp(GREY, 0.6),
    reach: L / 2,
  };
}

// Everything the parts of one home need to draw themselves. G is its garage wall, D its street wall.
interface Spot {
  k: Kit;
  S: Row;
  q: Home;
  i: number;
  near: boolean;
  fl: number; // height of a floor
  ups: number[]; // the floors above the ground floor
  G: Plane;
  D: Plane;
  brick: Skin;
  bw: number; // half the width of the bay
  bay: Plane;
  ds: number; // where the front door is, along D
  sill: number;
}
const GARAGE = 2.45; // half the width of its door

// Garage side: brick around a two-car door, boards above, a shallow bay under its own gable.
function garageSide({ k, S, q, near, fl, ups, G, brick, bw, bay }: Spot) {
  const { F, H, w } = S,
    c = w / 2,
    side = (b: Kit) => b.ink(S.siding, K.SIDING),
    door: Opening = {
      t: 'garage',
      s0: c - GARAGE,
      s1: c + GARAGE,
      h0: 0,
      h1: 2.3,
      style: 1,
      color: TRIM,
      lit: 255,
      trim: TRIM,
    };
  wall(k, G, 0, w, -0.6, fl, [door], brick);
  wall(k, G, 0, c - bw, fl, H, [], side, true);
  wall(k, G, c + bw, w, fl, H, [], side, true);
  const wins = ups.flatMap((f) =>
    [-1, 1].map((e): Opening => ({
      t: 'window',
      s0: bw + e * bw * 0.48 - 0.55,
      s1: bw + e * bw * 0.48 + 0.55,
      h0: fl * f + 0.7,
      h1: fl * f + Math.min(2.3, fl - 0.4),
      lit: q.lit[f * 2 + (e > 0 ? 1 : 0)],
      style: 0,
      trim: TRIM,
    })),
  );
  wall(k, bay, 0, bw * 2, fl, H, wins, side);
  wall(k, plane(q.x - bw, -F, 0, -1), 0, 0.4, fl, H, [], side);
  wall(k, plane(q.x + bw, -F - 0.4, 0, 1), 0, 0.4, fl, H, [], side);
  k.ink(TRIM);
  k.shade(0.6);
  k.quad([q.x - bw, -F - 0.4, fl], [q.x + bw, -F - 0.4, fl], [q.x + bw, -F, fl], [q.x - bw, -F, fl]);
  k.shade(1);
  opening(k, G, door, near);
  for (const o of wins) opening(k, bay, o, near);
}
// Street side: all brick, door up a few steps. The window on the ground floor is wider than those above.
function streetSide({ k, S, q, near, fl, ups, D, brick, ds, sill }: Spot) {
  const { H, w } = S,
    front: Opening[] = [
      {
        t: 'door',
        s0: ds - 0.52,
        s1: ds + 0.52,
        h0: sill,
        h1: sill + 2.2,
        color: q.door,
        style: 0,
        lit: q.lit[0],
        trim: TRIM,
      },
    ],
    add = (f: number, s: number, half: number, low: number, style: number) => {
      front.push({
        t: 'window',
        s0: s - half,
        s1: s + half,
        h0: f * fl + low,
        h1: f * fl + Math.min(2.35, fl - 0.4),
        lit: q.lit[5 + f * 2 + (s > w / 2 ? 1 : 0)],
        style,
        trim: TRIM,
        lintel: q.brick,
      });
    };
  add(0, w - ds, 0.9, 0.95, 2);
  for (const f of ups) for (const s of [w * 0.24, w * 0.76]) add(f, s, 0.55, 0.65, 1);
  wall(k, D, 0, w, q.low, H, front, brick, true);
  for (const o of front) opening(k, D, o, near);
}
// Ends of the row are full brick walls; between homes only the step in the roofline shows.
function endWall({ k, S, q, near, fl, ups, brick }: Spot, W: Plane, last: boolean) {
  const { F, H } = S,
    ops = (last ? ups : []).flatMap((f) =>
      [F * 0.6, F * 1.4].map((s): Opening => ({
        t: 'window',
        s0: s - 0.45,
        s1: s + 0.45,
        h0: f * fl + 0.8,
        h1: f * fl + Math.min(2.3, fl - 0.4),
        lit: q.lit[f + (s > F ? 6 : 1)],
        style: 1,
        trim: TRIM,
        lintel: q.brick,
      })),
    );
  wall(k, W, 0, 2 * F, last ? q.low - 1 : H - 2.5, H, ops, brick, last);
  for (const o of ops) opening(k, W, o, near);
}
function roofs({ k, S, q, i, near, brick, bw }: Spot) {
  const { F, H } = S;
  roof(k, { x0: q.x0, x1: q.x1, y0: -F, y1: F }, 'x', {
    h: H,
    pitch: PITCH,
    ends: [i ? 'wall' : 'gable', i === S.homes.length - 1 ? 'gable' : 'wall'],
    roof: S.roofC,
    gable: brick,
    trim: TRIM,
    near,
  });
  roof(k, { x0: q.x - bw, x1: q.x + bw, y0: -F - 0.4, y1: -F }, 'y', {
    h: H,
    pitch: 0.95,
    ends: ['gable', 'into'],
    into: [0, (bw * 0.95) / PITCH + 0.4],
    roof: S.roofC,
    gable: (b) => b.ink(S.siding, K.BATTEN),
    trim: TRIM,
    near,
  });
}
// Steps to the front door at px.
function steps({ k, S, q, sill }: Spot, px: number) {
  const { F } = S,
    drop = sill - q.back,
    n = Math.max(2, Math.round(drop / 0.17));
  k.ink(STONE, K.STONE);
  k.box(px - 0.85, px + 0.85, F, F + 1.1, q.low, sill - 0.03);
  for (let s = 1; s < n; s++)
    k.box(px - 0.85, px + 0.85, F + 1.1 + (s - 1) * 0.28, F + 1.1 + s * 0.28, q.low, sill - 0.03 - (s * drop) / n);
}
// What only shows close by: trim, lamps, railings and the planting under the front window.
function details({ k, S, q, i, fl, ups, G, D, bw, bay, ds, sill }: Spot, px: number) {
  const { F, H, w } = S,
    c = w / 2;
  k.ink(TRIM);
  board(k, G, 0, w, fl - 0.1, fl + 0.12, 0.06);
  board(k, bay, -0.02, 0.1, fl, H, 0.03);
  board(k, bay, bw * 2 - 0.1, bw * 2 + 0.02, fl, H, 0.03);
  board(k, D, 0, w, H - 0.32, H - 0.06, 0.08);
  board(k, D, w - 0.16, w - 0.06, q.low, H - 0.1, 0.1);
  board(k, G, 0.06, 0.16, 0, H - 0.1, 0.1);
  k.ink(q.brick, K.SOLDIER);
  for (const f of ups) wallQuad(k, D, 0, w, f * fl - 0.1, f * fl + 0.12, 0.025);
  k.ink(rgb('#1c1e20'));
  board(k, G, c - GARAGE - 0.5, c - GARAGE - 0.32, 1.75, 2.1, 0.16);
  board(k, G, c + GARAGE + 0.32, c + GARAGE + 0.5, 1.75, 2.1, 0.16);
  board(k, D, ds + 0.75, ds + 0.9, sill + 1.6, sill + 1.95, 0.14); // lamps
  for (const e of [-1, 1]) {
    k.box(px + e * 0.8 - 0.02, px + e * 0.8 + 0.02, F + 1, F + 1.04, sill, sill + 0.9);
    k.box(px + e * 0.8 - 0.02, px + e * 0.8 + 0.02, F, F + 1.04, sill + 0.86, sill + 0.9, true);
  }
  const gx = q.x1 - (w - ds),
    top = (x: number, y: number) => S.ground(x, y) - q.z;
  k.ink(MULCH, K.MULCH);
  k.quad(
    [gx - 1.9, F, top(gx - 1.9, F) + 0.06],
    [gx + 1.9, F, top(gx + 1.9, F) + 0.06],
    [gx + 1.9, F + 1.5, top(gx + 1.9, F + 1.5) + 0.06],
    [gx - 1.9, F + 1.5, top(gx - 1.9, F + 1.5) + 0.06],
    0,
    0,
    3.8,
    1.5,
  );
  for (let s = -1; s <= 1; s++) {
    k.ink(SHRUB[(i + 1) % 3], K.LEAF);
    k.ball(gx + s * 1.15, F + 0.8, top(gx + s * 1.15, F + 0.8) + 0.25, 0.56, 0.5, 0.55);
  }
}

export function draw(k: Kit, S: Row, near: boolean) {
  const { F, H, w, floors } = S,
    fl = H / floors,
    ups = Array.from({ length: floors - 1 }, (_, i) => i + 1),
    bw = w * 0.34;
  S.homes.forEach((q, i) => {
    k.frame(S.x, S.y, q.z, ...S.u);
    const ds = q.left ? w * 0.24 : w * 0.76,
      px = q.x1 - ds,
      at: Spot = {
        k,
        S,
        q,
        i,
        near,
        fl,
        ups,
        G: plane(q.x0, -F, 1, 0),
        D: plane(q.x1, F, -1, 0),
        brick: (b) => b.ink(q.brick, K.BRICK),
        bw,
        bay: plane(q.x - bw, -F - 0.4, 1, 0),
        ds,
        sill: Math.max(0.5, Math.min(1.2, q.back + 0.5)),
      };
    garageSide(at);
    streetSide(at);
    endWall(at, plane(q.x0, F, 0, -1), !i);
    endWall(at, plane(q.x1, -F, 0, 1), i === S.homes.length - 1);
    roofs(at);
    steps(at, px);
    if (near) details(at, px);
  });
}
