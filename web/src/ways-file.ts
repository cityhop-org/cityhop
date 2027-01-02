// The street files of a county, as written down in docs/tile-format.md: what is in them, and a check that it really is. They stand apart from
// formats.ts because only the home card and the route worker open them, and the game should not carry them at the start. pipeline/ways.py
// writes them: the streets in squares, one after another in a pack, and an index that says where each square is.
import { between, fields, isCount, isNumber, isString, list, mendFields, mending, sift, tuple } from './read.ts';
import type { Check } from './read.ts';
import type { Point } from './types.ts';

// What `use` is made of. Forward is from the first end to the second.
export const USE = {
  car: 1,
  carBack: 2,
  bike: 4,
  bikeBack: 8,
  foot: 16,
  carPrivate: 32, // to get there, not to drive through
  footPrivate: 64, // the same for feet and bicycles
} as const;
// What all squares of a county share.
export interface WaysHead {
  origin: Point;
  kinds: string[];
  roads: [kind: number, limit: number][]; // limit in km/h, 0 when the map does not say
  size: number; // metres, the side of a square
}
export interface WaysIndex extends WaysHead {
  // The squares, in blocks, so that neighbours lie close together. i and j are measured from the square before. The pack has them in this order.
  i: number[];
  j: number[];
  bytes: number[];
}
// A place where a street goes on in the next county: the crossing, and its latitude and longitude times ten million.
export type Edge = [node: number, lat: number, lon: number];
export interface WaysSquare {
  // Crossings and bends, in whole metres from the south-west corner, each measured from the one before.
  x: number[];
  y: number[];
  // Pieces of street. `from` is measured from the piece before, `to` from `from`. more: metres beyond the straight line between both.
  from: number[];
  to: number[];
  more: number[];
  road: number[];
  use: number[];
  // Crossings that are in another square of this county too, and the number they have in all of them. Both are measured from the one before.
  seam: [node: number[], number: number[]];
  edge: Edge[];
}
// A square with what it needs to be put together with others: x and y count from the origin of the county.
export type WaysPart = WaysHead & WaysSquare;
// The main roads of a whole county, see pipeline/roads.py. Where only small streets join them there is no crossing. past: how many of those a
// piece passes. apart: crossings at the same metre as another one that they have nothing to do with, each measured from the one before.
export interface RoadsPart extends Omit<WaysPart, 'seam' | 'size'> {
  past: number[];
  apart: number[];
}

const isStep = between(-1e6, 1e6),
  isMetres = between(0, 1e6),
  isLimit = between(0, 200),
  isOrigin = tuple(between(-89, 89), between(-180, 180)),
  isEdge: Check<Edge> = tuple(isCount, between(-9e8, 9e8), between(-18e8, 18e8)),
  isIndexParts: Check<WaysIndex> = fields({
    origin: isOrigin,
    kinds: list(isString),
    roads: list(tuple(isCount, isLimit)),
    size: between(100, 1e5),
    i: list(isStep),
    j: list(isStep),
    bytes: list(isCount),
  }),
  isSquareParts: Check<WaysSquare> = fields({
    x: list(isStep),
    y: list(isStep),
    from: list(isCount),
    to: list(isCount),
    more: list(isMetres),
    road: list(isCount),
    use: list(isNumber),
    seam: tuple(list(isCount), list(isCount)),
    edge: list(isEdge),
  });
const isRoadsParts: Check<RoadsPart> = fields({
  origin: isOrigin,
  kinds: list(isString),
  roads: list(tuple(isCount, isLimit)),
  x: list(isStep),
  y: list(isStep),
  from: list(isCount),
  to: list(isCount),
  more: list(isMetres),
  road: list(isCount),
  use: list(isNumber),
  past: list(isCount),
  apart: list(isCount),
  edge: list(isEdge),
});
// A limit that cannot be counts as not known: somebody typed 302 mph.
const mendRoad = (r: unknown): unknown => (Array.isArray(r) && isCount(r[0]) && !isLimit(r[1]) ? [r[0], 0] : r);
const mendRoads = (x: unknown): unknown => (Array.isArray(x) ? x.map(mendRoad) : x);
export const isWaysIndex: Check<WaysIndex> = mending(
  (x: unknown): x is WaysIndex =>
    isIndexParts(x) &&
    x.j.length === x.i.length &&
    x.bytes.length === x.i.length &&
    x.roads.every(([kind]) => kind < x.kinds.length),
  mendFields({ roads: mendRoads }),
);
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
// Every piece begins and ends at a crossing that is there, and every number that stands for something in another list finds it.
const joins = (w: Omit<WaysSquare, 'seam'>) => {
  const nodes = w.x.length,
    pieces = w.from.length;
  if (w.y.length !== nodes || [w.to, w.more, w.road, w.use].some((l) => l.length !== pieces)) return false;
  let at = 0;
  for (let i = 0; i < pieces; i++) {
    at += w.from[i];
    if (at + w.to[i] >= nodes) return false;
  }
  return w.edge.every((e) => e[0] < nodes);
};
const fits = (w: WaysSquare) => {
  const [node, number] = w.seam;
  return joins(w) && node.length === number.length && sum(node) < Math.max(1, w.x.length);
};
// Streets are counted from each other, so one that is wrong spoils those after it, and the square is refused. Only the places at the county
// line stand alone: without one of them a street ends there.
export const isWaysSquare: Check<WaysSquare> = mending(
  (x: unknown): x is WaysSquare => isSquareParts(x) && fits(x),
  mendFields({ edge: sift(isEdge) }),
);
export const isRoads: Check<RoadsPart> = mending(
  (x: unknown): x is RoadsPart =>
    isRoadsParts(x) &&
    joins(x) &&
    x.past.length === x.to.length &&
    sum(x.apart) < Math.max(1, x.x.length) &&
    x.road.every((r) => r < x.roads.length) &&
    x.roads.every(([kind]) => kind < x.kinds.length),
  mendFields({ edge: sift(isEdge), roads: mendRoads }),
);
// null when a street is of a kind that the index does not have: then the two do not belong together.
export function partOf({ origin, kinds, roads, size }: WaysHead, [i, j]: Point, square: WaysSquare): WaysPart | null {
  if (square.road.some((r) => r >= roads.length)) return null;
  const from = (at: number, l: number[]) => l.map((v, n) => (n ? v : v + at * size));
  return { ...square, origin, kinds, roads, size, x: from(i, square.x), y: from(j, square.y) };
}
// A square of the index: its place, and where its bytes are in the pack.
export interface WaysAt {
  i: number;
  j: number;
  at: number;
  bytes: number;
  away: number; // metres from the spot that was asked about
}
// The squares with streets no further than `far` metres from a spot.
export function squaresAround({ i: is, j: js, bytes: sizes, size }: WaysIndex, [x, y]: Point, far: number): WaysAt[] {
  const found: WaysAt[] = [];
  let i = 0,
    j = 0,
    at = 0;
  sizes.forEach((bytes, n) => {
    i += is[n];
    j += js[n];
    const away = Math.hypot(
      Math.max(i * size - x, 0, x - (i + 1) * size),
      Math.max(j * size - y, 0, y - (j + 1) * size),
    );
    if (away <= far) found.push({ i, j, at, bytes, away });
    at += bytes;
  });
  return found;
}
