// What a tax office wrote down about a home: when it was built, how large it and its land are, how many rooms, and its value for tax. Made by pipeline/facts.py, see
// docs/tile-format.md. Asked for when a card opens and not before: the list of a county once, and the piece of the one square with that home.
// Its checks stand here and not in formats.ts, and it is asked for here and not in files.ts, because the start of the game needs nothing of it.
import type { Home, Point } from './types.ts';
import type { Check } from './read.ts';
import { inside } from './buildings/footprint.ts';
import { countyAt, now } from './county.ts';
import { originOf, placeOf } from './files.ts';
import { toLatLon, toLocal } from './geo.ts';
import { gz, part, unzip } from './net.ts';
import {
  between,
  fields,
  isCount,
  isNumber,
  isString,
  list,
  maybe,
  mendFields,
  mending,
  oneOf,
  sift,
  table,
  tuple,
} from './read.ts';
import { S } from './tile-mesh.ts';
import { county } from './town.ts';
const isLink: Check<string> = (x): x is string => isString(x) && /^https?:\/\//.test(x),
  isName: Check<string> = (x): x is string => isString(x) && x.trim() !== '',
  isSlice = tuple(isCount, isCount, isCount);
export interface FactsSource {
  name: string;
  credit?: string; // the exact words it asks for
  url: string;
  licence: string;
  licence_url: string;
  date: string; // of the data, such as 2026-11-12 or 2025
}
export interface FactsFile {
  source: FactsSource;
  match: 'land' | 'point';
  squares: Record<string, [at: number, bytes: number, count: number]>;
  years?: { worth?: number; tax?: number }; // where all of a county is of one year. Else each home has its own
  note?: string; // what the value for tax means there
  lot?: string; // 'outline': measured on the map of the land, not written down
}
const isYear = between(1900, 2200),
  isYears = fields({ worth: maybe(isYear), tax: maybe(isYear) });
// Without whom to credit and how the records were matched, the file is refused.
export const isFacts: Check<FactsFile> = mending(
  fields({
    source: fields({
      name: isName,
      credit: maybe(isString),
      url: isLink,
      licence: isName,
      licence_url: isLink,
      date: isString,
    }),
    match: oneOf('land', 'point'),
    squares: table(isSlice),
    years: maybe(isYears),
    note: maybe(isString),
    lot: maybe(isString),
  }),
  mendFields({
    squares: sift(isSlice),
    years: (x) => (isYears(x) ? x : undefined),
    note: (x) => (isString(x) ? x : undefined),
    lot: (x) => (isString(x) ? x : undefined),
  }),
);
const some = maybe(list(between(0, 1e6))),
  large = maybe(list(between(0, 1e9))),
  isLists = fields({
    x: list(isNumber),
    y: list(isNumber),
    year: some,
    area: some,
    beds: some,
    baths: some,
    storeys: some,
    homes: some,
    lot: large,
    worth: large,
    worth_year: some,
    tax: large,
    tax_year: some,
    address: list(isString),
  });
export interface Piece {
  x: number[];
  y: number[];
  year?: number[];
  area?: number[];
  beds?: number[];
  baths?: number[];
  storeys?: number[];
  homes?: number[];
  lot?: number[];
  worth?: number[];
  worth_year?: number[];
  tax?: number[];
  tax_year?: number[];
  address: string[];
}
// A list with one place too few would give a home the rooms of its neighbour, so then none of them counts.
export const isPiece: Check<Piece> = (x): x is Piece =>
  isLists(x) &&
  [
    ...[x.y, x.year, x.area, x.beds, x.baths, x.storeys, x.homes, x.address],
    ...[x.lot, x.worth, x.worth_year, x.tax, x.tax_year],
  ].every((l) => !l || l.length === x.x.length);
// Dollars, which say nothing without their year.
export interface Dated {
  dollars: number;
  year: number;
}
// 0 and '' are what the record does not say.
export interface HomeRecord {
  year: number;
  area: number; // square feet
  beds: number;
  baths: number;
  stories: number;
  homes: number; // in the building
  lot: number; // square feet of land
  measured: boolean; // that is from the map of the land
  worth: Dated | null; // the value its tax is worked out from
  tax: Dated | null; // for that whole year
  note: string; // what `worth` means there
  address: string;
  sure: boolean; // the address too: the record was matched by the outline of the land
  source: FactsSource;
}
// The record whose point lies in this building, whose corners are in metres from that of its square. put: from metres in the square of the file to those.
export function recordIn(
  p: Piece,
  P: Point[],
  put: (at: Point) => Point,
  { source, match, years, note = '', lot }: FactsFile,
): HomeRecord | null {
  const xs = P.map((c) => c[0]),
    ys = P.map((c) => c[1]),
    [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)],
    here = p.x.flatMap((v, n) => {
      const [x, y] = put([v / 10, p.y[n] / 10]);
      return x >= x0 && x <= x1 && y >= y0 && y <= y1 && inside(P, x, y) ? [n] : [];
    });
  if (here.length !== 1) return null; // two of them: nobody knows which
  const [n] = here,
    of = (l?: number[]) => l?.[n] ?? 0,
    dated = (dollars: number, year: number) => (dollars && year ? { dollars, year } : null);
  return {
    year: of(p.year),
    area: of(p.area),
    beds: of(p.beds),
    baths: of(p.baths),
    stories: of(p.storeys),
    homes: of(p.homes) || 1,
    lot: of(p.lot),
    measured: lot === 'outline',
    worth: dated(of(p.worth), of(p.worth_year) || (years?.worth ?? 0)),
    tax: dated(of(p.tax), of(p.tax_year) || (years?.tax ?? 0)),
    note,
    address: p.address[n],
    sure: match === 'land',
    source,
  };
}
const files = new Map<string, Promise<FactsFile | null>>(),
  pieces = new Map<string, Promise<Piece | null>>();
// A file that did not come is asked for again by the next card.
function keep<D>(all: Map<string, Promise<D | null>>, k: string, load: () => Promise<D | null>) {
  const known = all.get(k);
  if (known) return known;
  const made = load().catch((e: unknown) => {
    if (e instanceof Error && / 404$/.test(e.message)) return null;
    all.delete(k);
    console.warn('What the tax office says about homes did not come', e);
    return null;
  });
  all.set(k, made);
  return made;
}
const fileOf = (code: string) =>
  keep(files, code, async () => {
    const u = (await placeOf(code))('facts', 'facts.json.gz');
    return u ? gz(u, isFacts) : null;
  });
// Whether this county has such records. Online the list of files knows, before a card is painted. On your own computer only the file itself does.
export const hasRecords = async (code: string) => {
  const u = code && (await placeOf(code))('facts', 'facts.json.gz');
  return !!u && (u.startsWith('us/') || (await fileOf(code)) !== null);
};
// The square of its county that a home is in, and how to get from there to the square of this page. A county next door counts from another middle.
async function squareOf({ t, at }: Home, code: string) {
  const { beyond } = now;
  if (!beyond || code === county) return { i: t.i, j: t.j, put: (p: Point): Point => p };
  const origin = await originOf(code);
  if (!origin) return null;
  const [i, j] = toLocal(...toLatLon(...at), origin).map((v) => Math.floor(v / S));
  return {
    i,
    j,
    put: ([x, y]: Point): Point => {
      const [a, b] = beyond.move.spot(code, [x + i * S, y + j * S]);
      return [a - t.i * S, b - t.j * S];
    },
  };
}
// null: there is no record of this home, or it did not come.
export async function recordOf(q: Home): Promise<HomeRecord | null> {
  const code = countyAt(...q.at);
  if (!code) return null;
  const file = await fileOf(code),
    square = file && (await squareOf(q, code).catch(() => null));
  if (!square) return null;
  const key = `${square.i}_${square.j}`;
  if (!Object.hasOwn(file.squares, key)) return null;
  const [at, bytes] = file.squares[key],
    piece = await keep(pieces, `${code}/${key}`, async () => {
      const u = (await placeOf(code))('facts', 'facts.pack');
      return u ? unzip(await part(u, at, bytes), isPiece, `${u} ${key}`) : null;
    });
  return piece && recordIn(piece, q.P, square.put, file);
}
