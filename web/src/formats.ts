// The map files, as written down in docs/tile-format.md and docs/housing.md: what is in them, and a check that it really is. net.ts asks
// these for every file it opens. A file that does not pass counts as one that could not be loaded. Change the pages, pipeline/ and this together.
import { fields, isBoolean, isNumber, isNumbers, isString, list, maybe, orNull, table, tuple } from './read.ts';
import type { Check } from './read.ts';
import type { Point, Spot } from './types.ts';

// [x, y, dx, dy, dx, dy, ...] in tenths of a metre: the first point, then the step to each next one. `un` in tile-shape.ts unfolds it.
export type Line = number[];
// A business: whole metres in the square, its name, and `shop`, `office` or the amenity.
export type Sign = [x: number, y: number, name: string, category: string];
// height in tenths of a metre, colour of the roof as 0xRRGGBB. shape is a Line around the footprint, but for a row of townhouses (kind 2)
// it is [x, y, length, depth, angle, side], and how many homes there are when overrides.json says so.
export type PlainBuilding = [height: number, kind: 0 | 1 | 2 | 3, colour: number, shape: Line, signs?: Sign[]];
// A type people know by its shape, such as a church or a petrol station. See pipeline/places.py for the types.
export type PlaceBuilding = [
  height: number,
  kind: 4,
  colour: number,
  shape: Line,
  type: string,
  name: string,
  signs: Sign[],
  driveThrough?: number,
];
export type Building = PlainBuilding | PlaceBuilding;
// width in tenths of a metre, name as a position in `names`. path: 1 for feet and bicycles, 2 for a parking aisle, else 0.
export type Road = [width: number, name: number, path: number, line: Line];
// A home sold outside New York. price in $1000, month as "2025-09", kind: 0 house, 1 condo, 2 two to four homes.
export type Sale = [x: number, y: number, price: number, month: string, kind: number, address: string];
// A flat sold in New York, and a building with such flats. floor is 0 when it is not known.
export type FlatSale = [unit: string, floor: number, price: number, month: string];
export type FlatSales = [building: number, floors: number, sales: FlatSale[]];
// A home with a tax record. value in $1000. year and bedrooms are 0 in the public files, which means not included.
export type TaxRecord = [
  x: number,
  y: number,
  value: number,
  year: number,
  bedrooms: number,
  units: number,
  address: string,
];
// 0 water, 1 sand, 2 sea, and its rings.
export type Water = [kind: number, ...rings: number[][]];
// Wall heights and roof shapes from laser scans, for one square. print: of the version of the square it was made for.
export type Measured = [buildings: number, heights: number[], roofs: unknown[], print?: number];
// Where a square lies in a county's pack: first byte, bytes of shapes, bytes of its painted ground.
export type Where = [at: number, shapes: number, painted: number];
// Where its aerial photo lies: first byte, bytes of roof colours, bytes of picture.
export type Shot = [at: number, colours: number, picture: number, print?: number];

// One square of 512 m, as it comes from the file.
export interface SquareFile {
  base: number;
  h: number[];
  b: Building[];
  r: Road[];
  names: string[];
  p: Sign[];
  t: number[];
  w?: string;
  y?: number[];
  s?: FlatSales[];
  v?: TaxRecord[];
  g?: [type: string, x: number, y: number, heading: number, width: number][];
}
// The same with what net.ts adds from other files.
export interface Square extends SquareFile {
  photo?: boolean;
  water?: Water[];
  roofs?: unknown[];
  homes?: { sales: Sale[]; newest: string };
  used?: string; // which sources are in it, see square.ts
}
// A sale as filter.ts and everything that draws sales sees it. null: this record does not say. Left out: its source never says.
export interface SaleRecord {
  of: 'sold';
  price?: number | null;
  month?: string | null;
  home?: number | null;
}
export interface FlatRecord {
  unit: string;
  price: number;
  month: string;
  record: SaleRecord;
}

const isSign: Check<Sign> = tuple(isNumber, isNumber, isString, isString);
const isSigns = list(isSign);
const isBuilding = (x: unknown): x is Building => {
  if (!Array.isArray(x) || !isNumber(x[0]) || !isNumber(x[2]) || !isNumbers(x[3])) return false;
  if (x[1] === 4) return isString(x[4]) && isString(x[5]) && isSigns(x[6]) && (x[7] === undefined || isNumber(x[7]));
  return (x[1] === 0 || x[1] === 1 || x[1] === 2 || x[1] === 3) && (x[4] === undefined || isSigns(x[4]));
};
const isSale: Check<Sale> = tuple(isNumber, isNumber, isNumber, isString, isNumber, isString);
export const isSquare: Check<SquareFile> = fields({
  base: isNumber,
  h: isNumbers,
  b: list(isBuilding),
  r: list(tuple(isNumber, isNumber, isNumber, isNumbers)),
  names: list(isString),
  p: isSigns,
  t: isNumbers,
  w: maybe(isString),
  y: maybe(isNumbers),
  s: maybe(list(tuple(isNumber, isNumber, list(tuple(isString, isNumber, isNumber, isString))))),
  v: maybe(list(tuple(isNumber, isNumber, isNumber, isNumber, isNumber, isNumber, isString))),
  g: maybe(list(tuple(isString, isNumber, isNumber, isNumber, isNumber))),
});

const isSpot: Check<Spot> = tuple(isNumber, isNumber, maybe(isNumber));
const isRings = list(isNumbers);
// The list of a town's squares and streets.
export interface IndexFile {
  tiles: string[];
  sharp?: string[];
  streets: Record<string, Spot>;
  origin: Point;
  zips: Record<string, number[][]>;
  bytes?: { shapes: number; photos: number; sharp: number };
  city?: boolean;
  start?: Spot;
}
export const isIndex: Check<IndexFile> = fields({
  tiles: list(isString),
  sharp: maybe(list(isString)),
  streets: table(isSpot),
  origin: tuple(isNumber, isNumber),
  zips: table(isRings),
  bytes: maybe(fields({ shapes: isNumber, photos: isNumber, sharp: isNumber })),
  city: maybe(isBoolean),
  start: maybe(isSpot),
});
// The list of a county's squares.
export interface CountyFile {
  name: string;
  state: string;
  origin: Point;
  start?: Spot;
  bytes: number;
  squares: Record<string, Where>;
}
export const isCounty: Check<CountyFile> = fields({
  name: isString,
  state: isString,
  origin: tuple(isNumber, isNumber),
  start: maybe(isSpot),
  bytes: isNumber,
  squares: table(tuple(isNumber, isNumber, isNumber)),
});
// When one source was made, for the page about sources.
export interface DateRow {
  what: string;
  source: string;
  date: string;
}
// What a running game knows about its town. `at` holds the squares as numbers, made when first needed.
export interface Index extends IndexFile {
  shots?: Record<string, Shot | undefined>;
  squares?: Record<string, Where>;
  set: Set<string>;
  sharpSet: Set<string>;
  at?: [key: string, i: number, j: number][] | null;
  dates?: DateRow[];
}

// Which files each county has, by kind, and the mark in their names.
export const isVersions: Check<Record<string, Record<string, string>>> = table(table(isString));
const isWater = (x: unknown): x is Water => Array.isArray(x) && isNumber(x[0]) && x.slice(1).every((r) => isNumbers(r));
export const isWaterFile = fields({ squares: maybe(table(list(isWater))) });
export interface SoldFile {
  source?: string;
  url?: string;
  newest?: string;
  squares?: Record<string, Sale[]>;
}
export const isSoldFile: Check<SoldFile> = fields({
  source: maybe(isString),
  url: maybe(isString),
  newest: maybe(isString),
  squares: maybe(table(list(isSale))),
});
const isList = (x: unknown): x is unknown[] => Array.isArray(x);
export const isRoofsFile: Check<{ squares?: Record<string, Measured> }> = fields({
  squares: maybe(table(tuple(isNumber, isNumbers, isList, maybe(isNumber)))),
});
export const isPhotosFile: Check<{ squares?: Record<string, Shot> }> = fields({
  squares: maybe(table(tuple(isNumber, isNumber, isNumber, maybe(isNumber)))),
});

// Typical home values and rents. An area is [value, rent, rings]; null where nobody knows.
export interface ZipPrice {
  value?: number | null;
  rent?: number | null;
}
export interface PricesFile {
  zips: Record<string, ZipPrice>;
  month: string;
  years: string;
  areas: [value: number | null, rent: number | null, rings: number[][]][];
}
export const isPrices: Check<PricesFile> = fields({
  zips: table(fields({ value: maybe(orNull(isNumber)), rent: maybe(orNull(isNumber)) })),
  month: isString,
  years: isString,
  areas: list(tuple(orNull(isNumber), orNull(isNumber), isRings)),
});
// The small map: lines of roads, and the borders of counties and cities as [name, middle, rings]. whole: all of a county is built.
export type Border = [name: string, middle: number[], rings: number[][]];
export interface MapFile {
  town: string;
  main: number[][];
  side: number[][];
  counties: Border[];
  cities: Border[];
  whole?: boolean;
}
const isBorders: Check<Border[]> = list(tuple(isString, isNumbers, isRings));
export const isMap: Check<MapFile> = fields({
  town: isString,
  main: isRings,
  side: isRings,
  counties: isBorders,
  cities: isBorders,
  whole: maybe(isBoolean),
});
export interface AroundFile {
  zips?: Record<string, number[][]>;
  prices?: PricesFile;
  map?: MapFile;
}
export const isAround: Check<AroundFile> = fields({
  zips: maybe(table(isRings)),
  prices: maybe(isPrices),
  map: maybe(isMap),
});

export const isPlaces: Check<Record<string, Spot>> = table(isSpot);
export interface FindFile {
  places: Record<string, Spot>;
  streets: Record<string, Spot>;
}
export const isFind: Check<FindFile> = fields({ places: isPlaces, streets: isPlaces });
// House numbers: a street, its zip, and numbers with their places as addresses.ts unfolds them.
export type Houses = [street: string, zip: string, numbers: number[]];
export const isHouses: Check<Houses[]> = list(tuple(isString, isString, isNumbers));

// Every US town, county and zip code. streets: the mark of the list of US streets.
export type Town = [name: string, state: string, county: string, lat: number, lon: number];
export type Zip = [county: string, lat: number, lon: number];
// A state, and its largest city.
export type State = [name: string, county: string, lat: number, lon: number];
export interface UsPlaces {
  towns?: Town[];
  zips?: Record<string, Zip>;
  counties?: Record<string, string>;
  streets?: string;
  names?: string; // and of the list of names
  states?: Record<string, State>;
  big?: string[]; // large cities, as "Austin, TX"
}
export const isUsPlaces: Check<UsPlaces> = fields({
  towns: maybe(list(tuple(isString, isString, isString, isNumber, isNumber))),
  zips: maybe(table(tuple(isString, isNumber, isNumber))),
  counties: maybe(table(isString)),
  streets: maybe(isString),
  names: maybe(isString),
  states: maybe(table(tuple(isString, isString, isNumber, isNumber))),
  big: maybe(list(isString)),
});

// A piece of the list of US streets: {name: [[county, zip, lowest number, highest], ...]}. Under '' is a number when more letters are needed,
// see pipeline/streets.py.
export type StreetRow = [county: string, zip: string, low: number, high: number];
export type StreetPiece = Record<string, number | StreetRow[]>;
// The same for the names of places. x, y and the way to look are where to stand, in the county's own metres. Under '' is a number when a
// longer start of the name has a finer piece. See pipeline/names.py.
export type NameRow = [county: string, x: number, y: number, heading: number, kind?: number, fame?: number];
export type NamePiece = Record<string, number | NameRow[]>;
const isNames: Check<NameRow[]> = list(tuple(isString, isNumber, isNumber, isNumber, maybe(isNumber), maybe(isNumber)));
export const isNamePiece: Check<NamePiece> = table((x): x is number | NameRow[] => isNumber(x) || isNames(x));
const isRows: Check<StreetRow[]> = list(tuple(isString, isString, isNumber, isNumber));
export const isStreetPiece: Check<StreetPiece> = table((x): x is number | StreetRow[] => isNumber(x) || isRows(x));

// Street lights and the like, a list of numbers per object, see street-objects.ts.
export interface ObjectsFile {
  source: string;
  url: string;
  licence: string;
  types: string[];
  squares: Record<string, number[][]>;
}
export const isObjects: Check<ObjectsFile> = fields({
  source: isString,
  url: isString,
  licence: isString,
  types: list(isString),
  squares: table(isRings),
});

export const isDates: Check<{ rows: DateRow[]; built?: string }> = fields({
  built: maybe(isString),
  rows: list(fields({ what: isString, source: isString, date: isString })),
});

// Data anyone can add as a file, see pipeline/layers.py. on: shown until the rider chooses otherwise.
export type LayerRecord = [x: number, y: number, name: string, value: string];
export interface LayerFile {
  id: string;
  name: string;
  about: string;
  source: string;
  url: string;
  license: string;
  updated: string;
  updated_by: string;
  on: boolean;
  records: LayerRecord[];
}
export const isLayers: Check<LayerFile[]> = list(
  fields({
    id: isString,
    name: isString,
    about: isString,
    source: isString,
    url: isString,
    license: isString,
    updated: isString,
    updated_by: isString,
    on: isBoolean,
    records: list(tuple(isNumber, isNumber, isString, isString)),
  }),
);

// What each source knows about each place, see pipeline/coverage.py. The dates of a Covered are positions in `dates`. null: not known.
export type Covered = [amount: number | null, from: number | null, built: number | null];
export interface CoverSource {
  id: string;
  name: string;
  by: string;
  url: string;
  unit: string;
  about: string;
  part: string | null;
  planned: boolean;
}
export interface CoverPlace {
  name: string;
  state: string;
  in?: string; // the county of a town
  has: Record<string, Covered>; // by the position of the source
}
export interface CoverageFile {
  made: string;
  dates: string[];
  sources: CoverSource[];
  places: Record<string, CoverPlace>;
  shapes: Record<string, number[][]>;
  size: [width: number, height: number];
}
export const isCoverage: Check<CoverageFile> = fields({
  made: isString,
  dates: list(isString),
  sources: list(
    fields({
      id: isString,
      name: isString,
      by: isString,
      url: isString,
      unit: isString,
      about: isString,
      part: orNull(isString),
      planned: isBoolean,
    }),
  ),
  places: table(
    fields({
      name: isString,
      state: isString,
      in: maybe(isString),
      has: table(tuple(orNull(isNumber), orNull(isNumber), orNull(isNumber))),
    }),
  ),
  shapes: table(isRings),
  size: tuple(isNumber, isNumber),
});

// Everyday places for "What's nearby", by kind: [x, y, name, county when it is another one, else 0 or left out]. A park also has its edge: a
// first point and then steps. See pipeline/nearby.py.
export type NearPlace = [x: number, y: number, name: string, county?: string | 0, edge?: number[]];
const isCode = (x: unknown): x is string | 0 => x === 0 || isString(x);
export interface NearFile {
  updated: string;
  kinds: Record<string, NearPlace[]>;
}
export const isNear: Check<NearFile> = fields({
  updated: isString,
  kinds: table(list(tuple(isNumber, isNumber, isString, maybe(isCode), maybe(isNumbers)))),
});
