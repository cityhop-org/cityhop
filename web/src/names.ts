// Finding a place, a street or a state anywhere in the US by its name: "Coors Field", "La Jolla", "Peachtree Street", "Texas".
// The lists are cut up by first letters (pipeline/names.py and pipeline/streets.py), so typing brings one small piece of each.
// Loaded with the first use of the search box. No drawing here.
import type { NamePiece, NameRow, StreetPiece, UsPlaces, Zip } from './formats.ts';
import type { Found } from './search.ts';
import type { Get as GetStreets } from './streets.ts';
import type { Point, Spot } from './types.ts';
import { streetKey, plain } from './addresses.ts';
import { link } from './cities.ts';
import { normalize } from './search.ts';
import { start, pieceFor, fits } from './streets.ts';
const FIRST = 3,
  NYC = '36061';
type Get = (start: string) => Promise<NamePiece>;
// Gives the pieces of a list, by the mark in its name.
export interface Book {
  names: (mark: string) => Get;
  streets: (mark: string) => GetStreets;
}
// A row from one of the lists. whole: its name is all that was typed. fame: how well known it is, see pipeline/names.py.
export interface Named extends Found {
  whole: boolean;
  fame?: number;
  score?: number;
}
export interface Everywhere {
  states: Named[];
  places: Named[];
  streets: Named[];
  big: string[];
  failed: boolean;
}
// How a name is spelled in the list: as the search box does, without accents, apostrophes and a "the" in front.
export const nameKey = (s: string) =>
  normalize(
    s.normalize('NFD').replace(/[\u0300-\u036f'\u2019`"\u201c\u201d\p{Extended_Pictographic}\ufe0f]/gu, ''),
  ).replace(/^the (?=.)/, '');
// The kinds of pipeline/names.py, in its order: what to call them and which icon.
const KINDS: [word: string, icon: string][] = [
  ['Place', 'place'],
  ['Neighbourhood', 'area'],
  ['City', 'city'],
  ['Park', 'area'],
  ['Stadium', 'place'],
  ['Sight', 'place'],
  ['Museum', 'place'],
  ['Nature', 'area'],
  ['School', 'school'],
  ['Airport', 'place'],
  ['Station', 'place'],
  ['Bridge', 'place'],
  ['Building', 'place'],
  ['Island', 'area'],
  ['Street', 'street'],
];
// Names that may fit a key. Where a list was cut finer than what was typed, the best known names of it come with the cut.
export async function namesFor(key: string, get: Get): Promise<NamePiece> {
  if (key.length < FIRST) return {};
  let kept: NamePiece = {};
  for (let n = FIRST; ;) {
    const names = await get(start(key, n)),
      next = names[''];
    if (typeof next !== 'number' || !next) return { ...kept, ...names };
    if (key.length < next) {
      const { '': _, ...best } = names;
      kept = best;
    }
    n = next;
  }
}
// Where counties are, from their zip codes: county => km from the one the rider is in.
function distances({ zips = {} }: UsPlaces, here: string) {
  const sum: Record<string, [lat: number, lon: number, zips: number] | undefined> = {};
  for (const [c, la, lo] of Object.values(zips)) {
    const s = (sum[c] ??= [0, 0, 0]);
    s[0] += la;
    s[1] += lo;
    s[2]++;
  }
  const at = (c: string): Point | undefined => {
      const s = sum[c];
      return s && [s[0] / s[2], s[1] / s[2]];
    },
    home = at(here),
    known = new Map<string, number>();
  return (c: string) => {
    let km = known.get(c);
    if (km === undefined) {
      const p = at(c);
      km =
        home && p
          ? Math.hypot((p[0] - home[0]) * 111, (p[1] - home[1]) * 111 * Math.cos((home[0] * Math.PI) / 180))
          : 4000;
      known.set(c, km);
    }
    return km;
  };
}
const nearer = (km: number) => Math.max(0, 12 - 3 * Math.log10(1 + km)); // 12 in the same county, 6 at 100 km, 2 across the country
const town = (c: string) => (c === NYC ? 'nyc' : c);
// What was typed after a comma, or as last words, must fit the county, its state or a town in it: "coors field denver".
function readings(q: string) {
  const [head, ...tail] = q.split(','),
    words = nameKey(head).split(' '),
    after = normalize(tail.join(' ')),
    out: [key: string, rest: string][] = [];
  for (let cut = 0; cut < Math.min(4, words.length) && (!cut || !after); cut++)
    out.push([
      words.slice(0, words.length - cut).join(' '),
      [words.slice(words.length - cut).join(' '), after].filter(Boolean).join(' '),
    ]);
  return out.filter(([k], n) => k.length >= (n ? FIRST + 2 : FIRST));
}
function how(name: string, key: string) {
  if (name === key) return 40;
  if (name.startsWith(key + ' ')) return 20;
  if (name.startsWith(key)) return 15;
  return (' ' + name).includes(' ' + key) ? 8 : 0;
}
// Places, best first: {name, title, sub, kind, county, point, href, whole, fame, score}.
export async function places(q: string, us: UsPlaces, get: Get, here = ''): Promise<Named[]> {
  const far = distances(us, here),
    counties: Record<string, string | undefined> = us.counties ?? {};
  for (const [key, rest] of readings(q)) {
    const ok = fits(rest, us),
      names = await namesFor(key, get),
      out: { name: string; r: NameRow; whole: boolean; fame: number; score: number }[] = [];
    for (const [name, list] of Object.entries(names)) {
      if (typeof list === 'number') continue;
      const k = nameKey(name),
        fit = how(k, key);
      if (!fit) continue;
      const all = list
        .filter((r) => counties[r[0]] && ok(r[0]))
        .map((r) => ({
          name,
          r,
          whole: k === key,
          fame: r[5] || 0,
          score: fit + Math.min(30, r[5] || 0) + nearer(far(r[0])) - k.length / 40,
        }))
        .sort((a, b) => b.score - a.score);
      out.push(...all.slice(0, fit === 40 ? 4 : 2));
    }
    if (out.length)
      return out
        .sort((a, b) => b.score - a.score)
        .slice(0, 16)
        .map(({ name, r, ...o }) => {
          const [word, icon] = KINDS[r[4] || 0],
            point: Spot = [r[1], r[2], r[3]];
          return {
            ...o,
            name,
            title: name,
            sub: `${word} in ${counties[r[0]]}`,
            kind: icon,
            county: r[0],
            point,
            href: link(town(r[0]), point),
          };
        });
  }
  return [];
}
const proper = (s: string) => s.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase());
// Streets without a house number, one row for each county that has it. The county you are in is left to the search box's own list.
interface Road {
  name: string;
  k: string;
  c: string;
  at: Zip; // where its longest piece is
  fit: number;
  zips: Set<string>;
  span: number;
  most: number;
}
// The roads in a piece of the list that fit key, in the counties where ok says yes, each with all its zip codes.
function roadsIn(names: StreetPiece, key: string, zips: Record<string, Zip | undefined>, ok: (c: string) => boolean) {
  const by = new Map<string, Road>();
  for (const [name, list] of Object.entries(names)) {
    if (typeof list === 'number') continue;
    const k = streetKey(name),
      fit = plain(k) === key ? 40 : how(k, key);
    if (fit < 15) continue;
    for (const [c, zip, low, high] of list) {
      const at = zips[zip];
      if (!at || !ok(c)) continue;
      const id = k + c,
        o: Road = by.get(id) ?? { name, k, c, at, fit, zips: new Set(), span: 0, most: 0 };
      o.zips.add(zip);
      o.span += high - low;
      if (high - low >= o.most) {
        o.most = high - low;
        o.at = at;
      }
      by.set(id, o);
    }
  }
  return [...by.values()];
}
function roadRow({ k, c, at: [, lat, lon], fit }: Road, score: number, county: string | undefined): Named {
  const title = proper(k);
  return {
    name: k + c,
    title,
    sub: `Street in ${county}`,
    kind: 'street',
    county: c,
    whole: fit >= 20,
    fame: 0,
    score,
    href: `?town=${c}&near=${lat},${lon}&on=${encodeURIComponent(title)}`,
  };
}
export async function streets(q: string, us: UsPlaces, get: GetStreets, here = ''): Promise<Named[]> {
  const far = distances(us, here),
    counties: Record<string, string | undefined> = us.counties ?? {},
    [head, ...tail] = q.split(','),
    words = streetKey(head).split(' '),
    after = normalize(tail.join(' '));
  for (let cut = 0; cut < Math.min(4, words.length) && (!cut || !after); cut++) {
    const key = words.slice(0, words.length - cut).join(' ');
    if (key.length < FIRST + (cut ? 2 : 0)) break;
    const ok = fits([words.slice(words.length - cut).join(' '), after].filter(Boolean).join(' '), us),
      { names } = await pieceFor(key, get),
      out = roadsIn(names, key, us.zips ?? {}, (c) => c !== here && ok(c)).map((o) => ({
        o,
        score: o.fit * 0.7 + 2.5 * Math.log2(1 + o.zips.size) + Math.log10(1 + o.span) + nearer(far(o.c)),
      }));
    if (out.length)
      return out
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map(({ o, score }) => roadRow(o, score, counties[o.c]));
  }
  return [];
}
// A state by its name, arriving in its largest city.
export function states(q: string, { states = {} }: UsPlaces): Named[] {
  const k = normalize(q);
  return k.length < 4
    ? []
    : Object.values(states)
        .filter(([n]) => normalize(n).startsWith(k))
        .map(([name, county, lat, lon]) => ({
          name,
          title: name,
          sub: 'State',
          kind: 'area',
          whole: normalize(name) === k,
          href: `?town=${county}&near=${lat},${lon}`,
        }));
}
// Everything above for one question, each list on its own: one that cannot be had leaves the other, and failed says so. book gives a list's pieces.
export async function everywhere(q: string, us: UsPlaces, book: Book, here?: string): Promise<Everywhere> {
  let failed = false;
  const none = (): Named[] => {
      failed = true;
      return [];
    },
    [a, b] = await Promise.all([
      us.names ? places(q, us, book.names(us.names), here).catch(none) : [],
      us.streets ? streets(q, us, book.streets(us.streets), here).catch(none) : [],
    ]);
  return { states: states(q, us), places: a, streets: b, big: us.big ?? [], failed };
}
// One list from the search box's own results and those above. own: rows of this county, best first. towns: whole US. Famous names go before a
// shop here that carries the same one, and large cities before both; otherwise this county comes first.
const KNOWN = 2,
  GREAT = 5;
export function blend(q: string, own: Found[], towns: Found[], found: Partial<Everywhere> | null, most = 8): Found[] {
  const key = nameKey(q),
    same = (t: string) => nameKey(t) === key,
    seen = new Set<string>(),
    out: Found[] = [],
    add = (...l: Found[]) => {
      for (const r of l) {
        const id = nameKey(r.title) + '|' + (r.county || r.sub);
        if (!seen.has(id) && out.length < most) {
          seen.add(id);
          out.push(r);
        }
      }
    },
    mine = own.filter((r) => same(r.title)),
    others = own.filter((r) => !same(r.title)),
    starts = others.filter((r) => nameKey(r.title).startsWith(key)),
    { states: st = [], places: p = [], streets: s = [], big = [] } = found ?? {},
    have = new Set(own.map((r) => nameKey(r.title))),
    wide = p.filter((r) => !(r.here && have.has(nameKey(r.title)))),
    whole = wide.filter((r) => r.whole),
    city = towns.filter((r) => same(r.title) || same(r.title.replace(/, [A-Z]{2}$/, '')));
  add(...st.filter((r) => r.whole));
  add(...city.filter((r) => big.includes(r.title)).slice(0, 2));
  add(...whole.filter((r) => (r.fame ?? 0) >= GREAT).slice(0, 2));
  add(...mine.slice(0, 3));
  add(...city.slice(0, 1));
  add(...whole.filter((r) => (r.fame ?? 0) >= KNOWN).slice(0, 3));
  const best = wide.filter((r) => !r.whole && (r.fame ?? 0) >= KNOWN);
  add(...starts.slice(0, 1));
  add(...best.slice(0, 2));
  add(...starts.slice(0, wide.length || s.length ? 3 : most));
  add(...s.filter((r) => r.whole).slice(0, 2));
  add(...whole.slice(0, 2));
  add(...best.slice(0, 3));
  add(
    ...city,
    ...towns.slice(0, 3),
    ...others.slice(0, 2),
    ...wide.slice(0, 3),
    ...st,
    ...s,
    ...towns,
    ...others,
    ...wide,
  );
  return out;
}
