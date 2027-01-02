// Who lives around a home, roughly: the numbers of the US Census for the census tract it stands in, which is about 4,000 people, and never
// for one home. Made by pipeline/us_people.py, one small file for a county, asked for when a card opens. Race and ethnicity are in a file of
// their own, which is only asked for once somebody turned them on: see docs/around-here.md, also for what may never be made of these
// numbers. Its checks stand here because the start of the game needs nothing of it.
import type { Area } from './areas.ts';
import type { Check } from './read.ts';
import type { Point } from './types.ts';
import { area, areaAt, toBorder } from './areas.ts';
import { now, unpack } from './county.ts';
import { ui } from './config.ts';
import { placeOf } from './files.ts';
import { gz } from './net.ts';
import { fields, isCount, isNumber, isString, list, orNull, table } from './read.ts';
import { DATA, county, town } from './town.ts';
type Column = (number | null)[];
// places: codes of the Census, first the counties with five digits, then their tracts. Every list has one number for each place, in that order.
export interface Numbers {
  source: string;
  url: string;
  years: string;
  places: string[];
  values: Record<string, Column>; // null: the Census is too unsure, see the limits in pipeline/us_people.py
  margins: Record<string, Column>; // null beside a value: it is at the open end of its scale, such as $250,000 and more
}
export interface PeopleFile extends Numbers {
  names: string[]; // of the counties
  land: number[]; // hectares of each tract
  rings: number[][][]; // of each tract
}
const isColumns = table(list(orNull(isNumber))),
  parts = { source: isString, url: isString, years: isString, places: list(isString) },
  isPlain = fields({ ...parts, values: isColumns, margins: isColumns }),
  // A list that is too short would give a home the numbers of somewhere else, so then the whole file is refused.
  fits = ({ places, values, margins }: Numbers) =>
    Object.entries(values).every(
      ([k, v]) => v.length === places.length && Object.hasOwn(margins, k) && margins[k].length === places.length,
    );
export const isEthnicity: Check<Numbers> = (x): x is Numbers => isPlain(x) && fits(x);
const isShapes = fields({
  names: list(isString),
  land: list(isCount),
  rings: list(list((x): x is number[] => list(isNumber)(x) && x.length % 2 === 0)),
});
export const isPeople: Check<PeopleFile> = (x): x is PeopleFile =>
  isEthnicity(x) &&
  isShapes(x) &&
  x.land.length === x.rings.length &&
  x.names.length + x.rings.length === x.places.length;
interface Tract extends Area {
  land: number;
}
export interface People extends Numbers {
  counties: Map<string, string>; // code: name
  tracts: Tract[]; // the name is the code
}
// In metres of this page. put: from those of the county.
export function readPeople({ names, land, rings, ...d }: PeopleFile, put: (p: Point) => Point): People {
  return {
    ...d,
    counties: new Map(names.map((n, i) => [d.places[i], n])),
    tracts: rings.map((r, i) => ({
      ...area(
        d.places[names.length + i],
        r.map((line) => unpack(line).map(put)),
      ),
      land: land[i],
    })),
  };
}
const SHORE = 300; // metres: the borders end at the water, and a house on a pier is still of that place
// The tract a spot is in. null where there is none.
export function tractAt({ tracts }: People, x: number, y: number): Tract | null {
  const own = areaAt(tracts, x, y);
  if (own) return tracts.find((t) => t === own) ?? null;
  let best: Tract | null = null,
    most = SHORE;
  for (const t of tracts) {
    const [a, b, c, d] = t.box;
    if (Math.max(a - x, x - c, b - y, y - d) > most) continue;
    const far = toBorder(t, x, y);
    if (far < most) [best, most] = [t, far];
  }
  return best;
}
// "Census tract 83.05" for 13089008305.
export const tractName = (code: string) => `Census tract ${Number(code.slice(5)) / 100}`;

// One line of the table. here, there: what it says about the area and about its county. bar, mark: the same as shares of a hundred.
export interface Line {
  label: string;
  here: string;
  margin: string; // '' when there is none
  there: string;
  bar: number | null;
  mark: number | null;
}
export interface Group {
  title: string;
  lines: Line[];
}
export const UNSURE = 'not known';
type Row = [key: string, label: string];
type Say = (n: number, open: boolean) => string;
const dollars = (n: number) => (n < 100 ? `$${n * 100}` : `$${Math.round(n / 10)}K`),
  year: Say = (n) => String(n);
// Numbers that are no share of a hundred: how they read, and what the open ends of their scale are called by the Census.
const SAY: Record<string, { say: Say; more: (n: number) => string } | undefined> = {
  age: { say: (n) => String(Math.round(n / 10)), more: (n) => String(Math.max(1, Math.round(n / 10))) },
  size: { say: (n) => (n / 10).toFixed(1), more: (n) => (Math.max(1, n) / 10).toFixed(1) },
  moved: {
    say: (n, open) => {
      if (!open) return String(n);
      return n < 2000 ? `${n} or before` : `${n - 1} or later`;
    },
    more: (n) => year(Math.max(1, n), false),
  },
  built: {
    say: (n, open) => {
      if (!open) return String(n);
      return n < 1950 ? `${n + 1} or before` : `${n - 1} or later`;
    },
    more: (n) => year(Math.max(1, n), false),
  },
  income: {
    say: (n, open) => {
      if (!open) return dollars(n);
      return n > 1000 ? `over ${dollars(n)}` : `under ${dollars(n)}`;
    },
    more: dollars,
  },
  rent: {
    say: (n, open) => {
      if (!open) return `${n}%`;
      return n > 30 ? `over ${n - 1}%` : `under ${n + 1}%`;
    },
    more: (n) => String(Math.max(1, n)),
  },
};
const at = (c: Record<string, Column>, key: string, i: number) => (Object.hasOwn(c, key) ? (c[key][i] ?? null) : null);
function words(d: Numbers, key: string, i: number): [text: string, margin: string, n: number | null] {
  const n = at(d.values, key, i),
    m = at(d.margins, key, i),
    own = Object.hasOwn(SAY, key) ? SAY[key] : undefined;
  if (n === null) return [UNSURE, '', null];
  if (!own) return [`${n}%`, m === null ? '' : `\u00b1${Math.max(1, m)}`, n];
  return [own.say(n, m === null), m === null ? '' : `\u00b1${own.more(m)}`, key === 'rent' ? n : null];
}
// Where a tract and its county are in the lists.
function spots(d: Numbers, code: string): [here: number, there: number] {
  return [d.places.indexOf(code), d.places.indexOf(code.slice(0, 5))];
}
function lines(d: Numbers, code: string, rows: Row[]): Line[] {
  const [i, j] = spots(d, code);
  return rows.map(([key, label]) => {
    const [here, margin, bar] = words(d, key, i),
      [there, , mark] = words(d, key, j);
    return { label, here, margin, there, bar, mark };
  });
}
const ROWS: [title: string, rows: Row[]][] = [
  ['Own or rent', [['own', 'Own their home']]],
  [
    'Ages',
    [
      ['age', 'Median age'],
      ['under18', 'Under 18'],
      ['to34', '18 to 34'],
      ['to64', '35 to 64'],
      ['over65', '65 and over'],
    ],
  ],
  [
    'Households',
    [
      ['size', 'People per home'],
      ['alone', 'Living alone'],
      ['family', 'Couple with children'],
      ['couple', 'Couple without'],
      ['parent', 'Single parent'],
      ['others', 'Relatives, housemates'],
    ],
  ],
  [
    'Moved in',
    [
      ['moved', 'Half moved in by'],
      ['since2020', '2020 or later'],
      ['since2010', '2010 to 2019'],
      ['before2010', '2009 or before'],
    ],
  ],
  [
    'Homes built',
    [
      ['built', 'Half built by'],
      ['built2000', '2000 or later'],
      ['built1960', '1960 to 1999'],
      ['older', '1959 or before'],
    ],
  ],
  [
    'Income and rent, medians',
    [
      ['income', 'Household income'],
      ['rent', 'Income spent on rent'],
    ],
  ],
  [
    'Way to work',
    [
      ['car', 'Car, truck or van'],
      ['transit', 'Public transit'],
      ['foot', 'Walk or bicycle'],
      ['home', 'Work from home'],
      ['ways', 'Other'],
    ],
  ],
];
export const groups = (d: Numbers, code: string): Group[] =>
  ROWS.map(([title, rows]) => ({ title, lines: lines(d, code, rows) }));
// The categories, words and order of the Census, table B03002. Never by size: that would be a ranking.
const ETHNICITY: [title: string, rows: Row[]][] = [
  [
    'Not Hispanic or Latino',
    [
      ['white', 'White alone'],
      ['black', 'Black or African American alone'],
      ['native', 'American Indian and Alaska Native alone'],
      ['asian', 'Asian alone'],
      ['pacific', 'Native Hawaiian and Other Pacific Islander alone'],
      ['other', 'Some other race alone'],
      ['two', 'Two or more races'],
    ],
  ],
  ['Hispanic or Latino', [['hispanic', 'Hispanic or Latino, of any race']]],
];
export const ethnicGroups = (d: Numbers, code: string): Group[] =>
  ETHNICITY.map(([title, rows]) => ({ title, lines: lines(d, code, rows) }));
// The line on the closed card, the longest first: the card takes the one that fits.
export function brief(d: Numbers, code: string): string[] {
  const [i] = spots(d, code),
    some = (key: string, text: (t: string) => string) => {
      const [t, , n] = words(d, key, i);
      return t === UNSURE ? [] : [text(n === null ? t : `${n}%`)];
    },
    first = [...some('own', (t) => `${t} own`), ...some('age', (t) => `median age ${t}`)],
    since = some('moved', (t) => (/^\d+$/.test(t) ? `half here since ${t}` : '')).filter(Boolean);
  if (!first.length && !since.length) return [UNSURE];
  const two = first.join(', ');
  return first.length ? [[...first, ...since].join(', '), two, two.replace('median ', '')] : [since.join()];
}
const roughly = (n: number) => (n < 1000 ? n : Math.round(n / 100) * 100).toLocaleString('en-US');
// What stands over the table, short enough to be read.
export function intro(d: People, t: Tract) {
  const people = at(d.values, 'people', spots(d, t.name)[0]);
  return `About an area${people === null ? '' : ` of ${roughly(people)} people`}, not about this home. \u00b1 is the margin of error.`;
}
// Which area it is and how large, for below the table.
export function about(d: People, t: Tract, metric = ui.units !== 'mph') {
  const land = metric ? t.land / 100 : t.land / 259,
    size = `${land < 10 ? Math.max(0.1, land).toFixed(1) : Math.round(land).toLocaleString('en-US')} ${metric ? 'km\u00b2' : 'square miles'}`;
  return `The area is ${tractName(t.name)}, ${d.counties.get(t.name.slice(0, 5)) ?? ''}, ${size}.`;
}

const fileOf = async (code: string, kind: string) => {
  const own = town === 'local' ? null : `${DATA}${kind}.json.gz`;
  return code ? (await placeOf(code))(kind, `${kind}.json.gz`) : own;
};
// Whether there is a file for this county, without asking for it.
export const hasPeople = async (code: string) => (await fileOf(code, 'people')) !== null;
// Each asks once. null where there is no such file, or it did not come: then the next question asks again.
function once<D>(load: (code: string) => Promise<D | null>) {
  const kept = new Map<string, Promise<D | null>>();
  return (code: string): Promise<D | null> => {
    const known = kept.get(code);
    if (known) return known;
    const made = load(code).catch((e: unknown) => {
      kept.delete(code);
      if (!(e instanceof Error && / 404$/.test(e.message))) console.warn('The numbers of the Census did not come', e);
      return null;
    });
    kept.set(code, made);
    return made;
  };
}
export const people = once(async (code) => {
  const u = await fileOf(code, 'people');
  if (!u) return null;
  const file = await gz(u, isPeople),
    { beyond } = now;
  return readPeople(file, ([x, y]) => {
    if (!beyond || !code || code === county) return [x, y];
    const [a, b] = beyond.move.spot(code, [x, y]);
    return [a, b];
  });
});
const ethnic = once(async (code) => {
  const u = await fileOf(code, 'ethnicity');
  return u ? gz(u, isEthnicity) : null;
});
// Nothing is asked for while the switch is off, whoever calls.
export const ethnicity = (code: string): Promise<Numbers | null> =>
  ui.ethnicity ? ethnic(code) : Promise.resolve(null);
