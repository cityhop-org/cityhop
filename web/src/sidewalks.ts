// What the map says about the sidewalks of a street. In a square it is one character for each road, `sw` in docs/tile-format.md, made by
// pipeline/sidewalks.py. Most streets have none: nobody has written it down. That is "not known" here, and never "no".
import type { Square } from './formats.ts';
import type { Point } from './types.ts';
const NONE = 1, // of one side. 0 is not known
  YES = 2, // there is one. APART, 3: there is one, and it is in the map as a path of its own
  SOMEWHERE = 'g'; // there is one, but not on which side
// [left, right] as the line of the street runs. A letter from a later version of the builder is not known.
export function sidesOf(code = '0'): [left: number, right: number] {
  const n = /^[0-9a-f]$/.test(code) ? parseInt(code, 16) : 0;
  return [n & 3, n >> 2];
}
// P, this many metres to its left. Minus is to its right.
export const beside = (P: Point[], off: number) =>
  P.map((q, i): Point => {
    const r = P[i + 1] || q,
      z = P[i + 1] ? q : P[i - 1] || q,
      l = Math.hypot(r[0] - z[0], r[1] - z[1]) || 1;
    return [q[0] - ((r[1] - z[1]) / l) * off, q[1] + ((r[0] - z[0]) / l) * off];
  });
// How wide we draw one, and from the edge of the street to its middle: right behind the curb. The map says neither.
export const WIDE = 1.6;
const OFF = 1.05;
// The sidewalks to draw along a street w metres wide. One that is a path of its own is among the paths already.
export const sidewalksOf = (P: Point[], w: number, code?: string) =>
  sidesOf(code).flatMap((side, n) => (side === YES ? [beside(P, (n ? -1 : 1) * (w / 2 + OFF))] : []));
// How far one reaches behind the edge of its street, and 0 where none is drawn: what stands at the curb stands behind it.
export const reachOf = (code?: string) => (sidesOf(code).includes(YES) ? OFF + WIDE / 2 : 0);
export type Answer = 'yes' | 'no' | 'not known';
export function answerOf(code?: string): Answer {
  const sides = sidesOf(code);
  if (code === SOMEWHERE || sides.some((s) => s >= YES)) return 'yes';
  return sides.every((s) => s === NONE) ? 'no' : 'not known';
}
// The roads of a square with what is known about them, for the home card. Left out for a square from before this was asked.
export type Walkways = Pick<Square, 'r' | 'names'> & { sw: string };
export const walkwaysOf = ({ r, names, sw }: Square): Walkways | undefined =>
  sw === undefined ? undefined : { r, names, sw };
