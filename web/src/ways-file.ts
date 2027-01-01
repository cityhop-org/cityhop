// The street file of a county, as written down in docs/tile-format.md: what is in it, and a check that it really is. It stands apart from
// formats.ts because only the route worker opens it, and the game should not carry it at the start. pipeline/ways.py writes it.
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
// A place where a street goes on in the next county: the crossing, and its latitude and longitude times ten million.
export type Edge = [node: number, lat: number, lon: number];
export interface WaysFile {
  origin: Point;
  kinds: string[];
  roads: [kind: number, limit: number][]; // limit in km/h, 0 when the map does not say
  // Crossings and bends, in whole metres from the origin, each measured from the one before.
  x: number[];
  y: number[];
  // Pieces of street. `from` is measured from the piece before, `to` from `from`. more: metres beyond the straight line between both.
  from: number[];
  to: number[];
  more: number[];
  road: number[];
  use: number[];
  edge: Edge[];
}
const isStep = between(-1e6, 1e6),
  isMetres = between(0, 1e6),
  isLimit = between(0, 200),
  isEdge: Check<Edge> = tuple(isCount, between(-9e8, 9e8), between(-18e8, 18e8)),
  isParts: Check<WaysFile> = fields({
    origin: tuple(between(-89, 89), between(-180, 180)),
    kinds: list(isString),
    roads: list(tuple(isCount, isLimit)),
    x: list(isStep),
    y: list(isStep),
    from: list(isCount),
    to: list(isCount),
    more: list(isMetres),
    road: list(isCount),
    use: list(isNumber),
    edge: list(isEdge),
  });
// Every piece begins and ends at a crossing that is there, and every number that stands for something in another list finds it.
const fits = (w: WaysFile) => {
  const nodes = w.x.length,
    pieces = w.from.length;
  if (w.y.length !== nodes || [w.to, w.more, w.road, w.use].some((l) => l.length !== pieces)) return false;
  let at = 0;
  for (let i = 0; i < pieces; i++) {
    at += w.from[i];
    if (at + w.to[i] >= nodes || w.road[i] >= w.roads.length) return false;
  }
  return w.roads.every(([kind]) => kind < w.kinds.length) && w.edge.every(([node]) => node < nodes);
};
// Streets are counted from each other, so one that is wrong spoils those after it, and the file is refused. Two things stand alone: a limit
// that cannot be counts as not known, and without a place at the border a street ends there.
const mendRoad = (r: unknown): unknown => (Array.isArray(r) && isCount(r[0]) && !isLimit(r[1]) ? [r[0], 0] : r);
export const isWays: Check<WaysFile> = mending(
  (x: unknown): x is WaysFile => isParts(x) && fits(x),
  mendFields({ edge: sift(isEdge), roads: (x) => (Array.isArray(x) ? x.map(mendRoad) : x) }),
);
