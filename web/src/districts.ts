// School districts: their borders for the lines (border-lines.ts), and what the home card says about them. Made by pipeline/us_districts.py.
// One small file for a county, asked for when the lines are on or a card opens. Its check stands here and not in formats.ts, and it is asked for
// here and not in files.ts, because the start of the game needs nothing of it.
import type { Area } from './areas.ts';
import type { Check } from './read.ts';
import type { Point } from './types.ts';
import { area, areaAt, toBorder } from './areas.ts';
import { now } from './county.ts';
import { placeOf } from './files.ts';
import { gz } from './net.ts';
import { fields, isNumber, isString, list, mendFields, mending, sift, tuple } from './read.ts';
import { DATA, county, town } from './town.ts';
import { ui } from './config.ts';
type Row = [code: string, name: string, low: string, high: string, rings: number[][]];
export interface DistrictsFile {
  source: string;
  url: string;
  year: string;
  districts: Row[];
}
const isRing: Check<number[]> = (x): x is number[] =>
    list(isNumber)(x) && x.length % 2 === 0 && x.every(Number.isFinite),
  isRow: Check<Row> = tuple(isString, isString, isString, isString, list(isRing));
// The year has to be shown beside a name, so without it the file is refused.
export const isDistricts: Check<DistrictsFile> = mending(
  fields({ source: isString, url: isString, year: isString, districts: list(isRow) }),
  mendFields({ districts: sift(isRow) }),
);
// low, high: its grades, such as 'PK' and '8'.
export interface District extends Area {
  code: string; // of NCES, as in the list of schools
  low: string;
  high: string;
}
export interface Districts {
  source: string;
  url: string;
  year: string;
  first: District[]; // from kindergarten on. Each place is in one of them
  later: District[]; // those that only have the later grades, where the first ones end before them
}
// In metres of this page. put: from those of the county.
export function sorted({ source, url, year, districts }: DistrictsFile, put: (p: Point) => Point): Districts {
  const all = districts.map(([code, name, low, high, rings]): District => {
    const points = rings.map((r) => {
      let x = 0,
        y = 0;
      return Array.from({ length: r.length / 2 }, (_, i) => {
        x += r[2 * i];
        y += r[2 * i + 1];
        return put([x, y]);
      });
    });
    return { ...area(name, points), code, low, high };
  });
  return { source, url, year, first: all.filter((d) => !(+d.low > 5)), later: all.filter((d) => +d.low > 5) };
}
const kept = new Map<string, Promise<Districts | null>>();
const fileOf = async (code: string) => {
  const own = town === 'local' ? null : DATA + 'districts.json.gz';
  return code ? (await placeOf(code))('districts', 'districts.json.gz') : own;
};
// Whether there is a file for this county, without asking for it.
export const hasDistricts = async (code: string) => (await fileOf(code)) !== null;
const load = async (code: string): Promise<Districts | null> => {
  const u = await fileOf(code);
  if (!u) return null;
  const file = await gz(u, isDistricts),
    { beyond } = now,
    // The counties next door count from another middle.
    put = ([x, y]: Point): Point => {
      if (!beyond || !code || code === county) return [x, y];
      const [a, b] = beyond.move.spot(code, [x, y]);
      return [a, b];
    };
  return sorted(file, put);
};
// code: of a county, or '' for a town of its own. null where there is no such file, or it did not come: then the next question asks again.
export function districts(code: string): Promise<Districts | null> {
  const known = kept.get(code);
  if (known) return known;
  const made = load(code).catch((e: unknown) => {
    kept.delete(code);
    if (!(e instanceof Error && / 404$/.test(e.message))) console.warn('School districts did not come', e);
    return null;
  });
  kept.set(code, made);
  return made;
}
// How far a place is, and which way.
export interface Beside<A extends Area> {
  place: A;
  far: number;
  way: string;
}
// What to say about a home. other: the nearest district beside its own, within CLOSE.
export interface Served {
  own: District[];
  other: Beside<District> | null;
}
const CLOSE = 150, // metres. Borders are some metres off, and a family may look at the house next door
  STEP = 5,
  WAYS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
// Looks around a spot, in all directions, for the first of some places that it is not in itself. null when none is close.
export function beside<A extends Area>(all: A[], x: number, y: number): Beside<A> | null {
  const near = all.filter((a) => toBorder(a, x, y) < CLOSE);
  for (let far = STEP; near.length && far <= CLOSE; far += STEP)
    for (let n = 0; n < 48; n++) {
      const a = (n * Math.PI) / 24,
        there = areaAt(near, x + far * Math.sin(a), y + far * Math.cos(a)),
        place = near.find((d) => d === there);
      if (place) return { place, far, way: WAYS[Math.round(n / 6) % 8] };
    }
  return null;
}
export function served({ first, later }: Districts, x: number, y: number): Served {
  const all = [...first, ...later],
    own = [areaAt(first, x, y), areaAt(later, x, y)].flatMap((a) => all.find((d) => d === a) ?? []);
  return {
    own,
    other: own.length
      ? beside(
          all.filter((d) => !own.includes(d)),
          x,
          y,
        )
      : null,
  };
}
export const distance = (m: number, metric = ui.units !== 'mph') =>
  metric ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${Math.max(50, Math.round((m * 3.281) / 50) * 50)} ft`;
// What the card says: two short lines, a few words when a border is close, and the whole of it for who wants to know more.
export function words({ own, other }: Served, year: string) {
  const grades = (d: District) => (d.low && d.high ? `${d.low}\u2013${d.high} ` : ''),
    names = own.map((d) => (own.length > 1 ? grades(d) : '') + d.name),
    close = 'Close to a border: ask the district',
    where = other ? `${distance(other.far)} ${other.way}` : '';
  return {
    title: own.length > 1 ? 'School districts' : 'School district',
    lines: [names.at(0) ?? '', names.at(1) ?? (other ? close : `School year ${year}`)],
    near: other ? `Another ${where}` : '',
    more: other
      ? `${own.map((d) => d.name).join(' and ')} here. Another school district starts about ${where}: ${other.place.name}. This close to a border, ask the district.`
      : `${own.map((d) => d.name).join(' and ')}. No other district starts within ${distance(CLOSE)}. Which school it is, the district knows.`,
  };
}
