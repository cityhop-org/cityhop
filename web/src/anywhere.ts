// A full address anywhere in the US: "12 Main St, Smallville, GA 30000". The zip code, or the town and state, says which county
// to look in; that county's house numbers say where. Some zip codes cross a border, so the counties around come next.
import type { Houses, PointsSource, UsPlaces, Zip } from './formats.ts';
import type { Found } from './search.ts';
import { addressIndex, exactFirst, exactHits, parse, spellOut, streetKey, fit, nearestNumber } from './addresses.ts';
import type { ExactPiece } from './files.ts';
import type { Get } from './streets.ts';
import type { Address, Asked } from './addresses.ts';
import { link } from './cities.ts';
import { normalize } from './search.ts';
import { streetOf } from './streets.ts';
const TRIES = 5;
// Where to start looking: {number, street, zip, at: [county, lat, lon]}. null when this is not a full address, or not one we can place.
export interface Full extends Asked {
  at: Zip;
  like?: string;
}
export function fullAddress(q: string, { zips = {}, towns = [] }: UsPlaces): Full | null {
  const a = parse(q);
  if (!a) return null;
  const known: Record<string, Zip | undefined> = zips,
    here = known[a.zip];
  if (here) return { ...a, at: here };
  // No zip, or one that belongs to a single large building and is on no map: go by the town.
  const m = /^\s*\d+\s+[^,]+(?:,[^,]+)*?,\s*([^,]+?)[,\s]+([a-z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/i.exec(q);
  if (!m) return null;
  const name = normalize(m[1]),
    t = towns.find(([n, s]) => s === m[2].toUpperCase() && normalize(n) === name);
  if (!t) return null;
  const at: Zip = (name === 'new york' && known[10001]) || [t[2], t[3], t[4]];
  return { ...a, zip: '', like: a.zip, at };
} // mail to "New York, NY" goes to Manhattan
// What a row says about how sure its place is, and for an exact one who published it.
export const certainty = (h: Address, from?: PointsSource): Pick<Found, 'how' | 'twin' | 'from'> =>
  h.exact ? { how: h.twin ? `exact, ${h.twin}` : 'exact', twin: !!h.twin, from } : { how: 'about here' };
// The county itself, then the ones that hold the nearest zip codes.
export function candidates([county, lat, lon]: Zip, zips: Record<string, Zip>, most = TRIES) {
  const k = Math.cos((lat * Math.PI) / 180),
    out = new Set([county]);
  for (const [c] of Object.values(zips)
    .map(([c, a, o]): [string, number] => [c, Math.hypot(a - lat, (o - lon) * k)])
    .sort((a, b) => a[1] - b[1])
    .slice(0, 60)) {
    if (out.size >= most) break;
    out.add(c);
  }
  return [...out];
}
// The street itself, for when it is known but the number is not.
function streetRow(mine: Houses[], a: Full, county: string, where: string): Found | null {
  const [name, zip, p] = mine.find((r) => fit(a.street, streetKey(r[0])) === 2) || mine[0],
    by = nearestNumber(p, a.number);
  return (
    by && {
      name,
      title: spellOut(name),
      sub: `Street in ${zip || where}. Number ${a.number} is not on record, ${by.number} is the closest`,
      kind: 'street',
      href: link(county, by.point),
    }
  );
}
function areaRow({ zip, at: [county, lat, lon] }: Full, counties: UsPlaces['counties']): Found {
  return {
    name: zip || 'Town',
    title: zip || 'The middle of town',
    sub: 'In ' + (counties?.[county] || 'this county'),
    kind: 'area',
    href: `?town=${county}&near=${lat},${lon}`,
  };
}
// Whether a street lies where the address says: in its zip code, or in the same part of the country when that is on no map.
const inZip = (a: Full, zip: string) => (a.zip ? zip === a.zip : !a.like || zip.slice(0, 3) === a.like.slice(0, 3));
// The same address one zip over, or in the same town when the zip is on no map. Offered, never chosen: it may be another place.
const closeBy = (a: Full, zip: string) => !!a.like || (!!a.zip && zip.slice(0, 3) === a.zip.slice(0, 3));
// Whether these hits are one address: a full match, or the only one there is. Two houses with one address are never sure.
const sure = (hits: Address[]) =>
  !hits.at(0)?.twin && (hits.at(0)?.fit === 2 || new Set(hits.map((h) => h.title)).size === 1);
// Without a zip code the town was named, and a county can have the same street in several: the one nearest that town comes first.
const byTown = (hits: Address[], a: Full, zips: Record<string, Zip | undefined> = {}) => {
  if (a.zip) return hits;
  const [, lat, lon] = a.at,
    k = Math.cos((lat * Math.PI) / 180),
    off = (h: Address) => {
      const z = zips[h.zip];
      return z ? Math.hypot(z[1] - lat, (z[2] - lon) * k) : Infinity;
    };
  return [...hits].sort((x, y) => y.fit - x.fit || (off(x) < off(y) ? -1 : Number(off(x) > off(y))));
};
type Numbers = (county: string) => Promise<Houses[]>;
type Exactly = (county: string, street: string) => Promise<ExactPiece | null>;
type Result =
  | { found: Found; missing?: undefined; street?: undefined }
  | { found?: undefined; missing: Found[]; street: boolean };
// The row of an address in another county. county: [code, name].
const rowOf = (h: Address, [county, where]: [string, string], from?: PointsSource): Found => ({
  name: h.title + (h.twin ?? ''),
  title: h.title,
  sub: [h.zip, where].filter(Boolean).join(', '),
  kind: 'address',
  href: [
    link(county, h.exact ? [h.point[0], h.point[1], 0] : h.point),
    `home=${encodeURIComponent(h.title)}`,
    ...(h.exact ? ['exact=1'] : []),
  ].join('&'),
  ...certainty(h, from),
});
// What one county knows: the answer, or else what comes close to it. The exact numbers are asked first, and when they have the address the
// long list is not fetched.
async function inCounty(
  a: Full,
  county: string,
  us: UsPlaces,
  numbers: Numbers,
  exact?: Exactly,
): Promise<{ answer?: Result; close: Found[]; street: Found | null }> {
  const where = us.counties?.[county] ?? '',
    near = { x: 0, y: 0 },
    plain = `${a.number} ${a.street}`,
    points = await exact?.(county, a.street).catch(() => null),
    known = exactHits(points?.streets ?? [], plain, near).filter((h) => h.fit),
    row = (h: Address) => rowOf(h, [county, where], points?.source),
    answer = (hits: Address[]): Result | undefined => {
      const first = hits.at(0);
      if (first && sure(hits)) return { found: row(first) };
      if (first?.twin && first.fit === 2)
        return { missing: hits.filter((h) => h.twin && h.title === first.title).map(row), street: true };
      return undefined;
    },
    there = known.filter((h) => inZip(a, h.zip)),
    exactly = answer(byTown(there, a, us.zips));
  if (exactly) return { answer: exactly, close: [], street: null };
  const list = await numbers(county).catch((): Houses[] => []),
    same = list.filter((r) => fit(a.street, streetKey(r[0]))),
    mine = same.filter((r) => inZip(a, r[1])),
    merged = exactFirst(known, addressIndex(mine)(plain, near), (zip) => inZip(a, zip)),
    hits = byTown(merged, a, us.zips),
    found = answer(hits);
  if (found) return { answer: found, close: [], street: null };
  const beside = addressIndex(same.filter((r) => closeBy(a, r[1])))(plain, near, 3);
  return {
    close: [...hits, ...exactFirst(known, beside, (zip) => closeBy(a, zip), 3)].map(row), // Main Street NE or NW: which one was not said
    street: mine.length ? streetRow(mine, a, county, where) : null,
  };
}
// {found: row} or {missing: [row, ...]}: the street and the zip code, for when the number is not known. street says whether
// the street is. numbers(county) gives its list, pieces(start) a piece of the list of US streets, exact(county, street) the exact numbers
// around that street where a county publishes them. An address that is in two places is in `missing` twice, for a person to choose.
export async function lookFor(
  q: string,
  us: UsPlaces,
  numbers: Numbers,
  pieces?: Get,
  exact?: Exactly,
): Promise<Result | null> {
  const a = fullAddress(q, us);
  if (!a) return null;
  const other = new Map<string, Found>();
  let street: Found | null = null;
  for (const county of candidates(a.at, us.zips ?? {})) {
    const r = await inCounty(a, county, us, numbers, exact);
    if (r.answer) return r.answer;
    for (const f of r.close) if (!other.has(f.name + f.sub)) other.set(f.name + f.sub, f);
    street ??= r.street;
  }
  if (!street && pieces) street = await streetOf(a, us, pieces).catch(() => null);
  return {
    missing: [...[...other.values()].slice(0, 3), ...(street ? [street] : []), areaRow(a, us.counties)],
    street: !!street,
  };
}
