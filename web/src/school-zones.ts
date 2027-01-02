// School zones: which school an address belongs to, as far as a state, a city or a district publishes that. Made by pipeline/us_zones.py, one
// small file for a county, and most counties have none. Asked for when the lines are on or a card opens. As with districts.ts, its check
// stands here because the start of the game needs nothing of it.
import type { Area, Areas, Kind } from './areas.ts';
import type { Check } from './read.ts';
import type { Point } from './types.ts';
import { area, areaAt } from './areas.ts';
import { beside } from './districts.ts';
import type { Beside } from './districts.ts';
import { now } from './county.ts';
import { placeOf } from './files.ts';
import { gz } from './net.ts';
import {
  fields,
  isCount,
  isNumber,
  isNumbers,
  isString,
  list,
  maybe,
  mendFields,
  mending,
  orNull,
  sift,
  tuple,
} from './read.ts';
import { DATA, county, town } from './town.ts';
type SchoolRow = [name: string, grades: string, x: number | null, y: number | null];
type Row = [level: number, schools: SchoolRow[], rings: number[]];
export interface ZonesFile {
  source: string;
  url: string;
  licence: string;
  licence_url: string;
  year: string;
  note: string;
  must_say?: string;
  zones: Row[];
  rings: number[][];
}
const isSchool: Check<SchoolRow> = tuple(isString, isString, orNull(isNumber), orNull(isNumber)),
  isRow: Check<Row> = tuple(isCount, list(isSchool), list(isCount)),
  isRing: Check<number[]> = (x): x is number[] => isNumbers(x) && x.length % 2 === 0;
// Without its year, its source or its terms nobody may see it, so then the file is refused. Zones go by the place of a ring in the list.
export const isZones: Check<ZonesFile> = mending(
  fields({
    source: isString,
    url: isString,
    licence: isString,
    licence_url: isString,
    year: isString,
    note: isString,
    must_say: maybe(isString),
    zones: list(isRow),
    rings: list(isRing),
  }),
  mendFields({ zones: sift(isRow) }),
);
export const LEVELS = ['Elementary', 'Middle', 'High'];
const KIND: Kind[] = ['firsts', 'middles', 'uppers'];
// The grade that says a school is for this level, see covers().
const MARK = [3, 7, 10];
export interface Zone extends Area {
  level: number;
  schools: { name: string; grades: string }[]; // none: families choose, no school is given
}
export interface Zones extends Pick<
  ZonesFile,
  'source' | 'url' | 'licence' | 'licence_url' | 'year' | 'note' | 'must_say'
> {
  all: Zone[];
}
const dash = (grades: string) => grades.replace('-', '\u2013');
export const CHOICE = 'By choice, no zone';
// In metres of this page. put: from those of the county.
export function readZones({ zones, rings, ...about }: ZonesFile, put: (p: Point) => Point): Zones {
  const shapes = rings.map((r) => {
    let x = 0,
      y = 0;
    return Array.from({ length: r.length / 2 }, (_, i) => {
      x += r[2 * i];
      y += r[2 * i + 1];
      return put([x, y]);
    });
  });
  const all = zones
    .filter(([level]) => level < LEVELS.length)
    .map(([level, schools, at]): Zone => {
      const names = schools.map(([name, grades]) => ({ name, grades: dash(grades) }));
      return {
        ...area(
          names.map((s) => s.name).join(' or ') || CHOICE,
          at.flatMap((n) => (n < shapes.length ? [shapes[n]] : [])),
        ),
        level,
        schools: names,
      };
    });
  return { ...about, all };
}
// For the lines: each level is a kind of its own, and where two lie on each other they are drawn once.
export const zoneAreas = (lists: (Zones | null)[]): Areas =>
  Object.fromEntries(KIND.map((k, level) => [k, lists.flatMap((z) => z?.all.filter((a) => a.level === level) ?? [])]));
const kept = new Map<string, Promise<Zones | null>>(),
  thanked = new Set<string>();
const fileOf = async (code: string) => {
  const own = town === 'local' ? null : DATA + 'zones.json.gz';
  return code ? (await placeOf(code))('zones', 'zones.json.gz') : own;
};
// Whether there is a file for this county, without asking for it.
export const hasZones = async (code: string) => (await fileOf(code)) !== null;
// The publisher is named with the others, with the words it asks for.
function thank({ source, must_say }: Pick<ZonesFile, 'source' | 'must_say'>) {
  if (thanked.has(source)) return;
  thanked.add(source);
  document.getElementById('credit')?.append(` School zones: ${source}, borders made simpler. ${must_say ?? ''}`);
}
const load = async (code: string): Promise<Zones | null> => {
  const u = await fileOf(code);
  if (!u) return null;
  const file = await gz(u, isZones),
    { beyond } = now;
  thank(file);
  return readZones(file, ([x, y]) => {
    if (!beyond || !code || code === county) return [x, y];
    const [a, b] = beyond.move.spot(code, [x, y]);
    return [a, b];
  });
};
// code: of a county, or '' for a town of its own. null where nobody publishes them, or they did not come: then the next question asks again.
export function zones(code: string): Promise<Zones | null> {
  const known = kept.get(code);
  if (known) return known;
  const made = load(code).catch((e: unknown) => {
    kept.delete(code);
    if (!(e instanceof Error && / 404$/.test(e.message))) console.warn('School zones did not come', e);
    return null;
  });
  kept.set(code, made);
  return made;
}
const first = (g: string) => (/^(PK|K)/.test(g) ? 0 : parseInt(g, 10)),
  last = (g: string) => first(g.split('\u2013').at(-1) ?? g);
// Whether one of its schools also has the grades of another level: from kindergarten to 8 there is no middle school.
const covers = (z: Zone, level: number) =>
  z.schools.some((s) => s.grades && first(s.grades) <= MARK[level] && last(s.grades) >= MARK[level]);
export interface ZoneLine {
  level: string;
  text: string; // '' when nothing is known for this level
  full: string; // with the grades of each school
}
export interface Zoned {
  schools: (Zone | null)[]; // the zone of each level
  lines: ZoneLine[]; // one for each level, always
  other: Beside<Zone> | null; // the closest other zone of any level
  known: boolean;
}
// "Blaine" for Blaine Elem School: what is left without the words for what kind of school it is, which its line already says.
const KINDLY =
  / (\(the\)|elementary|elem|es|middle|ms|high|hs|secondary|intermediate|junior|senior|jr|sr|school|sch|education campus)$/i;
export function shortName(name: string) {
  let s = name;
  while (KINDLY.test(s)) s = s.replace(KINDLY, '');
  return s;
}
// All levels in one line: "Barton \u00b7 Justice Page \u00b7 Washburn". A school that has two levels is there once.
export function brief({ schools }: Zoned) {
  const names = schools.map((z, n) => {
    if (!z) return '';
    if (!z.schools.length) return `${LEVELS[n].toLowerCase()} by choice`;
    return schools.findIndex((o) => o?.name === z.name) < n ? '' : z.schools.map((s) => shortName(s.name)).join(' or ');
  });
  return names.filter(Boolean).join(' \u00b7 ');
}
export function zonedFor({ all }: Zones, x: number, y: number): Zoned {
  const levels = LEVELS.map((_, n) => all.filter((z) => z.level === n)),
    own = levels.map((l) => l.find((z) => z === areaAt(l, x, y)) ?? null),
    here = own.filter((z) => z !== null);
  const text = (z: Zone | null, n: number): [text: string, full: string] => {
    const same = here.find((o) => o.level !== n && covers(o, n));
    if (!z) return same ? ['Same school', same.name] : ['', ''];
    return [
      z.name,
      z.schools.map((s) => [s.name, s.grades && `(${s.grades})`].filter(Boolean).join(' ')).join(' or ') || CHOICE,
    ];
  };
  return {
    schools: own,
    lines: own.map((z, n) => {
      const [short, full] = text(z, n);
      return { level: LEVELS[n], text: short, full };
    }),
    // Only zones of a level this spot has one of, and with another school in them: where families choose, a border means little.
    other: beside(
      all.filter((z) => z.schools.length > 0 && own[z.level]?.name !== z.name && !!own[z.level]?.schools.length),
      x,
      y,
    ),
    known: here.length > 0,
  };
}
