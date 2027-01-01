// Suggesting an address anywhere in the US while it is being typed: "3003 caminito" in New York finds San Diego.
// The list of streets is cut up by how their names start (see pipeline/streets.py), so typing brings one small piece of it.
import type { StreetPiece, StreetRow, UsPlaces, Zip } from './formats.ts';
import type { Found } from './search.ts';
import { parse, streetKey, spellOut, fit } from './addresses.ts';
import { normalize } from './search.ts';
import type { Full } from './anywhere.ts';
const FIRST = 3;
export const start = (key: string, letters: number) =>
  key
    .slice(0, letters)
    .padEnd(letters, '_')
    .replace(/[^a-z0-9]/g, '_');
// The piece for a street name: {names: {name: [[county, zip, low, high], ...]}, more}. more: a few more letters would find more.
export type Get = (start: string) => Promise<StreetPiece>;
export async function pieceFor(key: string, get: Get): Promise<{ names: StreetPiece; more: boolean }> {
  if (key.length < FIRST) return { names: {}, more: true };
  for (let n = FIRST, more = false; ;) {
    more ||= key.length < n;
    const names = await get(start(key, n)),
      deeper = names[''];
    if (typeof deeper !== 'number' || !deeper) return { names, more };
    n = deeper;
  }
}
// What was typed after the street, such as "san diego" or "ca", must fit the county, its state or a town in it.
export type Test = (county: string) => boolean;
export function fits(rest: string, { towns = [], counties = {} }: UsPlaces): Test {
  if (!rest) return () => true;
  const labels: Record<string, string | undefined> = counties,
    short = rest.split(' ').at(-1) ?? '',
    state =
      /^[a-z]{2}$/.test(short) && Object.values(counties).some((c) => c.endsWith(', ' + short.toUpperCase()))
        ? short.toUpperCase()
        : '',
    name = state ? rest.slice(0, -3).trim() : rest,
    held = new Set(
      name ? towns.filter((t) => normalize(t[0]).startsWith(name) && (!state || t[1] === state)).map((t) => t[2]) : [],
    );
  return (code) => {
    const label = labels[code] || '';
    return (
      held.has(code) ||
      normalize(label).startsWith(rest) ||
      (!!state && label.endsWith(', ' + state) && (!name || normalize(label).startsWith(name)))
    );
  };
}
// The way to a street whose number nobody knows: the end of it that is closest to the middle of its zip code.
export const toStreet = (
  name: string,
  zip: string,
  county: string,
  { zips = {}, counties }: UsPlaces,
  [, lat, lon]: Zip = zips[zip],
): Found => ({
  name: name + zip + county,
  title: spellOut(name),
  sub: `Street in ${zip}, ${counties?.[county] || ''}`,
  kind: 'street',
  county,
  without: true,
  href: `?town=${county}&near=${lat},${lon}&on=${encodeURIComponent(name)}`,
});
// Where a street is that has no house numbers, for a full address: in its zip code. A street without any number may also be
// one zip code over, because that one was only read off the map.
export async function streetOf(a: Full, us: UsPlaces, get: Get): Promise<Found | null> {
  const { names } = await pieceFor(a.street, get),
    near = (a.zip || a.like || '').slice(0, 3),
    zips: Record<string, Zip | undefined> = us.zips ?? {},
    out: { name: string; zip: string; county: string; good: number }[] = [];
  for (const [name, list] of Object.entries(names)) {
    const good = fit(a.street, streetKey(name));
    if (good && typeof list !== 'number')
      for (const [county, zip, , high] of list)
        if (a.zip && high ? zip === a.zip : near ? zip.startsWith(near) : county === a.at[0])
          out.push({ name, zip, county, good: good + 4 * +(zip === a.zip) + 2 * +(county === a.at[0]) });
  }
  const best = out.sort((x, y) => y.good - x.good).at(0);
  return best ? toStreet(best.name, best.zip, best.county, us, zips[best.zip] ?? a.at) : null;
}
// {rows, more} for "3003 caminito" or "3003 caminito arenoso san diego". Whole names first, then this county, this state, and the
// counties with the most zip codes. A street of that name without that number comes as a row with `without`. here: the county the rider is in.
interface Hit {
  whole: number;
  name: string;
  zip: string;
  county: string;
  near: number;
  size: number;
}
export async function suggest(
  q: string,
  us: UsPlaces,
  get: Get,
  here = '',
  most = 6,
): Promise<{ rows: Found[]; more: boolean } | null> {
  const a = parse(q);
  if (!a || !us.zips) return null;
  const comma = normalize(
      q
        .split(',')
        .slice(1)
        .join(' ')
        .replace(/\d{5}(-\d{4})?\s*$/, ''),
    ),
    { names, more } = await pieceFor(a.street, get),
    size: Record<string, number | undefined> = {},
    zips: Record<string, Zip | undefined> = us.zips,
    counties: Record<string, string | undefined> = us.counties ?? {},
    home = counties[here]?.slice(-2);
  for (const [c] of Object.values(us.zips)) size[c] = (size[c] ?? 0) + 1;
  const close = (c: string) => (c === here ? 2 : home && counties[c]?.endsWith(home) ? 1 : 0),
    streets: [name: string, list: StreetRow[], key: string][] = [];
  for (const [name, list] of Object.entries(names))
    if (typeof list !== 'number') streets.push([name, list, streetKey(name)]);
  // The last words may be the town: "caminito san diego". Tried only when no street has them in its name.
  const words = a.street.split(' ');
  const out: Hit[] = [],
    lost: Hit[] = [];
  for (let cut = 0; cut < Math.min(4, words.length) && !out.length && !lost.length; cut++) {
    const street = words.slice(0, words.length - cut).join(' '),
      town = words.slice(words.length - cut).join(' '),
      tests = new Map<string, Test>(),
      test = (rest: string) => {
        let t = tests.get(rest);
        if (!t) tests.set(rest, (t = fits(rest, us)));
        return t;
      };
    for (const [name, list, key] of streets) {
      const whole = fit(street, key);
      if (!whole && !key.startsWith(street)) continue;
      const ok = test(
        [whole && street.startsWith(key) ? street.slice(key.length).trim() : '', town, comma].filter(Boolean).join(' '),
      );
      for (const [county, zip, low, high] of list)
        if (zips[zip] && (!a.zip || zip === a.zip) && ok(county)) {
          const has = a.number >= low && a.number <= high && high > 0;
          if (has || whole)
            (has ? out : lost).push({ whole, name, zip, county, near: close(county), size: size[county] ?? 0 });
        }
    }
  }
  for (const l of [out, lost])
    l.sort((x, y) => y.whole - x.whole || y.near - x.near || y.size - x.size || (x.name < y.name ? -1 : 1));
  const known = out.some((r) => r.whole),
    once = new Set<string>(),
    lanes = known
      ? []
      : lost
          .filter((r) => {
            const k = r.county + r.name,
              yes = !once.has(k);
            once.add(k);
            return yes;
          })
          .slice(0, 3)
          .map((r) => toStreet(r.name, r.zip, r.county, us));
  return {
    more,
    rows: [
      ...lanes,
      ...out.slice(0, most - lanes.length).map((r) => {
        const title = `${a.number} ${spellOut(r.name)}`;
        return {
          name: title + r.zip,
          title,
          sub: `${r.zip}, ${counties[r.county] || ''}`,
          kind: 'address',
          county: r.county,
          ask: `${title}, ${r.zip}`,
        };
      }),
    ],
  };
}
