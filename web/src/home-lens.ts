// What shows over each home of a square: finds its value in the tax records, the borders around it or the trips to someone's own place, and
// whether it passes the filters. No drawing here, see over-homes.ts. Only facts about homes and places, never about people.
import type { Show } from './config.ts';
import type { Area } from './areas.ts';
import type { HomeRecord } from './home-facts.ts';
import type { SaleRecord, Since } from './formats.ts';
import type { Home, Point, Tile } from './types.ts';
import { area, areaAt } from './areas.ts';
import { countyAt } from './county.ts';
import { districts } from './districts.ts';
import { driveAll } from './drive.ts';
import { lasting } from './drive-words.ts';
import { passes, record } from './filter.ts';
import { toLatLon } from './geo.ts';
import { hasRecords, recordOf } from './home-facts.ts';
import { buildings, whatIs } from './homes.ts';
import { AREAS, lensOf, spread, stepOf } from './lenses.ts';
import type { Step } from './lenses.ts';
import { myPlaces } from './my-places.ts';
import { dollars, prices } from './prices.ts';
import { index, tiles } from './world.ts';
import { shortName, zones } from './school-zones.ts';
import { parse } from './addresses.ts';
import { S } from './tile-mesh.ts';
// What a home is known for, and its record for the filters.
export interface Known {
  q: Home;
  fact: HomeRecord | null;
  rows: SaleRecord[]; // one for each sale, or one for a home without any
}
// What to say of a home now. area: where the value is that of a whole area.
export interface Said {
  step: Step;
  text: string;
  area: string;
}
interface Square {
  picks: Home[]; // what it was made from: a square that learns more gets a new list
  homes: Known[];
  ready: boolean; // the records came, or there are none
}
const squares = new WeakMap<Tile, Square>();
const nobody: Since = { newest: '' };
// A sale goes by the address in the records where both are known: the building it was given can be the one next door.
const differ = (a: string, b: string) => {
  const x = parse(a),
    y = parse(b);
  return !!x && !!y && x.number !== y.number;
};
// Writes what the tax office knows into the records that the filters ask. A building of several homes has the size of all of them.
function learn(k: Known, asked: boolean) {
  const { fact, q } = k,
    one = fact?.homes === 1 ? fact : null,
    year = fact?.year ?? q.tax?.[3] ?? 0;
  k.rows.forEach((r, i) => {
    const sale = q.sales?.at(i),
      own = !sale || !fact || !differ(sale[5], fact.address);
    r.year = (own && (year || q.year)) || null;
    if (!asked) return; // nobody has the size here, and then it filters nothing
    r.size = (own && one?.area) || null;
    r.beds = (own && one?.beds) || null;
  });
}
const rowsOf = (q: Home): SaleRecord[] => {
  const own = q.flats?.map((f) => f.record) ?? q.sales?.map(record) ?? [];
  return own.length ? own : [{ of: 'sold', since: nobody, price: null, month: null, home: null }];
};
const isHome = (q: Home) => q.seen && whatIs(q).home !== false;
// The homes of a square with what is known of them so far. done is called once more is.
export function known(t: Tile, done: () => void): Square {
  const picks = buildings(t),
    had = squares.get(t);
  if (had?.picks === picks) return had;
  const sq: Square = { picks, ready: false, homes: [] };
  sq.homes = picks.filter(isHome).map((q) => ({ q, fact: null, rows: rowsOf(q) }));
  squares.set(t, sq);
  void ask(t, sq).then(done);
  return sq;
}
async function ask(t: Tile, sq: Square) {
  const has = await hasRecords(countyAt((t.i + 0.5) * S, (t.j + 0.5) * S));
  if (has)
    await Promise.all(
      sq.homes.map(async (k) => {
        k.fact = await recordOf(k.q);
      }),
    );
  for (const k of sq.homes) learn(k, has);
  sq.ready = true;
}
export const passing = (k: Known) => k.rows.some((r) => passes(r));
// The areas of a kind around here, with a color each.
interface Parts {
  list: Area[];
  of: Map<Area, Step>;
}
const touch = (a: Area, b: Area) =>
  a.box[0] <= b.box[2] + 50 && b.box[0] <= a.box[2] + 50 && a.box[1] <= b.box[3] + 50 && b.box[1] <= a.box[3] + 50;
const colored = (list: Area[], name = (a: Area) => a.name): Parts => {
  const at = spread(list, touch);
  return {
    list,
    of: new Map(
      list.map((a) => {
        const [color, ink] = AREAS[at.get(a) ?? 0];
        return [a, { color, ink, text: name(a) }];
      }),
    ),
  };
};
const LEVEL: Partial<Record<Show, number>> = { firsts: 0, middles: 1, uppers: 2 };
const parts = new Map<string, Parts | null>(); // by choice and county. null: on its way
async function bring(show: Show, code: string): Promise<Parts> {
  const level = LEVEL[show];
  if (level !== undefined)
    return colored((await zones(code))?.all.filter((z) => z.level === level) ?? [], (a) =>
      a.name.split(' or ').map(shortName).join(' or '),
    );
  const d = await districts(code);
  return colored(d ? [...d.first, ...d.later] : []);
}
function partsOf(show: Show, code: string, done: () => void) {
  const key = `${show} ${code}`,
    have = parts.get(key);
  if (have !== undefined) return have;
  parts.set(key, null);
  void bring(show, code).then((p) => {
    parts.set(key, p);
    done();
  });
  return null;
}
let zips: { from: object; list: Area[] } | null = null;
function zipAreas() {
  const from = index().zips;
  if (zips?.from !== from)
    zips = {
      from,
      list: Object.entries(from).map(([z, rings]) =>
        area(
          z,
          rings.map((r) => Array.from({ length: r.length >> 1 }, (_, i): Point => [r[2 * i], r[2 * i + 1]])),
        ),
      ),
    };
  return zips.list;
}
// Seconds by car, by place and cell. Homes this close together take as long.
const CELL = 48,
  times = new Map<string, number | null>();
const cellOf = ([x, y]: Point) => `${Math.floor(x / CELL)}_${Math.floor(y / CELL)}`;
export const placeFor = (show: Show) => (show === 'work' || show === 'second' ? myPlaces().at(+(show === 'second')) : undefined);
const timeKey = (p: { at: Point }, cell: string) => `${p.at.join()} ${cell}`;
let asking = false;
// Finds the time from each home around someone that has none yet, all in one search beside the game. done is called when they are here.
export async function findTimes(show: Show, me: { x: number; y: number }, done: () => void) {
  const place = placeFor(show);
  if (!place || asking) return;
  const want = new Map<string, Point>();
  for (const t of tiles.values())
    for (const { q } of squares.get(t)?.homes ?? []) {
      const cell = timeKey(place, cellOf(q.at));
      if (Math.hypot(q.at[0] - me.x, q.at[1] - me.y) < 2500 && !times.has(cell) && !want.has(cell)) want.set(cell, q.at);
    }
  if (!want.size) return;
  asking = true;
  try {
    const all = await driveAll(
      { at: toLatLon(me.x, me.y), county: countyAt(me.x, me.y) },
      [...want.values()].map((p) => toLatLon(...p)),
      place,
    );
    [...want.keys()].forEach((k, i) => times.set(k, all?.[i] ?? null));
    done();
  } catch (e) {
    console.warn('The trips did not come', e);
  } finally {
    asking = false;
  }
}
// The value of one home, null when it is not known.
export function say(show: Show, { q, fact }: Known, done: () => void): Said | null {
  const { scale } = lensOf(show),
    of = (v: number, text: string, where = ''): Said | null =>
      v && scale ? { step: scale.steps[stepOf(scale, v)], text, area: where } : null;
  if (show === 'year') {
    const year = fact?.year || q.tax?.[3] || q.year;
    return of(year, String(year));
  }
  if (show === 'size') {
    const size = fact?.homes === 1 ? fact.area : 0;
    return of(size, `${size.toLocaleString('en-US')} sq ft`);
  }
  if (show === 'typical') {
    const zip = areaAt(zipAreas(), ...q.at)?.name ?? '',
      value = (prices && Object.hasOwn(prices.zips, zip) && prices.zips[zip].value) || 0;
    return of(value / 1000, `~${dollars(value)}`, zip);
  }
  const place = placeFor(show);
  if (place) {
    const s = times.get(timeKey(place, cellOf(q.at)));
    return s === undefined || s === null ? null : of(Math.max(1, Math.round(s / 60)), `~${lasting(Math.max(1, Math.round(s / 60)))}`);
  }
  if (!(show in LEVEL) && show !== 'districts') return null;
  const all = partsOf(show, countyAt(...q.at), done),
    here = all && areaAt(all.list, ...q.at),
    step = here && all.of.get(here);
  return step ? { step, text: step.text, area: step.text } : null;
}
