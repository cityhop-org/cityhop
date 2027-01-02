// What is known about the two sides of a line: typical prices, homes sold, school districts and schools. Only facts, each with its date, and
// no page: sides-panel.ts shows them. Nothing here says that one side is better.
import type { Area, Areas, Kind } from './areas.ts';
import type { Close } from './schools.ts';
import type { District, Districts } from './districts.ts';
import type { AroundFile, PricesFile, Sale, SchoolsFile, SoldFile, ZipPrice } from './formats.ts';
import type { Point } from './types.ts';
import { KINDS, areaAt, called, gather, isZone } from './areas.ts';
import { zoneAreas, zones } from './school-zones.ts';
import { around, homes, schools, smallMap } from './files.ts';
import { countyAt, unpack } from './county.ts';
import { districts } from './districts.ts';
import { closestSchools } from './schools.ts';
import { inRing, learnAround, prices } from './prices.ts';
import { on } from './sources.ts';
import { index } from './world.ts';
import { MANY, alike, middle } from './sold.ts';
export const MILE = 1609, // metres from the spot on the line within which homes sold count
  LATELY = 12; // months, counted back from the newest sale on record there
const S = 512,
  NOTHING: AroundFile = {};
// A spot on each side of a line, and of which kind the line is.
export interface Crossed {
  kind: Kind;
  there: Point;
  here: Point;
}
// n: on record. middle: of their prices, in $1000, null when those are not clear. from, to: months.
export interface Sold {
  n: number;
  middle: number | null;
  from: string;
  to: string;
}
export interface Taught {
  name: string;
  grades: string;
  schools: number; // in this county
  pupils: number;
  ratio: number | null; // pupils for each teacher, over all of them that say so
}
export interface Facts {
  names: Partial<Record<Kind, string>>;
  zip: { name: string; value: number | null; rent: number | null } | null;
  tract: { value: number | null; rent: number | null } | null;
  sold: Sold | null;
  unsold: string; // why there is no such number
  districts: Taught[];
  closest: Close[]; // of those districts
  sources: { what: string; by: string; url: string; date: string }[];
}
const back = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number),
    t = y * 12 + m - 1 - n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};
// The homes sold close to a spot that lie on its side of the line. One price for many homes may be one deal, so it counts as homes sold and not as
// a price, as on the pins.
export function soldNear(d: SoldFile, [x, y]: Point, isHere: (x: number, y: number) => boolean): Sold | null {
  if (!d.squares) return null;
  const near: Sale[] = [];
  let to = d.newest?.slice(0, 7) ?? '';
  for (let i = Math.floor((x - MILE) / S); i <= Math.floor((x + MILE) / S); i++)
    for (let j = Math.floor((y - MILE) / S); j <= Math.floor((y + MILE) / S); j++)
      for (const s of d.squares[`${i}_${j}`] ?? []) {
        const u = i * S + s[0],
          v = j * S + s[1];
        if (Math.hypot(u - x, v - y) <= MILE && isHere(u, v)) near.push(s);
      }
  if (!to) to = near.reduce((m, s) => (s[3] > m ? s[3] : m), '');
  if (!to) return null;
  const from = back(to, LATELY - 1),
    late = near.filter((s) => s[3] >= from && s[3] <= to),
    same = alike(late.map((s) => ({ price: s[2], month: s[3] }))),
    clear = late.filter((s) => same({ price: s[2], month: s[3] }) < MANY).map((s) => s[2]);
  return { n: late.length, middle: clear.length ? middle(clear) : null, from, to };
}
// What the schools of a district add up to, as far as they stand in this county.
export function taught(d: SchoolsFile | null, { code, name, low, high }: District): Taught {
  const n = d?.districts.findIndex(([c]) => c === code) ?? -1,
    own = d && n >= 0 ? d.schools.filter((s) => s[8] === n && !s[10]) : [];
  let pupils = 0,
    counted = 0,
    teachers = 0;
  for (const [, , , , , p, ratio] of own) {
    pupils += p ?? 0;
    if (!p || !ratio) continue;
    counted += p;
    teachers += p / ratio;
  }
  return {
    name,
    grades: low && high ? `${low}\u2013${high}` : '',
    schools: own.length,
    pupils,
    ratio: teachers ? counted / teachers : null,
  };
}
const tractAt = (p: PricesFile, x: number, y: number) => {
  const a = p.areas.find(([, , rings]) => rings.filter((r) => inRing(unpack(r), x, y)).length % 2 === 1);
  return a ? { value: a[0], rent: a[1] } : null;
};
// Typical prices at a spot: of its zip code, and of its neighborhood. New York's own map has its prices open already, in another shape.
async function pricesAt(at: Point, code: string, zip: string) {
  if (!on('prices')) return null;
  const typical = (code ? await around(code) : NOTHING).prices ?? null,
    from = typical ?? prices;
  if (!from) return null;
  const zips: Record<string, ZipPrice | undefined> = { ...prices?.zips, ...from.zips },
    own = code ? null : prices?.areas.find((a) => a.rings.filter((r) => inRing(r, ...at)).length % 2);
  return {
    month: from.month,
    years: from.years,
    zip: zips[zip] ?? null,
    tract: typical ? tractAt(typical, ...at) : (own ?? null),
  };
}
const servedBy = (d: Districts | null, at: Point): District[] =>
  d ? [d.first, d.later].flatMap((list) => list.find((o) => o === areaAt(list, ...at)) ?? []) : [];
const closestOf = (d: SchoolsFile | null, served: District[], at: Point) => {
  if (!d) return [];
  const codes = new Set(served.map((o) => o.code)),
    own = d.schools.filter((s) => s[8] !== null && codes.has(d.districts[s[8]][0]));
  return closestSchools({ ...d, schools: own }, ...at);
};
type Source = Facts['sources'][number];
const priceSources = (p: Awaited<ReturnType<typeof pricesAt>>): (Source | false)[] => [
  !!p?.zip && {
    what: 'Typical prices of a zip',
    by: 'Zillow Research',
    url: 'https://www.zillow.com/research/data/',
    date: p.month,
  },
  !!p?.tract && {
    what: 'Of a neighborhood',
    by: 'US Census',
    url: 'https://www.census.gov/programs-surveys/acs',
    date: p.years,
  },
];
// New York's sales come inside the squares around the rider, so they cannot be counted here.
export function whyNot(code: string, wanted = on('sold')) {
  if (!wanted) return 'Switched off in the map layers';
  return code ? 'No public sale records' : 'Not counted here: see the buildings';
}
const soldSource = (d: SoldFile, sold: Sold | null): Source | false =>
  !!sold && { what: 'Homes sold', by: d.source ?? 'Public sale records', url: d.url ?? '', date: sold.to };
// Everything about one side. isHere: whether a spot lies on it.
async function sideOf(at: Point, areas: Areas, all: Districts | null, isHere: (x: number, y: number) => boolean) {
  const code = countyAt(...at),
    names = Object.fromEntries(KINDS.map((k) => [k, areaAt(areas[k], ...at)?.name ?? ''])),
    zip = names.zips,
    [price, list, records] = await Promise.all([pricesAt(at, code, zip), schools(code), homes(code)]),
    served = servedBy(all, at),
    closest = closestOf(list, served, at),
    sold = soldNear(records, at, isHere),
    nces = (what: string, d: { url: string } | null, date = ''): Source | false =>
      !!d && { what, by: 'NCES', url: d.url, date },
    facts: Facts = {
      names,
      zip: zip ? { name: zip, value: price?.zip?.value ?? null, rent: price?.zip?.rent ?? null } : null,
      tract: price?.tract ?? null,
      sold,
      unsold: whyNot(code),
      districts: served.map((o) => taught(list, o)),
      closest,
      sources: [
        ...priceSources(price),
        soldSource(records, sold),
        served.length > 0 && nces('School districts', all, all?.year),
        closest.length > 0 && nces('Schools', list, list?.years.public),
      ].filter((s) => s !== false),
    };
  return facts;
}
// Both sides, in the order [there, here]. The switches for the lines do not matter here: whoever asks wants to know all of it.
export async function bothSides({ kind, there, here }: Crossed): Promise<[there: Facts, here: Facts]> {
  const codes = [...new Set([countyAt(...there), countyAt(...here)])];
  // The zip codes of a county next door may not be known yet.
  for (const a of await Promise.all(codes.flatMap((c) => (c ? [around(c)] : [])))) learnAround(a);
  const maps = (await Promise.all(codes.map((c) => smallMap(c)))).filter((m) => m !== null),
    found = new Map(await Promise.all(codes.map(async (c) => [c, await districts(c)] as const))),
    areas = gather(maps, index().zips, () => true);
  areas.districts = [...found.values()].flatMap((d) => d?.first ?? []);
  areas.highs = [...found.values()].flatMap((d) => d?.later ?? []);
  // A line between two school zones is about those.
  const drawn = isZone(kind) ? await Promise.all(codes.map((c) => zones(c))) : [];
  Object.assign(areas, zoneAreas(drawn));
  const nameOf = (x: number, y: number): string => areaAt(areas[kind], x, y)?.name ?? '',
    side = (p: Point) => {
      const own = nameOf(...p);
      return sideOf(p, areas, found.get(countyAt(...p)) ?? null, (x, y) => nameOf(x, y) === own);
    };
  const both = await Promise.all([side(there), side(here)]);
  for (const z of drawn) if (z) both[0].sources.push({ what: 'School zones', by: z.source, url: z.url, date: z.year });
  return both;
}
// What each side is called, and what both have in common. A county and a city say where it is; the rest has a row of its own, so it is only the name
// when nothing else differs.
export function named([there, here]: [Facts, Facts]) {
  const area = (name: string | undefined): Area | null => (name ? { name, rings: [], box: [0, 0, 0, 0] } : null),
    at = (f: Facts, k: Kind) => f.names[k] ?? '',
    differs = KINDS.filter((k) => at(there, k) !== at(here, k)),
    places = differs.filter((k) => k === 'counties' || k === 'cities'),
    words = (one: Facts, other: Facts) =>
      (places.length ? places : differs).flatMap((k) => called(k, area(at(one, k)), area(at(other, k))) || []);
  return {
    only: [words(there, here), words(here, there)] as const,
    same: KINDS.filter((k) => at(there, k) && !differs.includes(k)).map((k) => called(k, area(at(here, k)), null)),
  };
}
