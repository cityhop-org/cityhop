// Searching beyond the city you are in: the cities themselves, and streets, places, homes and zip codes in the others.
import type { Zip, UsPlaces } from './formats.ts';
import type { Point, Spot } from './types.ts';
import type { Found } from './search.ts';
import { TOWNS, FIRST, town } from './town.ts';
import { normalize } from './search.ts';
import { streetKey } from './addresses.ts';
const ALSO: Record<string, string | undefined> = { nyc: 'nyc manhattan new york city' };
export const link = (id: string, point?: Spot) => {
  const q = new URLSearchParams();
  if (id !== FIRST) q.set('town', id);
  if (point) q.set('at', point.map((v = 0) => +v.toFixed(2)).join(','));
  const s = q.toString();
  return s ? '?' + s : './';
};
// Cities whose name has a word starting with what was typed, the current one left out.
export function cityMatches(
  query: string,
  here = town,
  towns: Record<string, { name: string; local?: boolean }> = TOWNS,
): Found[] {
  const q = normalize(query);
  if (q.length < 2) return [];
  return Object.entries(towns)
    .filter(
      ([id, t]) =>
        id !== here &&
        !t.local &&
        [t.name, ALSO[id] || ''].some((n) => {
          const k = normalize(n.replace(/[()]/g, ' '));
          return k.startsWith(q) || k.includes(' ' + q);
        }),
    )
    .map(([id, t]) => ({ name: t.name, title: t.name, sub: 'City', kind: 'city', href: link(id) }));
}
// Where to land in a zip code: the named street nearest its middle. zips and streets as in index.json.
export function zipPoint(
  { zips = {}, streets = {} }: { zips?: Record<string, number[][] | undefined>; streets?: Record<string, Spot> },
  code: string,
) {
  const rings = zips[code];
  if (!rings) return null;
  const inside = (x: number, y: number) => {
    let hit = false;
    for (const r of rings)
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
        if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i])
          hit = !hit;
    return hit;
  };
  const p = Object.values(streets).filter((s) => inside(s[0], s[1]));
  if (!p.length) return null;
  const m = [p.reduce((t, s) => t + s[0], 0) / p.length, p.reduce((t, s) => t + s[1], 0) / p.length],
    d = (s: Spot) => Math.hypot(s[0] - m[0], s[1] - m[1]);
  return p.reduce((a, b) => (d(b) < d(a) ? b : a));
}
// "at" in the address bar, x,y,heading in local metres, as written by link().
export function landing(search: string): [x: number, y: number, heading: number] | null {
  const v = (new URLSearchParams(search).get('at') ?? '').split(',').map(Number);
  return v.length === 3 && v.every(Number.isFinite) ? [v[0], v[1], v[2]] : null;
}
const go = (code: string, lat?: number, lon?: number) => `?town=${code}` + (lat == null ? '' : `&near=${lat},${lon}`);
// The name and the state of "Springfield, IL". Both are empty when it does not end in a state.
function townAndState(raw: string, counties: Record<string, string>) {
  const m = /^(.*?)[,\s]+([a-z]{2})$/i.exec(raw),
    states = new Set(Object.values(counties).map((c) => c.slice(-2))),
    state = m?.[2].toUpperCase() ?? '';
  return m && states.has(state) ? { name: normalize(m[1]), state } : { name: '', state: '' };
}
// How well a town's name fits what was typed, the best first. k: the name, t: what was typed.
const FITS: ((k: string, t: string) => boolean)[] = [
  (k, t) => k === t || k === 'urban ' + t,
  (k, t) => k !== t && k.startsWith(t),
  (k, t) => t.length > 3 && k.includes(' ' + t) && k !== 'urban ' + t,
];
// At most `most` towns with this name, without the known ones. short: the name and state, when both were typed.
function townRows(
  towns: NonNullable<UsPlaces['towns']>,
  counties: Record<string, string>,
  q: string,
  short: ReturnType<typeof townAndState>,
  most: number,
  known: string[],
) {
  const out: Found[] = [];
  for (const fits of FITS)
    for (const [name, st, code, lat, lon] of towns) {
      if (out.length >= most) break;
      const k = normalize(name),
        full = `${name}, ${st}`;
      if ((fits(k, q) || (short.name && st === short.state && fits(k, short.name))) && !known.includes(full))
        out.push({
          name: full,
          title: full.replace(/^Urban /, ''),
          sub: 'Town in ' + counties[code].replace(/, ..$/, ''),
          kind: 'city',
          href: go(code, lat, lon),
        });
    }
  return out;
}
// Every US town, county and zip code, from us-places.json.gz.
export function nationwide(
  { towns = [], zips = {}, counties = {} }: UsPlaces,
  query: string,
  most = 6,
  known: string[] = [],
): Found[] {
  const raw = query.trim(),
    found: Record<string, Zip | undefined> = zips,
    z = /^\d{5}$/.test(raw) ? found[raw] : undefined;
  if (z)
    return [
      {
        name: raw,
        title: raw,
        sub: `Zip code in ${counties[z[0]]}`,
        kind: 'area',
        href: go(...z),
      },
    ];
  const q = normalize(raw);
  if (q.length < 3) return [];
  const out = townRows(towns, counties, q, townAndState(raw, counties), most, known);
  if (/county|parish|borough/i.test(raw))
    for (const [code, name] of Object.entries(counties)) {
      if (out.length >= most) break;
      if (normalize(name).startsWith(q))
        out.unshift({ name, title: name, sub: 'County', kind: 'area', href: go(code) });
    }
  return out.slice(0, most);
}
// "near" in the address bar: latitude and longitude of a town or zip code. The rider lands on the closest named street.
export function nearSpot(search: string): Point | null {
  const v = (new URLSearchParams(search).get('near') ?? '').split(',').map(Number);
  return v.length === 2 && v.every(Number.isFinite) && Math.abs(v[0]) <= 90 && Math.abs(v[1]) <= 180
    ? [v[0], v[1]]
    : null;
}
// "on" names the street they asked for, and that one is taken when it is there.
export const wishedStreet = (search: string) => new URLSearchParams(search).get('on') ?? '';
export function closest(
  streets: Record<string, Spot>,
  [x, y]: Point,
  built: (street: Spot) => boolean = () => true,
  on = '',
) {
  let best: Spot | null = null,
    far = Infinity;
  const key = streetKey(on),
    same = on
      ? Object.entries(streets)
          .filter(([n, s]) => streetKey(n) === key && built(s))
          .map(([, s]) => s)
      : [];
  for (const s of same.length ? same : Object.values(streets)) {
    const d = Math.hypot(s[0] - x, s[1] - y);
    if (d < far && built(s)) {
      far = d;
      best = s;
    }
  }
  return best;
}
