// The map files, as written down in docs/tile-format.md and docs/housing.md: what is in them, and a check that it really is. net.ts asks
// these for every file it opens. What does not pass is mended by leaving out the bad parts, and when that is not enough the file counts as one
// that could not be loaded. Each rule is there because of code that reads the value: docs/tile-format.md names it. Change the pages,
// pipeline/ and this together.
import {
  between,
  fields,
  isBoolean,
  isCount,
  isNumber,
  isNumbers,
  isObject,
  isString,
  list,
  maybe,
  mendFields,
  mending,
  oneOf,
  orNull,
  saved,
  sift,
  spare,
  table,
  tuple,
} from './read.ts';
import type { Check, Mend } from './read.ts';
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
// 0 water, 1 sand, 2 sea, and its rings. 3 the jets of fountains, one ring of points.
export type Water = [kind: number, ...rings: number[][]];
// Wall heights and roof shapes from laser scans, for one square. print: of the version of the square it was made for.
export type Measured = [buildings: number, heights: number[], roofs: number[], print?: number];
// Where a square lies in a county's pack: first byte, bytes of shapes, bytes of its painted ground.
export type Where = [at: number, shapes: number, painted: number];
// Where its aerial photo lies: first byte, bytes of roof colours, bytes of picture.
export type Shot = [at: number, colours: number, picture: number, print?: number];

// What the map says about the looks of a building: its place in `b`, its walls as 0xRRGGBB or -1, 1 for glass, 1 for a hotel or casino.
export type Looks = [building: number, colour: number, glass: number, hotel: number];
// One square of 512 m, as it comes from the file.
export interface SquareFile {
  base: number;
  h: number[];
  b: Building[];
  r: Road[];
  names: string[];
  p: Sign[];
  t: number[];
  sw?: string; // the sidewalks of each road in `r`, see sidewalks.ts. Shorter than `r` when nothing is known of the last ones
  w?: string;
  c?: Looks[];
  a?: Line[]; // streets for feet with a roof over them
  y?: number[];
  s?: FlatSales[];
  v?: TaxRecord[];
  g?: [type: string, x: number, y: number, heading: number, width: number][];
}
// The trees of a laser scan in one square. boxes: where the scan looked, [x0, y0, x1, y1] in metres. Within them no tree is a guess. trees: x, y,
// height and width of the crown of one after another, in metres.
export interface Scan {
  boxes: [x0: number, y0: number, x1: number, y1: number][];
  trees: number[];
  flown?: string; // the year of the scan, when all of it is from one
}
// The sales of one county in a square. A square on a county line has those of both, each with a newest month of its own.
export interface CountySales {
  sales: Sale[];
  newest: string;
}
// The same with what net.ts adds from other files.
export interface Square extends SquareFile {
  photo?: boolean;
  water?: Water[];
  beside?: Water[]; // the sea in the squares around it, in metres of this one. Not in the file: see besides() in level.ts
  roofs?: unknown[];
  homes?: CountySales[];
  used?: string; // which sources are in it, see square.ts
  county?: string; // when it is another one than the page was opened with
  scan?: Scan; // real trees, which stand in place of those in `t`
}
// The newest month of a place's sales, as "2025-09", '' when it is not known. One for all its records, so it can still rise while New York loads.
export interface Since {
  newest: string;
}
// A sale as filter.ts and everything that draws sales sees it. null: this record does not say. Left out: its source never says.
export interface SaleRecord {
  of: 'sold';
  since: Since; // what its age counts back from
  price?: number | null;
  month?: string | null;
  home?: number | null;
  // What the tax office says of the home, once home-lens.ts has asked.
  year?: number | null;
  size?: number | null;
  beds?: number | null;
}
export interface FlatRecord {
  unit: string;
  floor: number; // 0 when it is not known
  price: number;
  month: string;
  record: SaleRecord;
}

// Limits. They are far outside anything real. What they keep out is a broken number that would hold up the page, since the work for a wall or
// a road grows with its size.
const POINTS = 33 * 33, // heights in a square
  FAR = 2e5, // dm from the corner of a square: 20 km
  TALL = 2e4, // dm: 2 km
  WIDE = 1e3, // dm: 100 m, for a road
  LEVEL = 1e7, // dm above or below the sea. This wide because the source has broken spots: one square in California is at -195253
  HOMES = 1e3; // in one row
const isHeight = between(0, TALL),
  isColour = (x: unknown) => isCount(x) && x <= 0xffffff,
  isMonth = (x: unknown): x is string => isString(x) && /^\d{4}-(0[1-9]|1[0-2])$/.test(x);
// x, y, x, y, ...: every x has its y.
const isPairs = (x: unknown): x is number[] => isNumbers(x) && x.length % 2 === 0;
const isRings = list(isPairs);
// A Line that stays near its square. Each step counts from the point before it, so one bad number moves all that follow.
const isLine = (x: unknown): x is Line => {
  if (!isPairs(x)) return false;
  let a = 0,
    b = 0;
  for (let i = 0; i < x.length; i += 2) {
    a += x[i];
    b += x[i + 1];
    if (Math.abs(a) > FAR || Math.abs(b) > FAR) return false;
  }
  return true;
};
const isSign: Check<Sign> = tuple(isNumber, isNumber, isString, isString);
const isSigns = list(isSign);
const isAway = between(-FAR, FAR),
  isSize = between(1, FAR),
  isRow = tuple(isAway, isAway, isSize, isSize, isNumber, oneOf(1, -1), maybe(between(1, HOMES)));
const noneOr = (is: (x: unknown) => boolean) => (x: unknown) => x === undefined || is(x);
const areSigns = noneOr(isSigns),
  isThrough = noneOr(isNumber);
// What comes after the height, the kind and the colour. A place needs a point to measure from, the rest is not drawn without an outline.
const isPlain = (x: unknown[]) => isLine(x[3]) && areSigns(x[4]),
  isRowOf = (x: unknown[]) => isRow(x[3]) && areSigns(x[4]),
  isPlace = (x: unknown[]) =>
    isLine(x[3]) && x[3].length > 0 && isString(x[4]) && isString(x[5]) && isSigns(x[6]) && isThrough(x[7]),
  KINDS = [isPlain, isPlain, isRowOf, isPlain, isPlace];
const isBuilding = (x: unknown): x is Building =>
  Array.isArray(x) && isHeight(x[0]) && isColour(x[2]) && isCount(x[1]) && x[1] < KINDS.length && KINDS[x[1]](x);
const isRoad: Check<Road> = tuple(between(0, WIDE), isCount, isNumber, isLine);
const isFlats: Check<FlatSales> = tuple(isCount, between(1, TALL), list(tuple(isString, isNumber, isNumber, isMonth)));
const isTax: Check<TaxRecord> = tuple(isNumber, isNumber, isNumber, isNumber, isNumber, isNumber, isString);
// Trees stand on a grid of 256 x 256 cells.
const isTrees = (x: unknown): x is number[] => isPairs(x) && x.every((v) => v >= 0 && v < 256);
const isProp: Check<[type: string, x: number, y: number, heading: number, width: number]> = tuple(
  isString,
  isNumber,
  isNumber,
  isNumber,
  isNumber,
);
const isLooks: Check<Looks> = tuple(
  isCount,
  (x: unknown): x is number => x === -1 || isColour(x),
  oneOf(0, 1),
  oneOf(0, 1),
);
const isSquareParts: Check<SquareFile> = fields({
  base: isNumber,
  h: isNumbers,
  b: list(isBuilding),
  r: list(isRoad),
  names: list(isString),
  p: isSigns,
  t: isTrees,
  sw: maybe(isString),
  w: maybe(isString),
  c: maybe(list(isLooks)),
  a: maybe(list(isLine)),
  y: maybe(isNumbers),
  s: maybe(list(isFlats)),
  v: maybe(list(isTax)),
  g: maybe(list(isProp)),
});
// The ground is there, all of it, at heights that can be drawn.
function isGround({ base, h }: SquareFile) {
  let level = base;
  for (const step of h) {
    level += step;
    if (Math.abs(level) > LEVEL) return false;
  }
  return h.length === POINTS;
}
// Lists that go by a building's place have one thing for each, and what points at a building or a name finds it.
const agrees = ({ b, r, names, w, c, y, s, sw }: SquareFile) =>
  (sw === undefined || sw.length <= r.length) &&
  (c === undefined || c.every(([n]) => n < b.length)) &&
  (w === undefined || w.length === b.length) &&
  (y === undefined || y.length === b.length) &&
  (s === undefined || s.every(([n]) => n < b.length)) &&
  r.every(([, name]) => name < names.length);
// A building that cannot be used leaves an empty spot, because other lists and files go by a building's place. Nothing is drawn there.
// A bad height, colour or sign is no reason for that. The real files have a house of 3,285 m and one of -3 m.
const USUAL = 60, // dm: two floors
  GREY = 0x808080;
const nothing = (): PlainBuilding => [0, 0, 0, []];
const mendBuilding: Mend = (x) => {
  if (!Array.isArray(x)) return x;
  const at = x[1] === 4 ? 6 : 4,
    signs: unknown = sift(isSign)(x[at]),
    copy: unknown[] = x.slice();
  if (!isHeight(x[0])) copy[0] = USUAL;
  if (!isColour(x[2])) copy[2] = GREY;
  copy[at] = Array.isArray(signs) ? signs : [];
  return copy;
};
const isMendable = mending(isBuilding, mendBuilding);
// The sidewalks go by the places of the roads, so they only count while none of those had to go.
const walksFor = ({ r, sw }: Record<string, unknown>, good: unknown) =>
  isString(sw) && Array.isArray(r) && Array.isArray(good) && good.length === r.length && sw.length <= r.length
    ? sw
    : undefined;
// Without its ground, its buildings or its roads there is no square. All else can go.
const mendSquare: Mend = (x) => {
  if (!isObject(x) || !Array.isArray(x.b) || !list(isString)(x.names)) return x;
  const { names } = x,
    count = x.b.length,
    fits = (v: unknown) => (isString(v) || isNumbers(v)) && v.length === count,
    here = (v: unknown): v is FlatSales => isFlats(v) && v[0] < count,
    looks = (v: unknown): v is Looks => isLooks(v) && v[0] < count,
    some = (is: Check<unknown>, v: unknown) => (Array.isArray(v) ? sift(is)(v) : undefined);
  // '' is the name of a road without one.
  const nameless = names.includes('') ? names.indexOf('') : names.length,
    roads = sift(isRoad)(x.r);
  return {
    ...x,
    names: nameless < names.length ? names : [...names, ''],
    b: x.b.map((b) => saved(isMendable, b) ?? nothing()),
    r: list(isRoad)(roads) ? roads.map((r) => (r[1] < names.length ? r : [r[0], nameless, r[2], r[3]])) : roads,
    p: some(isSign, x.p) ?? [],
    t: isTrees(x.t) ? x.t : [],
    sw: walksFor(x, roads),
    w: fits(x.w) ? x.w : undefined,
    c: some(looks, x.c),
    a: some(isLine, x.a),
    y: fits(x.y) ? x.y : undefined,
    s: some(here, x.s),
    v: some(isTax, x.v),
    g: some(isProp, x.g),
  };
};
export const isSquare: Check<SquareFile> = mending(
  (x): x is SquareFile => isSquareParts(x) && isGround(x) && agrees(x),
  mendSquare,
);

const isSpot: Check<Spot> = tuple(isNumber, isNumber, maybe(isNumber));
const isSpots = table(isSpot);
// [latitude, longitude]. At the poles the map has no end.
const isOrigin: Check<Point> = tuple(between(-89, 89), between(-180, 180));
// The name of a square is where it lies: "12_-3".
const isKey = (x: unknown): x is string => isString(x) && /^-?\d+_-?\d+$/.test(x);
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
const isBytes = fields({ shapes: isNumber, photos: isNumber, sharp: isNumber });
export const isIndex: Check<IndexFile> = mending(
  fields({
    tiles: list(isKey),
    sharp: maybe(list(isKey)),
    streets: isSpots,
    origin: isOrigin,
    zips: table(isRings),
    bytes: maybe(isBytes),
    city: maybe(isBoolean),
    start: maybe(isSpot),
  }),
  mendFields({
    tiles: sift(isKey),
    sharp: sift(isKey),
    streets: sift(isSpot),
    zips: sift(isRings),
    bytes: spare(isBytes),
    city: spare(isBoolean),
    start: spare(isSpot),
  }),
);
// The list of a county's squares.
export interface CountyFile {
  name: string;
  state: string;
  origin: Point;
  start?: Spot;
  bytes: number;
  squares: Record<string, Where>;
}
const isWhere: Check<Where> = tuple(isCount, isCount, isCount),
  isSquares = table(isWhere);
export const isCounty: Check<CountyFile> = mending(
  fields({
    name: isString,
    state: isString,
    origin: isOrigin,
    start: maybe(isSpot),
    bytes: isNumber,
    squares: (x): x is Record<string, Where> => isSquares(x) && Object.keys(x).every(isKey),
  }),
  mendFields({
    start: spare(isSpot),
    squares: (x) =>
      isObject(x) ? Object.fromEntries(Object.entries(x).filter(([k, v]) => isKey(k) && isWhere(v))) : x,
  }),
);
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

// Which counties lie around each county, in the order of its small map. See pipeline/beside.py.
export const isBeside: Check<Record<string, string[] | undefined>> = table(list(isString));
// Which files each county has, by kind, and the mark in their names.
export const isVersions: Check<Record<string, Record<string, string>>> = table(table(isString));
// A shape of a kind we don't know is left out. Drawing it as water could flood a street.
const WATERS: unknown[] = [0, 1, 2, 3];
const isWater = (x: unknown): x is Water =>
  Array.isArray(x) && WATERS.includes(x[0]) && x.slice(1).every((r) => isPairs(r));
const isWaters = list(isWater);
export const isWaterFile = mending(
  fields({ squares: maybe(table(isWaters)) }),
  mendFields({ squares: sift(mending(isWaters, sift(isWater))) }),
);
export interface SoldFile {
  source?: string;
  url?: string;
  newest?: string;
  squares?: Record<string, Sale[]>;
}
const isSale: Check<Sale> = tuple(isNumber, isNumber, isNumber, isMonth, isNumber, isString),
  isSales = list(isSale);
export const isSoldFile: Check<SoldFile> = mending(
  fields({
    source: maybe(isString),
    url: maybe(isString),
    newest: maybe(isString),
    squares: maybe(table(isSales)),
  }),
  mendFields({
    source: spare(isString),
    url: spare(isString),
    newest: spare(isString),
    squares: sift(mending(isSales, sift(isSale))),
  }),
);
// One height and one roof for each building it says there are. square.ts compares that number, and the print, with the square itself.
const isMeasuredParts: Check<Measured> = tuple(isCount, list(isHeight), list(isCount), maybe(isNumber));
const isMeasured = (x: unknown): x is Measured => isMeasuredParts(x) && x[1].length === x[0] && x[2].length === x[0];
// flown: the year of the scan, for whoever shows it. It is looked at there.
export interface RoofsFile {
  squares?: Record<string, Measured>;
  flown?: unknown;
}
export const isRoofsFile: Check<RoofsFile> = mending(
  fields({ squares: maybe(table(isMeasured)) }),
  mendFields({ squares: sift(isMeasured) }),
);
// Three bytes of colour for each building.
const isColours = (x: unknown): x is number => isCount(x) && x % 3 === 0;
const isShot: Check<Shot> = tuple(isCount, isColours, isCount, maybe(isNumber));
export const isPhotosFile: Check<{ squares?: Record<string, Shot> }> = mending(
  fields({ squares: maybe(table(isShot)) }),
  mendFields({ squares: sift(isShot) }),
);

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
const isZipPrice: Check<ZipPrice> = fields({ value: maybe(orNull(isNumber)), rent: maybe(orNull(isNumber)) }),
  isArea: Check<PricesFile['areas'][number]> = tuple(orNull(isNumber), orNull(isNumber), isRings);
export const isPrices: Check<PricesFile> = mending(
  fields({ zips: table(isZipPrice), month: isString, years: isString, areas: list(isArea) }),
  mendFields({ zips: sift(isZipPrice), areas: sift(isArea) }),
);
// The small map: lines of roads, and the borders of counties and cities as [name, middle, rings]. whole: all of a county is built.
export type Border = [name: string, middle: Point, rings: number[][]];
export interface MapFile {
  town: string;
  main: number[][];
  side: number[][];
  counties: Border[];
  cities: Border[];
  whole?: boolean;
}
const isBorder: Check<Border> = tuple(isString, tuple(isNumber, isNumber), isRings),
  isBorders = list(isBorder);
// The first county is the one we are in, so none of them is left out: the next one would take its place.
export const isMap: Check<MapFile> = mending(
  fields({
    town: isString,
    main: isRings,
    side: isRings,
    counties: (x): x is Border[] => isBorders(x) && x.length > 0,
    cities: isBorders,
    whole: maybe(isBoolean),
  }),
  mendFields({ main: sift(isPairs), side: sift(isPairs), cities: sift(isBorder), whole: spare(isBoolean) }),
);
export interface AroundFile {
  zips?: Record<string, number[][]>;
  prices?: PricesFile;
  map?: MapFile;
}
export const isAround: Check<AroundFile> = mending(
  fields({ zips: maybe(table(isRings)), prices: maybe(isPrices), map: maybe(isMap) }),
  mendFields({ zips: sift(isRings), prices: spare(isPrices), map: spare(isMap) }),
);

export const isPlaces: Check<Record<string, Spot>> = mending(isSpots, sift(isSpot));
export interface FindFile {
  places: Record<string, Spot>;
  streets: Record<string, Spot>;
}
export const isFind: Check<FindFile> = mending(
  fields({ places: isSpots, streets: isSpots }),
  mendFields({ places: sift(isSpot), streets: sift(isSpot) }),
);
// House numbers: a street, its zip, and its pieces, seven numbers each: [first number, step to the last one, side of the street, x, y, x, y].
// Side is 0 for the left and 1 for the right. See addresses.ts.
export type Houses = [street: string, zip: string, numbers: number[]];
const PIECE = 7,
  SIDE = 2;
const isPieces = (x: unknown): x is number[] => {
  if (!isNumbers(x) || x.length % PIECE) return false;
  for (let i = SIDE; i < x.length; i += PIECE) if (x[i] !== 0 && x[i] !== 1) return false;
  return true;
};
const isStreetHouses: Check<Houses> = tuple(isString, isString, isPieces);
export const isHouses: Check<Houses[]> = mending(list(isStreetHouses), sift(isStreetHouses));

// Exact house numbers, where a county publishes them: whom to credit, and where each piece lies in the pack. See docs/tile-format.md.
export interface PointsSource {
  name: string;
  url: string;
  licence: string;
  licence_url: string;
  edited: string;
}
export type Slice = [at: number, bytes: number];
export interface PointsFile {
  source: PointsSource;
  count: number;
  pieces: Record<string, Slice>;
}
// These end up as links on the page.
const isLink = (x: unknown): x is string => isString(x) && /^https?:\/\//.test(x),
  isName = (x: unknown): x is string => isString(x) && x.trim() !== '';
const isSlice = (x: unknown): x is Slice => tuple(isCount, isCount)(x) && x[1] > 0;
// Without a source to credit the numbers may not be shown, so then the file is refused.
export const isPointsFile: Check<PointsFile> = mending(
  fields({
    source: fields({ name: isName, url: isLink, licence: isName, licence_url: isLink, edited: isString }),
    count: isCount,
    pieces: table(isSlice),
  }),
  mendFields({ pieces: sift(isSlice) }),
);
// A street with its exact numbers. Each value is the step from the one before it, the first from 0. exactStreet in addresses.ts adds them up.
export type Exact = [street: string, zip: string, numbers: number[], xs: number[], ys: number[]];
const AFAR = 1e6, // metres from the county's origin. The largest county is half as wide
  HIGHEST = 999999; // six digits, as many as can be typed
const isSteps = (x: unknown, low: number, high: number): x is number[] => {
  if (!Array.isArray(x)) return false;
  let sum = 0;
  return x.every((step: unknown) => {
    if (!isNumber(step) || !Number.isInteger(step)) return false;
    sum += step;
    return sum >= low && sum <= high;
  });
};
const isExact = (x: unknown): x is Exact => {
  if (!Array.isArray(x)) return false;
  const [name, zip, numbers, xs, ys] = x.map((v: unknown) => v);
  return (
    isName(name) &&
    isString(zip) &&
    isSteps(numbers, 1, HIGHEST) &&
    isSteps(xs, -AFAR, AFAR) &&
    isSteps(ys, -AFAR, AFAR) &&
    numbers.length === xs.length &&
    numbers.length === ys.length
  );
};
export const isExactPiece: Check<Exact[]> = mending(list(isExact), sift(isExact));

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
const isTown: Check<Town> = tuple(isString, isString, isString, isNumber, isNumber),
  isZip: Check<Zip> = tuple(isString, isNumber, isNumber),
  isState: Check<State> = tuple(isString, isString, isNumber, isNumber);
const isUsParts: Check<UsPlaces> = fields({
  towns: maybe(list(isTown)),
  zips: maybe(table(isZip)),
  counties: maybe(table(isString)),
  streets: maybe(isString),
  names: maybe(isString),
  states: maybe(table(isState)),
  big: maybe(list(isString)),
});
const mendUs = mendFields({
  towns: sift(isTown),
  zips: sift(isZip),
  counties: sift(isString),
  streets: spare(isString),
  names: spare(isString),
  states: sift(isState),
  big: sift(isString),
});
// A town or a zip code in a county that is not on the list would stop the search box.
export const isUsPlaces: Check<UsPlaces> = mending(
  (x): x is UsPlaces => {
    if (!isUsParts(x)) return false;
    const { towns = [], zips = {}, counties = {} } = x,
      known = (code: string) => Object.hasOwn(counties, code);
    return towns.every((t) => known(t[2])) && Object.values(zips).every((z) => known(z[0]));
  },
  (x) => {
    const y = mendUs(x);
    if (!isUsParts(y)) return y;
    const { towns = [], zips = {}, counties = {} } = y,
      known = (code: string) => Object.hasOwn(counties, code);
    return {
      ...y,
      towns: towns.filter((t) => known(t[2])),
      zips: Object.fromEntries(Object.entries(zips).filter(([, z]) => known(z[0]))),
    };
  },
);

// A piece of the list of US streets: {name: [[county, zip, lowest number, highest], ...]}. Under '' is a number when more letters are needed,
// see pipeline/streets.py.
export type StreetRow = [county: string, zip: string, low: number, high: number];
export type StreetPiece = Record<string, number | StreetRow[]>;
// The same for the names of places. x, y and the way to look are where to stand, in the county's own metres. Under '' is a number when a
// longer start of the name has a finer piece. See pipeline/names.py.
export type NameRow = [county: string, x: number, y: number, heading: number, kind?: number, fame?: number];
export type NamePiece = Record<string, number | NameRow[]>;
const isNames: Check<NameRow[]> = list(tuple(isString, isNumber, isNumber, isNumber, maybe(isNumber), maybe(isNumber)));
const isNameEntry = (x: unknown): x is number | NameRow[] => isNumber(x) || isNames(x);
export const isNamePiece: Check<NamePiece> = mending(table(isNameEntry), sift(isNameEntry));
const isRows: Check<StreetRow[]> = list(tuple(isString, isString, isNumber, isNumber));
const isStreetEntry = (x: unknown): x is number | StreetRow[] => isNumber(x) || isRows(x);
export const isStreetPiece: Check<StreetPiece> = mending(table(isStreetEntry), sift(isStreetEntry));

// Street lights and the like, a list of numbers per object: [type as a position in `types`, x, y, heading], see street-objects.ts.
export interface ObjectsFile {
  source: string;
  url: string;
  licence: string;
  types: string[];
  squares: Record<string, number[][]>;
}
const isObjectsParts: Check<ObjectsFile> = fields({
  source: isString,
  url: isString,
  licence: isString,
  types: list(isString),
  squares: table(list(isNumbers)),
});
const isThing =
  (types: number): Check<number[]> =>
  (x): x is number[] =>
    isNumbers(x) && x.length > 3 && isCount(x[0]) && x[0] < types;
export const isObjects: Check<ObjectsFile> = mending(
  (x): x is ObjectsFile => isObjectsParts(x) && table(list(isThing(x.types.length)))(x.squares),
  (x) => {
    if (!isObject(x) || !Array.isArray(x.types)) return x;
    const is = isThing(x.types.length);
    return { ...x, squares: sift(mending(list(is), sift(is)))(x.squares) };
  },
);

// Gates and bollards across streets, driveways and paths, from pipeline/gates.py: [type, x, y, heading, width], see gates.ts. The same kind of
// file as the one above, so both can be moved and joined by the same code.
const isGate = (types: number): Check<number[]> => {
  const is = tuple(isCount, isNumber, isNumber, isNumber, between(1, 300)); // dm
  return (x): x is number[] => is(x) && x[0] < types;
};
export const isGates: Check<ObjectsFile> = mending(
  (x): x is ObjectsFile => isObjectsParts(x) && table(list(isGate(x.types.length)))(x.squares),
  (x) => {
    if (!isObject(x) || !Array.isArray(x.types)) return x;
    const is = isGate(x.types.length);
    return { ...x, squares: sift(mending(list(is), sift(is)))(x.squares) };
  },
);
// Trees from laser scans, from pipeline/trees.py: whom to credit, and where each square's trees lie in the pack: first byte, bytes, trees. A
// square that was scanned and has no trees is in it too.
export interface ScanFile {
  source: string;
  flown: string;
  squares: Record<string, [at: number, bytes: number, trees: number]>;
}
const isScanned: Check<[at: number, bytes: number, trees: number]> = tuple(isCount, between(1, 1e6), isCount);
export const isScanFile: Check<ScanFile> = mending(
  fields({ source: isString, flown: isString, squares: table(isScanned) }),
  mendFields({ squares: sift(isScanned) }),
);
// One square of that pack. Each x is the step from the tree before, so one bad number moves all that follow: then the whole square is refused,
// and keeps its estimated trees.
export type TreeLists = [xs: number[], ys: number[], heights: number[], widths: number[]];
const isFourLists: Check<TreeLists> = tuple(isNumbers, isNumbers, isNumbers, isNumbers),
  isInSquare = between(0, 511),
  isTreeSize = between(1, 120); // metres. The tallest tree there is has 116
export const isTreeLists: Check<TreeLists> = (x): x is TreeLists => {
  if (!isFourLists(x)) return false;
  const [xs, ys, heights, widths] = x;
  let at = 0;
  return (
    [ys, heights, widths].every((l) => l.length === xs.length) &&
    xs.every((step) => isInSquare((at += step))) &&
    ys.every(isInSquare) &&
    heights.every(isTreeSize) &&
    widths.every(isTreeSize)
  );
};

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
const isRecord: Check<LayerRecord> = tuple(isNumber, isNumber, isString, isString);
const isLayer: Check<LayerFile> = mending(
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
    records: list(isRecord),
  }),
  mendFields({ records: sift(isRecord) }),
);
export const isLayers: Check<LayerFile[]> = mending(list(isLayer), sift(isLayer));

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
const isCoverageParts: Check<CoverageFile> = fields({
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
      has: table(tuple(orNull(isNumber), orNull(isCount), orNull(isCount))),
    }),
  ),
  shapes: table(isRings),
  size: tuple(between(1, 1e5), between(1, 1e5)),
});
// Every date is on the list.
export const isCoverage: Check<CoverageFile> = (x): x is CoverageFile => {
  if (!isCoverageParts(x)) return false;
  const dated = (at: number | null) => at === null || at < x.dates.length;
  return Object.values(x.places).every((p) => Object.values(p.has).every((h) => dated(h[1]) && dated(h[2])));
};

// Everyday places for "What's nearby", by kind: [x, y, name, county when it is another one, else 0 or left out]. A park also has its edge: a
// first point and then steps. See pipeline/nearby.py.
export type NearPlace = [x: number, y: number, name: string, county?: string | 0, edge?: number[]];
const isCode = (x: unknown): x is string | 0 => x === 0 || isString(x);
export interface NearFile {
  updated: string;
  kinds: Record<string, NearPlace[]>;
}
// The closest point of an edge needs at least one.
const isEdge = (x: unknown): x is number[] => isPairs(x) && x.length > 0;
const isNearPlace: Check<NearPlace> = tuple(isNumber, isNumber, isString, maybe(isCode), maybe(isEdge)),
  isNearPlaces = list(isNearPlace);
export const isNear: Check<NearFile> = mending(
  fields({ updated: isString, kinds: table(isNearPlaces) }),
  mendFields({ kinds: sift(mending(isNearPlaces, sift(isNearPlace))) }),
);

// Public and private schools. level and district are positions in `levels` and `districts`, and a private school has no district. null: not
// known. marks are letters, such as p for private. A county at the end is another one than the file is of. See pipeline/us_schools.py.
export type School = [
  x: number,
  y: number,
  name: string,
  level: number,
  grades: string,
  pupils: number | null,
  ratio: number | null,
  marks: string,
  district: number | null,
  id: string,
  county?: string,
];
export interface SchoolsFile {
  source: string;
  url: string;
  years: { public: string; private: string };
  levels: string[];
  districts: [code: string, name: string][];
  schools: School[];
}
const isSchoolRow: Check<School> = tuple(
  isNumber,
  isNumber,
  isString,
  isCount,
  isString,
  orNull(isCount),
  orNull(isNumber),
  isString,
  orNull(isCount),
  isString,
  maybe(isString),
);
const isDistrict: Check<[code: string, name: string]> = tuple(isString, isString);
const isSchoolsParts: Check<SchoolsFile> = fields({
  source: isName,
  url: isLink,
  years: fields({ public: isName, private: isName }),
  levels: list(isString),
  districts: list(isDistrict),
  schools: list(isSchoolRow),
});
const isSchoolIn =
  (levels: number, districts: number) =>
  (x: unknown): x is School =>
    isSchoolRow(x) && x[3] < levels && (x[8] === null || x[8] < districts);
// The years and the source have to be shown beside the numbers, so without them the file is refused.
export const isSchools: Check<SchoolsFile> = mending(
  (x): x is SchoolsFile => isSchoolsParts(x) && x.schools.every(isSchoolIn(x.levels.length, x.districts.length)),
  (x) => {
    if (!isObject(x) || !Array.isArray(x.levels) || !Array.isArray(x.districts)) return x;
    // A district keeps its place in the list, because schools go by it.
    const districts = x.districts.map((d: unknown) => (isDistrict(d) ? d : ['', '']));
    return { ...x, districts, schools: sift(isSchoolIn(x.levels.length, districts.length))(x.schools) };
  },
);
