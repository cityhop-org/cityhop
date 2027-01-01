// A full address anywhere in the US: "12 Main St, Smallville, GA 30000". The zip code, or the town and state, says which county
// to look in; that county's house numbers say where. Some zip codes cross a border, so the counties around come next.
import { addressIndex, parse, spellOut, streetKey, fit, nearestNumber } from './addresses.ts';
import { link } from './cities.ts';
import { normalize } from './search.ts';
import { streetOf } from './streets.ts';
const TRIES = 5;
// Where to start looking: {number, street, zip, at: [county, lat, lon]}. null when this is not a full address, or not one we can place.
export function fullAddress(q, { zips = {}, towns = [] }) {
  const a = parse(q);
  if (!a) return null;
  if (zips[a.zip]) return { ...a, at: zips[a.zip] };
  // No zip, or one that belongs to a single large building and is on no map: go by the town.
  const m = /^\s*\d+\s+[^,]+(?:,[^,]+)*?,\s*([^,]+?)[,\s]+([a-z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/i.exec(q);
  if (!m) return null;
  const name = normalize(m[1]),
    t = towns.find(([n, s]) => s === m[2].toUpperCase() && normalize(n) === name);
  if (!t) return null;
  const at = (name === 'new york' && zips[10001]) || t.slice(2);
  return { ...a, zip: '', like: a.zip, at };
} // mail to "New York, NY" goes to Manhattan
// The county itself, then the ones that hold the nearest zip codes.
export function candidates([county, lat, lon], zips, most = TRIES) {
  const k = Math.cos((lat * Math.PI) / 180),
    out = new Set([county]);
  for (const [c] of Object.values(zips)
    .map(([c, a, o]) => [c, Math.hypot(a - lat, (o - lon) * k)])
    .sort((a, b) => a[1] - b[1])
    .slice(0, 60)) {
    if (out.size >= most) break;
    out.add(c);
  }
  return [...out];
}
// {found: row} or {missing: [row, ...]}: the street and the zip code, for when the number is not known. street says whether
// the street is. numbers(county) gives its list, pieces(start) a piece of the list of US streets.
export async function lookFor(q, us, numbers, pieces) {
  const a = fullAddress(q, us);
  if (!a) return null;
  const near = { x: 0, y: 0 },
    other = [];
  let street = null;
  for (const county of candidates(a.at, us.zips)) {
    const list = await numbers(county).catch(() => []),
      where = us.counties?.[county] || '';
    const row = (h) => ({
      name: h.title,
      title: h.title,
      sub: [h.zip, where].filter(Boolean).join(', '),
      kind: 'address',
      href: link(county, h.point) + '&home=' + encodeURIComponent(h.title),
    });
    const whole = (r) => fit(a.street, streetKey(r[0])),
      same = list.filter(whole),
      mine = same.filter((r) => (a.zip ? r[1] === a.zip : !a.like || r[1].slice(0, 3) === a.like.slice(0, 3))),
      plain = `${a.number} ${a.street}`;
    const hits = addressIndex(mine)(plain, near);
    if (hits[0]?.fit === 2 || new Set(hits.map((h) => h.title)).size === 1) return { found: row(hits[0]) };
    other.push(...hits.map(row)); // Main Street NE or NW: which one was not said
    // The same address one zip over, or in the same town when the zip is on no map. Offered, never chosen: it may be another place.
    if ((a.zip || a.like) && other.length < 3)
      other.push(
        ...addressIndex(same.filter((r) => a.like || r[1].slice(0, 3) === a.zip.slice(0, 3)))(plain, near, 3).map(row),
      );
    if (!mine.length) continue;
    if (!street) {
      const [name, zip, p] = mine.find((r) => fit(a.street, streetKey(r[0])) === 2) || mine[0],
        by = nearestNumber(p, a.number);
      if (by)
        street = {
          name,
          title: spellOut(name),
          sub: `Street in ${zip || where}. Number ${a.number} is not on record, ${by.number} is the closest`,
          kind: 'street',
          href: link(county, by.point),
        };
    }
  }
  if (!street && pieces) street = await streetOf(a, us, pieces).catch(() => null);
  const [county, lat, lon] = a.at,
    area = {
      name: a.zip || 'Town',
      title: a.zip || 'The middle of town',
      sub: 'In ' + (us.counties?.[county] || 'this county'),
      kind: 'area',
      href: `?town=${county}&near=${lat},${lon}`,
    };
  return { missing: [...other.slice(0, 3), ...(street ? [street] : []), area], street: !!street };
}
