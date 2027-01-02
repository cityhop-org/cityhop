// Buildings in parts, as written down in docs/tile-format.md: what is in the file of a county, and a check that it really is. Apart from
// formats.ts because parts.ts opens it, which comes after the first picture. pipeline/parts.py writes it.
import type { Line } from './formats.ts';
import type { Check } from './read.ts';
import {
  between,
  fields,
  isCount,
  isNumber,
  isNumbers,
  isString,
  list,
  mendFields,
  mending,
  sift,
  table,
  tuple,
} from './read.ts';
// What is above the walls. Their places here are the numbers in the file.
export const [FLAT, PYRAMID, DOME, ONION, GABLED, HIPPED, SKILLION, ROUND, MANSARD] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8,
] as const;
// How its walls look, and 4 more when its roof is a rule of ours.
export const WINDOWS = 1,
  GLASS = 2,
  GUESSED = 4;
export type PartRecord = [
  low: number, // where its walls begin, in dm above the middle of the slope
  high: number, // where they end
  top: number, // and its roof
  shape: number,
  turn: number, // degrees: the ridge counterclockwise from east, or the way a skillion runs down, clockwise from north
  wall: number, // 0xRRGGBB, -1 when the map has none
  roof: number,
  look: number,
  line: Line, // from the corner of the square
];
// A building by its first corner in dm and how many it has, the same of others that are in it, and its parts. Without corners it is a thing
// that is no building, such as the tower of a bridge.
export type PartsOf = [x: number, y: number, corners: number, also: number[][], parts: PartRecord[]];
export interface PartsFile {
  squares: Record<string, PartsOf[]>;
}
const FAR = 40000, // dm: no step is longer
  isHigh = between(-20000, 20000),
  isColour = between(-1, 0xffffff);
const isLine: Check<Line> = (x): x is Line =>
  isNumbers(x) && x.length >= 6 && x.length % 2 === 0 && x.length < 4000 && x.every((v) => Math.abs(v) < FAR);
const isPart: Check<PartRecord> = tuple(
  isHigh,
  isHigh,
  isHigh,
  isCount,
  between(-360, 720),
  isColour,
  isColour,
  isCount,
  isLine,
);
const isGroup: Check<PartsOf> = tuple(isNumber, isNumber, isCount, list(isNumbers), list(isPart));
export const isPartsFile: Check<PartsFile> = mending(
  fields({ source: isString, squares: table(list(isGroup)) }),
  // A building with a bad part stays a block: one with a hole in it is worse.
  mendFields({ squares: sift(mending(list(isGroup), sift(isGroup))) }),
);
