// How long it takes by car from a home to a place that matters to someone, without traffic. The small streets come from the squares around
// both ends, and the way between from the main roads of each county it may lead through. Loaded once somebody has entered such a place. Both
// stay on this device: only files of counties are asked for.
import { raw, gz } from './net.ts';
import { around, countyOf, fileOf, find, kept, STREETS } from './route.ts';
import type { Finder, Piece, Source } from './route.ts';
import { isCommute } from './commute-file.ts';
import type { Box, Commute } from './commute-file.ts';
import type { Point } from './types.ts';

export interface Place {
  at: Point; // [lat, lon]
  county: string; // '' in a town of its own
}
// far: too far to work out here. Without seconds there is no way, as to an island.
export type Drive = { seconds: number; metres: number } | { seconds?: undefined; far: boolean };
export interface RoadSource extends Source {
  roads: (code: string) => Promise<ArrayBuffer | null>;
  national: () => Promise<Commute>;
}
const RAD = Math.PI / 180,
  DEGREE = 111195, // metres
  FAR = 250e3, // metres in a straight line
  COUNTIES = 14, // at most
  // First the streets close by, and while no way is found those further around: in the country the next main road can be far.
  ENDS = [
    { reach: 3000, bytes: 130e3 },
    { reach: 12000, bytes: 260e3 },
    { reach: 40000, bytes: 500e3 },
  ];
// Metres from one spot to another, good enough for a few hundred kilometres.
const flatten = ([lat, lon]: Point, [a, b]: Point): Point => [
  (b - lon) * DEGREE * Math.cos(((lat + a) / 2) * RAD),
  (a - lat) * DEGREE,
];
export const straight = (a: Point, b: Point) => Math.hypot(...flatten(a, b));
// How far a spot is from a county's box, in metres. 0 inside it.
function offBox([lat, lon]: Point, [west, south, east, north]: Box) {
  const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);
  return straight([lat, lon], [clamp(lat, south / 100, north / 100), clamp(lon, west / 100, east / 100)]);
}
// The counties a trip may lead through, the closest to the straight line first. Nobody knows how far round it goes, so they are those within a
// quarter of the way.
export function through(boxes: Commute['boxes'], from: Place, to: Place): string[] {
  const way = straight(from.at, to.at),
    beside = Math.min(40e3, 4000 + way / 4),
    steps = Math.max(1, Math.ceil(way / 4000)),
    line = Array.from({ length: steps + 1 }, (_, i): Point => [
      from.at[0] + ((to.at[0] - from.at[0]) * i) / steps,
      from.at[1] + ((to.at[1] - from.at[1]) * i) / steps,
    ]),
    ends = [from.county, to.county],
    others = Object.entries(boxes)
      .filter(([code]) => !ends.includes(code))
      .map(([code, box]): [string, number] => [code, Math.min(...line.map((p) => offBox(p, box)))])
      .filter(([, away]) => away <= beside)
      .sort((a, b) => a[1] - b[1]);
  return [...new Set([...ends, ...others.map(([code]) => code)])].slice(0, COUNTIES);
}
// Counties with streets around this spot, its own one first.
const nextTo = (boxes: Commute['boxes'], { at, county }: Place, reach: number, codes: string[]) => [
  county,
  ...codes.filter((c) => c !== county && offBox(at, boxes[c]) <= Math.min(reach, 3000)),
];
// What lies around both ends of a trip and between them.
interface Net {
  origin: Point;
  pieces: Piece[];
}
// One question for each distance of ENDS, one after the other. null: a county has no such files, or they did not come.
function nets(source: RoadSource) {
  const streets = kept(source);
  return async (from: Place, to: Place): Promise<(() => Promise<Net | null>)[] | null> => {
    const { boxes } = await source.national(),
      codes = through(boxes, from, to),
      // A county without the file leaves a hole. That only matters for the two where the trip starts and ends.
      roads = (
        await Promise.all(
          codes.map(async (code): Promise<Piece | null> => {
            const zipped = await source.roads(code);
            return zipped && { name: `${code}/roads`, get: () => Promise.resolve(zipped.slice(0)) };
          }),
        )
      ).flatMap((p) => p ?? []);
    if (![from, to].every(({ county }) => roads.some((p) => p.name === `${county}/roads`))) return null;
    // Close together, all streets between the two count: in the country a small road is often the short way. In a town `bytes` ends it earlier.
    const between = Math.min(20000, straight(from.at, to.at) * 0.7);
    return ENDS.map(({ reach: least, bytes }) => async () => {
      const reach = Math.max(least, between),
        ends = await Promise.all(
          [from, to].map((p) => around(streets, nextTo(boxes, p, reach, codes), p.at, reach, bytes)),
        ),
        origin = ends[0].origin,
        pieces = new Map([...roads, ...ends.flatMap((e) => e.pieces)].map((p) => [p.name, p]));
      return origin && ends.every((e) => e.pieces.length) ? { origin, pieces: [...pieces.values()] } : null;
    });
  };
}
const settled = ({ at, county }: Place): Place => ({ at, county: countyOf(county) });
// null when it cannot be known: a county has no such files, or they did not come.
export function driver(source: RoadSource, ask: Finder) {
  const between = nets(source);
  return async (home: Place, place: Place): Promise<Drive | null> => {
    const from = settled(home),
      to = settled(place);
    if (straight(from.at, to.at) > FAR) return { far: true };
    const all = await between(from, to);
    if (!all) return null;
    for (const get of all) {
      const net = await get();
      if (!net) return null;
      const found = await ask({
        ...net,
        by: 'drive',
        from: from.at,
        to: [to.at],
        // No limit: with one, a slow track hours away looks like a street not searched yet, and then no way is looked for from a bit further off.
        most: Infinity,
      });
      if (!found) return null;
      if (found[0]) return { seconds: found[0].seconds, metres: found[0].metres };
    }
    return { far: false };
  };
}
// The seconds from each of many homes near one spot to a place, in one search that starts at the place. null where there is no way, and for all
// of them when nobody can know.
export function driverOfMany(source: RoadSource, ask: Finder) {
  const between = nets(source);
  return async (middle: Place, homes: Point[], place: Place): Promise<(number | null)[] | null> => {
    const from = settled(middle),
      to = settled(place);
    if (straight(from.at, to.at) > FAR) return null;
    const net = await (await between(from, to))?.[0]();
    if (!net) return null;
    const found = await ask({ ...net, by: 'drive', from: to.at, to: homes, most: Infinity, back: true });
    return found?.map((w) => w?.seconds ?? null) ?? null;
  };
}
// How much longer the same trip takes in the rush hour: on a usual day and on a bad one. That of the place, for that is where most drive to.
export function rushOf({ rush }: Commute, home: string, place: string) {
  const code = [place, home].map(countyOf).find((c) => Object.hasOwn(rush.counties, c));
  if (code === undefined) return null;
  const [name, usual, bad] = rush.areas[rush.counties[code]];
  return { name, usual, bad, when: rush.when };
}
let all: Promise<Commute> | null = null;
export const national = () =>
  (all ??= gz('commute.json.gz', isCommute).catch((e: unknown) => {
    all = null;
    throw e;
  }));
const files = new Map<string, Promise<ArrayBuffer | null>>();
// The file of a county is small and may serve several places, so its bytes stay here.
const roadsOf = (code: string) => {
  const known = files.get(code);
  if (known) return known;
  // A file that is not there is an answer. One that did not come is not: then the way might look longer than it is.
  const got = fileOf(code, 'roads', 'json.gz')
    .then((u) => (u ? raw(u) : null))
    .catch((e: unknown) => {
      if (e instanceof Error && / 404$/.test(e.message)) return null;
      throw e;
    });
  files.set(code, got);
  got.catch(() => files.delete(code));
  return got;
};
const ROADS: RoadSource = { ...STREETS, roads: roadsOf, national };
export const drive = driver(ROADS, find);
export const driveAll = driverOfMany(ROADS, find);
