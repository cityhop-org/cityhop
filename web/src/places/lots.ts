// Car parks. Every parking aisle gets asphalt wide enough for the cars on both sides, stall lines, and paving up to the shops it serves.
import type { Point, Site, Stall } from '../types.ts';
import { area } from '../buildings/footprint.ts';
import { T, nearest } from './common.ts';

const HALF = 8.5,
  STALL = 2.7,
  ASPHALT = new T.Color('#5f6164'),
  WALK = new T.Color('#b0aa9d');

type Corner = (s: number, d: number) => Point; // s metres along a line and d metres to its side, in tile metres
type Lay = (a: Point, b: Point, c: Point, d: Point, up: number, col: T.Color) => void;
type Open = (x: number, y: number) => boolean;
// One side of a straight piece of aisle, l metres long with its direction ux, uy.
interface Bays {
  at: Corner;
  l: number;
  ux: number;
  uy: number;
  side: number;
  reach: number[]; // how far out the ground is free, in equal steps along it
}

function pave({ at, l, side, reach }: Bays, lay: Lay) {
  const m = reach.length;
  reach.forEach((e, j) => {
    const s0 = (j * l) / m,
      s1 = ((j + 1) * l) / m;
    for (let d = 0; d < e - 0.01; d += 3) {
      const o = Math.min(e, d + 3);
      lay(at(s0, side * d), at(s1, side * d), at(s1, side * o), at(s0, side * o), 0.08, ASPHALT);
    }
  });
}
// A painted line between two stalls, in two pieces so that it follows the ground.
function paint({ at, side }: Bays, s: number, tile: Site, pos: number[]) {
  for (const [d0, d1] of [
    [3.2, 5.7],
    [5.7, 8.2],
  ]) {
    const c = [at(s - 0.06, side * d0), at(s + 0.06, side * d0), at(s + 0.06, side * d1), at(s - 0.06, side * d1)];
    for (const k of side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2])
      pos.push(c[k][0], tile.ground(...c[k]) + 0.11, -c[k][1]);
  }
}
// Paints the lines where there is room for a car, and returns the stalls between them.
function markStalls(b: Bays, tile: Site, pos: number[]) {
  const { at, l, side, reach } = b,
    m = reach.length,
    n = Math.floor((l - 2) / STALL),
    gap = (l - n * STALL) / 2,
    row: Stall[] = [];
  let last = -9;
  for (let j = 0; j <= n && n > 0; j++) {
    const s = gap + j * STALL;
    if (reach[Math.min(m - 1, Math.floor((s / l) * m))] < 7.5) continue;
    if ([3.4, 5.6, 8].some((d) => nearest(tile.lanes, ...at(s, side * d), 2.9))) continue;
    paint(b, s, tile, pos);
    if (last === j - 1) row.push([...at(s - STALL / 2, side * 5.7), -b.uy * side, b.ux * side, false]);
    last = j;
  }
  if (row.length > 5) row[0][4] = row[row.length - 1][4] = true;
  return row;
}
// Both sides of an aisle from a to b.
function sidesOf([ax, ay]: Point, b: Point, open: Open): Bays[] {
  const l = Math.hypot(b[0] - ax, b[1] - ay);
  if (l < 0.5) return [];
  const ux = (b[0] - ax) / l,
    uy = (b[1] - ay) / l,
    at: Corner = (s, d) => [ax + ux * s - uy * d, ay + uy * s + ux * d],
    m = Math.ceil(l / 4);
  return [-1, 1].map((side) => ({
    at,
    l,
    ux,
    uy,
    side,
    // Every 4 m or less, at each step's middle so a corner cannot slip in.
    reach: Array.from({ length: m }, (_, j) => {
      let e = 1.5;
      while (e < HALF && open(...at(((j + 0.5) * l) / m, side * (e + 0.8)))) e += 1;
      return Math.min(e, HALF);
    }),
  }));
}
// Paves from one wall of a shop, from q to r, up to the car park. turn: 1 when the outline runs counterclockwise, else -1.
function paveToWall(q: Point, r: Point, turn: number, tile: Site, open: Open, lay: Lay) {
  const l = Math.hypot(r[0] - q[0], r[1] - q[1]),
    m = Math.ceil(l / 4);
  if (l < 1) return;
  const ux = (r[0] - q[0]) / l,
    uy = (r[1] - q[1]) / l,
    at: Corner = (s, d) => [q[0] + ux * s + uy * d * turn, q[1] + uy * s - ux * d * turn];
  for (let j = 0; j < m; j++) {
    const s0 = (j * l) / m,
      s1 = ((j + 1) * l) / m,
      mid = (s0 + s1) / 2;
    if (!nearest(tile.aisles, ...at(mid, 0), 24)) continue;
    let e = 0.5;
    while (e < 16 && !nearest(tile.aisles, ...at(mid, e), HALF - 1) && open(...at(mid, e + 0.8))) e += 1;
    if (!nearest(tile.aisles, ...at(mid, e), HALF)) continue; // this wall looks past the car park
    const w = Math.min(2.2, e);
    lay(at(s0, 0), at(s1, 0), at(s1, w), at(s0, w), 0.115, WALK);
    for (let d = w; d < e; d += 3)
      lay(at(s0, d), at(s1, d), at(s1, Math.min(e, d + 3)), at(s0, Math.min(e, d + 3)), 0.08, ASPHALT);
  }
}

// aisles: [[x, y], ...] lines. put(x, y, lift, colour) adds a road vertex, busy(x, y) keeps trees away. Returns the shape of the stall lines, or null.
export function lots(
  aisles: Point[][],
  tile: Site,
  put: (x: number, y: number, lift: number, colour: T.Color) => void,
  busy: (x: number, y: number) => void,
) {
  const pos: number[] = [],
    lay: Lay = (a, b, c, d, up, col) => {
      for (const p of [a, b, c, a, c, d]) put(p[0], p[1], up, col);
      for (const p of [a, b, c, d]) busy(p[0], p[1]);
    };
  const stalls: Stall[] = (tile.stalls = []); // the middle of every marked bay: [x, y, direction away from the aisle, first or last of its row], for garden.ts
  const open: Open = (x, y) => !tile.solid(x, y) && !tile.streets.some((s) => nearest([s], x, y, s.w / 2 + 1.2));
  for (const P of aisles)
    for (let i = 0; i + 1 < P.length; i++)
      for (const b of sidesOf(P[i], P[i + 1], open)) {
        pave(b, lay);
        stalls.push(...markStalls(b, tile, pos));
      }
  if (aisles.length)
    tile.entries.forEach((b, n) => {
      const P = b[1] < 3 ? null : tile.outlines[n];
      if (!P) return;
      const turn = area(P) > 0 ? 1 : -1;
      P.forEach((q, i) => {
        paveToWall(q, P[(i + 1) % P.length], turn, tile, open, lay);
      });
    });
  if (!pos.length) return null;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  return g;
}
