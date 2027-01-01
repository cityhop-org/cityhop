// Finding a place, a street or a state anywhere in the US by its name: "Coors Field", "La Jolla", "Peachtree Street", "Texas".
// The lists are cut up by first letters (pipeline/names.py and pipeline/streets.py), so typing brings one small piece of each.
// Loaded with the first use of the search box. No drawing here.
import { streetKey } from './addresses.js';
import { link } from './cities.js';
import { normalize } from './search.js';
import { start, pieceFor, fits } from './streets.js';
const FIRST = 3,
  NYC = '36061';
// How a name is spelled in the list: as the search box does, without accents, apostrophes and a "the" in front.
export const nameKey = (s) =>
  normalize(
    s.normalize('NFD').replace(/[\u0300-\u036f'\u2019`"\u201c\u201d\p{Extended_Pictographic}\ufe0f]/gu, ''),
  ).replace(/^the (?=.)/, '');
// The kinds of pipeline/names.py, in its order: what to call them and which icon.
const KINDS = [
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
export async function namesFor(key, get) {
  if (key.length < FIRST) return {};
  let kept = {};
  for (let n = FIRST; ;) {
    const names = await get(start(key, n)),
      next = names[''];
    if (!next) return { ...kept, ...names };
    if (key.length < next) {
      const { '': _, ...best } = names;
      kept = best;
    }
    n = next;
  }
}
// Where counties are, from their zip codes: county => km from the one the rider is in.
function distances({ zips = {} }, here) {
  const sum = {};
  for (const [c, la, lo] of Object.values(zips)) {
    const s = (sum[c] ??= [0, 0, 0]);
    s[0] += la;
    s[1] += lo;
    s[2]++;
  }
  const at = (c) => sum[c] && [sum[c][0] / sum[c][2], sum[c][1] / sum[c][2]],
    home = at(here),
    known = new Map();
  return (c) => {
    if (!known.has(c)) {
      const p = at(c);
      known.set(
        c,
        home && p
          ? Math.hypot((p[0] - home[0]) * 111, (p[1] - home[1]) * 111 * Math.cos((home[0] * Math.PI) / 180))
          : 4000,
      );
    }
    return known.get(c);
  };
}
const nearer = (km) => Math.max(0, 12 - 3 * Math.log10(1 + km)); // 12 in the same county, 6 at 100 km, 2 across the country
const town = (c) => (c === NYC ? 'nyc' : c);
// What was typed after a comma, or as last words, must fit the county, its state or a town in it: "coors field denver".
function readings(q) {
  const [head, ...tail] = q.split(','),
    words = nameKey(head).split(' '),
    after = normalize(tail.join(' ')),
    out = [];
  for (let cut = 0; cut < Math.min(4, words.length) && (!cut || !after); cut++)
    out.push([
      words.slice(0, words.length - cut).join(' '),
      [words.slice(words.length - cut).join(' '), after].filter(Boolean).join(' '),
    ]);
  return out.filter(([k], n) => k.length >= (n ? FIRST + 2 : FIRST));
}
const how = (name, key) =>
  name === key
    ? 40
    : name.startsWith(key + ' ')
      ? 20
      : name.startsWith(key)
        ? 15
        : (' ' + name).includes(' ' + key)
          ? 8
          : 0;
// Places, best first: {name, title, sub, kind, county, point, href, whole, fame, score}.
export async function places(q, us, get, here = '') {
  const far = distances(us, here);
  for (const [key, rest] of readings(q)) {
    const ok = fits(rest, us),
      names = await namesFor(key, get),
      out = [];
    for (const [name, list] of Object.entries(names)) {
      const k = nameKey(name),
        fit = how(k, key);
      if (!fit) continue;
      const all = list
        .filter((r) => us.counties?.[r[0]] && ok(r[0]))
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
            point = r.slice(1, 4);
          return {
            ...o,
            name,
            title: name,
            sub: `${word} in ${us.counties[r[0]]}`,
            kind: icon,
            county: r[0],
            point,
            href: link(town(r[0]), point),
          };
        });
  }
  return [];
}
const proper = (s) => s.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase());
// A street's name without the part of town it is in: Peachtree Street Northeast is Peachtree Street to most people.
const plain = (k) => k.replace(/ (north|south|east|west|northeast|northwest|southeast|southwest)$/, '');
// Streets without a house number, one row for each county that has it. The county you are in is left to the search box's own list.
export async function streets(q, us, get, here = '') {
  const far = distances(us, here),
    [head, ...tail] = q.split(','),
    words = streetKey(head).split(' '),
    after = normalize(tail.join(' '));
  for (let cut = 0; cut < Math.min(4, words.length) && (!cut || !after); cut++) {
    const key = words.slice(0, words.length - cut).join(' ');
    if (key.length < FIRST + !!cut * 2) break;
    const ok = fits([words.slice(words.length - cut).join(' '), after].filter(Boolean).join(' '), us),
      { names } = await pieceFor(key, get),
      by = new Map();
    for (const [name, list] of Object.entries(names)) {
      const k = streetKey(name),
        fit = plain(k) === key ? 40 : how(k, key);
      if (fit < 15) continue;
      for (const [c, zip, low, high] of list) {
        if (c === here || !us.zips[zip] || !ok(c)) continue;
        const id = k + c,
          o = by.get(id) || { name, k, c, zip, fit, zips: new Set(), span: 0, most: 0 };
        o.zips.add(zip);
        o.span += high - low;
        if (high - low >= o.most) {
          o.most = high - low;
          o.zip = zip;
        }
        by.set(id, o);
      }
    }
    const out = [...by.values()].map((o) => ({
      ...o,
      score: o.fit * 0.7 + 2.5 * Math.log2(1 + o.zips.size) + Math.log10(1 + o.span) + nearer(far(o.c)),
    }));
    if (out.length)
      return out
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map((o) => {
          const [, lat, lon] = us.zips[o.zip],
            title = proper(o.k);
          return {
            name: o.k + o.c,
            title,
            sub: `Street in ${us.counties[o.c]}`,
            kind: 'street',
            county: o.c,
            whole: o.fit >= 20,
            fame: 0,
            score: o.score,
            href: `?town=${o.c}&near=${lat},${lon}&on=${encodeURIComponent(title)}`,
          };
        });
  }
  return [];
}
// A state by its name, arriving in its largest city.
export function states(q, { states = {} }) {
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
// Everything above for one question, each list on its own: one that cannot be had leaves the other, and failed says so. book(folder, mark) gives a list's pieces.
export async function everywhere(q, us, book, here) {
  let failed = false;
  const none = () => {
      failed = true;
      return [];
    },
    [a, b] = await Promise.all([
      us.names ? places(q, us, book('names', us.names), here).catch(none) : [],
      us.streets ? streets(q, us, book('streets', us.streets), here).catch(none) : [],
    ]);
  return { states: states(q, us), places: a, streets: b, big: us.big || [], failed };
}
// One list from the search box's own results and those above. own: rows of this county, best first. towns: whole US. Famous names go before a
// shop here that carries the same one, and large cities before both; otherwise this county comes first.
const KNOWN = 2,
  GREAT = 5;
export function blend(q, own, towns, found, most = 8) {
  const key = nameKey(q),
    same = (t) => nameKey(t) === key,
    seen = new Set(),
    out = [],
    add = (...l) => {
      for (const r of l) {
        const id = nameKey(r.title) + '|' + (r.county || r.sub);
        if (r && !seen.has(id) && out.length < most) {
          seen.add(id);
          out.push(r);
        }
      }
    },
    mine = own.filter((r) => same(r.title)),
    others = own.filter((r) => !same(r.title)),
    starts = others.filter((r) => nameKey(r.title).startsWith(key)),
    { states: st = [], places: p = [], streets: s = [], big = [] } = found || {},
    have = new Set(own.map((r) => nameKey(r.title))),
    wide = p.filter((r) => !(r.here && have.has(nameKey(r.title)))),
    whole = wide.filter((r) => r.whole),
    city = towns.filter((r) => same(r.title) || same(r.title.replace(/, [A-Z]{2}$/, '')));
  add(...st.filter((r) => r.whole));
  add(...city.filter((r) => big.includes(r.title)).slice(0, 2));
  add(...whole.filter((r) => r.fame >= GREAT).slice(0, 2));
  add(...mine.slice(0, 3));
  add(...city.slice(0, 1));
  add(...whole.filter((r) => r.fame >= KNOWN).slice(0, 3));
  const best = wide.filter((r) => !r.whole && r.fame >= KNOWN);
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
