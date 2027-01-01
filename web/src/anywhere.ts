// A full address anywhere in the US: "12 Main St, Smallville, GA 30000". The zip code, or the town and state, says which county
// to look in; that county's house numbers say where. Some zip codes cross a border, so the counties around come next.
import type { Houses, UsPlaces, Zip } from './formats.ts';
import type { Found } from './search.ts';
import { addressIndex, parse, spellOut, streetKey, fit, nearestNumber } from './addresses.ts';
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
// Whether these hits are one address: a full match, or the only one there is.
const sure = (hits: Address[]) => hits.at(0)?.fit === 2 || new Set(hits.map((h) => h.title)).size === 1;
// {found: row} or {missing: [row, ...]}: the street and the zip code, for when the number is not known. street says whether
// the street is. numbers(county) gives its list, pieces(start) a piece of the list of US streets.
export async function lookFor(
  q: string,
  us: UsPlaces,
  numbers: (county: string) => Promise<Houses[]>,
  pieces?: Get,
): Promise<
  | { found: Found; missing?: undefined; street?: undefined }
  | { found?: undefined; missing: Found[]; street: boolean }
  | null
> {
  const a = fullAddress(q, us);
  if (!a) return null;
  const near = { x: 0, y: 0 },
    other: Found[] = [];
  let street: Found | null = null;
  for (const county of candidates(a.at, us.zips ?? {})) {
    const list = await numbers(county).catch((): Houses[] => []),
      where = us.counties?.[county] || '';
    const row = (h: Address): Found => ({
      name: h.title,
      title: h.title,
      sub: [h.zip, where].filter(Boolean).join(', '),
      kind: 'address',
      href: link(county, h.point) + '&home=' + encodeURIComponent(h.title),
    });
    const whole = (r: Houses) => fit(a.street, streetKey(r[0])),
      same = list.filter(whole),
      mine = same.filter((r) => inZip(a, r[1])),
      plain = `${a.number} ${a.street}`;
    const hits = addressIndex(mine)(plain, near);
    const first = hits.at(0);
    if (first && sure(hits)) return { found: row(first) };
    other.push(...hits.map(row)); // Main Street NE or NW: which one was not said
    if (other.length < 3) other.push(...addressIndex(same.filter((r) => closeBy(a, r[1])))(plain, near, 3).map(row));
    if (mine.length) street ??= streetRow(mine, a, county, where);
  }
  if (!street && pieces) street = await streetOf(a, us, pieces).catch(() => null);
  return {
    missing: [...other.slice(0, 3), ...(street ? [street] : []), areaRow(a, us.counties)],
    street: !!street,
  };
}
