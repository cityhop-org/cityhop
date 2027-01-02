// What shows over each home of a square: finds its value in the tax records, the borders around it or the trips to someone's own place, and
// whether it passes the filters. No drawing here, see over-homes.ts. Only facts about homes and places, never about people.
import type { Show } from './config.ts';
import type { Area } from './areas.ts';
import type { HomeRecord } from './home-facts.ts';
import type { SaleRecord, Since } from './formats.ts';
import type { Home, Point, Tile } from './types.ts';
import { area, areaAt } from './areas.ts';
import { countyAt, now } from './county.ts';
import { homes } from './files.ts';
import { districts, hasDistricts } from './districts.ts';
import { driveAll } from './drive.ts';
import { lasting } from './drive-words.ts';
import { passes, record, records } from './filter.ts';
import { toLatLon } from './geo.ts';
import { hasRecords, recordOf } from './home-facts.ts';
import { buildings, whatIs } from './homes.ts';
import { AREAS, lensOf, spread, stepOf } from './lenses.ts';
import type { Step } from './lenses.ts';
import { myPlaces } from './my-places.ts';
import { dollars, loadPrices, prices } from './prices.ts';
import { fileOf as roadsIn } from './route.ts';
import { index, tiles } from './world.ts';
import { hasZones, shortName, zones } from './school-zones.ts';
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
  asked: Promise<void> | null;
}
// What the tax office may know, as the filters have it.
type Field = 'year' | 'size' | 'beds';
const FIELDS: Field[] = ['year', 'size', 'beds'];
// The county a home stands in. A square on a county line has homes of both.
const codeOf = ({ q }: Known) => countyAt(...q.at);
const squares = new WeakMap<Tile, Square>();
const nobody: Since = { newest: '' };
// A sale goes by the address in the records where both are known: the building it was given can be the one next door.
const differ = (a: string, b: string) => {
  const x = parse(a),
    y = parse(b);
  return !!x && !!y && x.number !== y.number;
};
// Which of these the records of a county say of any home at all. What they never say is left out of a record, and then it filters nothing.
const said = new Map<string, Set<Field>>();
export const saidIn = (code: string): ReadonlySet<Field> => said.get(code) ?? new Set();
const valuesOf = ({ fact, q }: Known): Record<Field, number> => {
  const one = fact?.homes === 1 ? fact : null; // a building of several homes has the size of all of them
  return { year: fact?.year || q.tax?.[3] || q.year, size: one?.area ?? 0, beds: one?.beds ?? 0 };
};
// Writes what the tax office knows into the records that the filters ask.
function learn(k: Known) {
  const values = valuesOf(k),
    fields = saidIn(codeOf(k));
  k.rows.forEach((r, i) => {
    const sale = k.q.sales?.at(i),
      own = !sale || !k.fact || !differ(sale[5], k.fact.address);
    for (const f of fields) r[f] = (own && values[f]) || null;
  });
}
// Sales on homes that nobody has looked up yet, in squares farther away, do not pass a filter on what is not known of them.
function blank(code: string, fields: ReadonlySet<Field>) {
  if (code !== (now.county ?? '')) return;
  void homes().then((d) => {
    for (const list of Object.values(d.squares ?? {}))
      for (const r of records(list, d.newest ?? '')) for (const f of fields) if (r[f] === undefined) r[f] = null;
  });
}
const rowsOf = (q: Home): SaleRecord[] => {
  const own = q.flats?.map((f) => f.record) ?? q.sales?.map(record) ?? [];
  return own.length ? own : [{ of: 'sold', since: nobody, price: null, month: null, home: null }];
};
const isHome = (q: Home) => q.seen && whatIs(q).home !== false;
// The homes of a square with what is known of them so far.
export function known(t: Tile): Square {
  const picks = buildings(t),
    had = squares.get(t);
  if (had?.picks === picks) return had;
  const sq: Square = { picks, ready: false, homes: [], asked: null };
  sq.homes = picks.filter(isHome).map((q) => ({ q, fact: null, rows: rowsOf(q) }));
  squares.set(t, sq);
  return sq;
}
// Asks the tax records for them, once. done is called when they are here.
export const lookUp = (t: Tile, done: () => void) => {
  const sq = known(t);
  return (sq.asked ??= ask(sq).then(done));
};
const readyIn = (t: Tile) => {
  const sq = squares.get(t);
  return sq?.ready ? sq.homes : [];
};
// Every home around the rider that was looked up.
export const knownHomes = () => [...tiles.values()].flatMap(readyIn);
async function ask(sq: Square) {
  const codes = [...new Set(sq.homes.map(codeOf))],
    has = await Promise.all(codes.map(hasRecords));
  if (has.includes(true))
    await Promise.all(
      sq.homes.map(async (k) => {
        k.fact = await recordOf(k.q);
      }),
    );
  sq.ready = true;
  const more = new Set<string>(); // the counties whose records say something for the first time
  for (const k of sq.homes) {
    const code = codeOf(k),
      values = valuesOf(k),
      fields = FIELDS.filter((f) => values[f] && !saidIn(code).has(f));
    if (!fields.length) continue;
    said.set(code, new Set([...saidIn(code), ...fields]));
    more.add(code);
  }
  for (const k of sq.homes) learn(k);
  // The first home with a bedroom count, say, shows that the records have them: so it is missing in those read before.
  if (more.size) for (const k of knownHomes()) if (more.has(codeOf(k))) learn(k);
  for (const code of more) blank(code, saidIn(code));
}
// Someone rode into another county, whose sales nobody has looked through yet.
export const entered = () => {
  const code = now.county ?? '';
  blank(code, saidIn(code));
};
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
const CELL = 48, // metres
  AROUND = 2500,
  AGAIN = 30e3,
  times = new Map<string, number | null>();
const cellOf = ([x, y]: Point) => `${Math.floor(x / CELL)}_${Math.floor(y / CELL)}`;
export const placeFor = (show: Show) =>
  show === 'work' || show === 'second' ? myPlaces().at(+(show === 'second')) : undefined;
const timeKey = (p: { at: Point }, cell: string) => `${p.at.join()} ${cell}`;
let asking = false,
  again = 0; // not before, after they did not come
// Finds the time from each home around someone that has none yet, all in one search beside the game. done is called when they are here.
export async function findTimes(show: Show, me: { x: number; y: number }, done: () => void) {
  const place = placeFor(show);
  if (!place || asking || performance.now() < again) return;
  const want = new Map<string, Point>();
  for (const t of tiles.values())
    for (const { q } of squares.get(t)?.homes ?? []) {
      const cell = timeKey(place, cellOf(q.at));
      if (Math.hypot(q.at[0] - me.x, q.at[1] - me.y) < AROUND && !times.has(cell) && !want.has(cell))
        want.set(cell, q.at);
    }
  if (!want.size) return;
  asking = true;
  try {
    const all = await driveAll(
      { at: toLatLon(me.x, me.y), county: countyAt(me.x, me.y) },
      [...want.values()].map((p) => toLatLon(...p)),
      place,
    );
    if (all) [...want.keys()].forEach((k, i) => times.set(k, all[i]));
    else again = performance.now() + AGAIN;
    done();
  } catch (e) {
    again = performance.now() + AGAIN;
    console.warn('The trips did not come', e);
  } finally {
    asking = false;
  }
}
// In steps of a scale. 0 is a value nobody knows.
function scaled(show: Show, v: number, text: string, where = ''): Said | null {
  const { scale } = lensOf(show);
  return v && scale ? { step: scale.steps[stepOf(scale, v)], text, area: where } : null;
}
function typical(at: Point) {
  const zip = areaAt(zipAreas(), ...at)?.name ?? '',
    value = (prices && Object.hasOwn(prices.zips, zip) && prices.zips[zip].value) || 0;
  return scaled('typical', value / 1000, `~${dollars(value)}`, zip);
}
function minutesTo(show: Show, place: { at: Point }, at: Point) {
  const s = times.get(timeKey(place, cellOf(at))),
    min = typeof s === 'number' ? Math.max(1, Math.round(s / 60)) : 0;
  return scaled(show, min, `~${lasting(min)}`);
}
function school(show: Show, at: Point, done: () => void): Said | null {
  const all = partsOf(show, countyAt(...at), done),
    here = all && areaAt(all.list, ...at),
    step = here && all.of.get(here);
  return step ? { step, text: step.text, area: step.text } : null;
}
// The value of one home, null when it is not known. done is called when it may be.
export function say(show: Show, k: Known, done: () => void): Said | null {
  const { at } = k.q;
  if (show === 'year') return scaled(show, valuesOf(k).year, String(valuesOf(k).year));
  if (show === 'size') return scaled(show, valuesOf(k).size, `${valuesOf(k).size.toLocaleString('en-US')} sq ft`);
  if (show === 'typical') return typical(at);
  if (show === 'districts' || show in LEVEL) return school(show, at, done);
  const place = placeFor(show);
  return place ? minutesTo(show, place, at) : null;
}
const WHY = {
  tax: 'No open tax records here yet',
  silent: 'The open records here do not say',
  typical: 'No typical prices here',
  zones: 'Nobody publishes them for reuse here',
  districts: 'No list of districts here',
  roads: 'No road data here yet',
};
// Why something cannot show where someone is, '' where it can. Looks up the homes of their own square for it.
export async function missing(me: { x: number; y: number }): Promise<Partial<Record<Show, string>>> {
  const code = countyAt(me.x, me.y),
    t = tiles.get(`${Math.floor(me.x / S)}_${Math.floor(me.y / S)}`),
    [tax, zoned, listed, roads] = await Promise.all([
      hasRecords(code),
      hasZones(code),
      hasDistricts(code),
      roadsIn(code, 'roads', 'json.gz').catch(() => null),
      t?.g && lookUp(t, () => {}),
      loadPrices().catch(() => null),
    ]),
    levels = zoned ? ((await zones(code))?.all ?? []) : [],
    of = (f: Field) => {
      if (saidIn(code).has(f)) return '';
      return tax ? WHY.silent : WHY.tax;
    },
    zone = (level: number) => (levels.some((z) => z.level === level) ? '' : WHY.zones);
  return {
    year: of('year'),
    size: of('size'),
    typical: Object.values(prices?.zips ?? {}).some((z) => z.value) ? '' : WHY.typical,
    firsts: zone(0),
    middles: zone(1),
    uppers: zone(2),
    districts: listed ? '' : WHY.districts,
    work: roads ? '' : WHY.roads,
    second: roads ? '' : WHY.roads,
  };
}
