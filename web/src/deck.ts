// The deck of a bridge that the map gives a height, see pipeline/decks.py. It is drawn and solid like any other part, see parts.ts. Here is
// what makes it a street: its lines, how high it lies for cars and people, and that the street on the water below is taken away.
import type { Kit } from './buildings/kit.ts';
import type { PartRecord } from './parts-file.ts';
import type { Point, Tile } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { K, mRoad } from './materials.ts';
import { rgb } from './buildings/kit.ts';
import { inside } from './buildings/footprint.ts';
import { SKILLION } from './parts-file.ts';
import { S, hgt } from './tile-mesh.ts';
import type { Heights } from './tile-shape.ts';
// One piece: its four corners, the right side first, and its height above the sea at each spot.
export interface Deck {
  P: Point[];
  at: (x: number, y: number) => number;
}
export function deckOf(r: PartRecord, P: Point[]): Deck {
  const [, high, top, shape, turn] = r;
  if (shape !== SKILLION) return { P, at: () => top / 10 };
  const a = (turn * Math.PI) / 180,
    f = (x: number, y: number) => x * Math.sin(a) + y * Math.cos(a),
    all = P.map(([x, y]) => f(x, y)),
    from = Math.min(...all),
    wide = Math.max(...all) - from || 1;
  return { P, at: (x, y) => (top - ((top - high) * (f(x, y) - from)) / wide) / 10 };
}
// Every deck of the counties that are here, in metres of this page: a piece can reach into the next square. Empty while its source is off.
export const decks: Deck[] = [];
const above = (t: Tile, x: number, y: number) => {
  const [X, Y] = [t.i * S + x, t.j * S + y],
    d = decks.find((q) => inside(q.P, X, Y));
  return d ? d.at(X, Y) : null;
};
// How high the street is at a spot of a square: on a bridge that is its deck.
export const road = (t: Tile & Heights, x: number, y: number) => (decks.length ? above(t, x, y) : null) ?? hgt(t, x, y);
// Two yellow lines in the middle and a white one on each side. Where they are is a guess, as on every street.
const YELLOW = rgb('#d9ac2e'),
  WHITE = rgb('#e8e8e4'),
  LINES: [side: number, colour: T.Color][] = [
    [-0.18, YELLOW],
    [0.18, YELLOW],
  ],
  CURB = 0.15; // share of the width on either side that is for feet
export function paintDeck(k: Kit, { P: [a, b, c, d], at }: Deck, base: number) {
  const wide = Math.hypot(d[0] - a[0], d[1] - a[1]),
    spot = (p: Point, q: Point, v: number): [number, number, number] => {
      const x = p[0] + (q[0] - p[0]) * v,
        y = p[1] + (q[1] - p[1]) * v;
      return [x, y, at(x, y) - base + 0.05];
    },
    line = (v: number, colour: T.Color) => {
      const half = 0.07 / wide;
      k.ink(colour, K.PLAIN);
      k.quad(spot(a, d, v - half), spot(b, c, v - half), spot(b, c, v + half), spot(a, d, v + half));
    };
  if (wide < 12) return;
  for (const [side, colour] of LINES) line(0.5 + side / wide, colour);
  for (const v of [CURB, 1 - CURB]) line(v, WHITE);
}
// Takes the painted street away where a deck lies well above it. t.unbury() gives it back.
export function bury(t: Tile) {
  const mesh = t.g?.children.find((o): o is T.Mesh => o instanceof T.Mesh && o.material === mRoad),
    p = mesh?.geometry.attributes.position;
  if (!p || t.unbury || !decks.some((d) => d.P.some(([x, y]) => Math.hypot(x - t.i * S - 256, y - t.j * S - 256) < S)))
    return;
  const old = p.array.slice();
  for (let i = 0; i + 2 < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3,
      y = -(p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3,
      high = above(t, x, y);
    if (high !== null && high > p.getY(i) + 1)
      for (const n of [i + 1, i + 2]) p.setXYZ(n, p.getX(i), p.getY(i), p.getZ(i));
  }
  p.needsUpdate = true;
  t.unbury = () => {
    p.array.set(old);
    p.needsUpdate = true;
    t.unbury = undefined;
  };
}
