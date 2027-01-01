// Finding a house number. Census data gives the numbers at both ends of each piece of street (see pipeline/addresses.py),
// and the house is taken to be the same share of the way along.
import type { Exact, Houses } from './formats.ts';
import type { Spot } from './types.ts';
import { normalize } from './search.ts';
const DIRECTION: Record<string, string | undefined> = {
  n: 'north',
  s: 'south',
  e: 'east',
  w: 'west',
  ne: 'northeast',
  nw: 'northwest',
  se: 'southeast',
  sw: 'southwest',
  hwy: 'highway',
  plz: 'plaza',
  trce: 'trace',
  xing: 'crossing',
  pt: 'point',
  aly: 'alley',
  crk: 'creek',
  mt: 'mount',
};
'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth'
  .split(' ')
  .forEach((w, i) => (DIRECTION[w] = String(i + 1) + (['st', 'nd', 'rd'][i] || 'th')));
// The Census shortens Spanish words: its "Cmt Arenoso" is Caminito Arenoso. The last word is left alone, it may still be being typed.
const SPANISH: Record<string, string | undefined> = {
  cmt: 'caminito',
  cmto: 'caminito',
  camto: 'caminito',
  cam: 'camino',
  cmno: 'camino',
  cll: 'calle',
  pso: 'paseo',
  vis: 'vista',
};
export const spellOut = (name: string) =>
  name.replace(/\b(Cmto?|Camto|Cam|Cmno|Cll|Pso|Vis)\b(?=\s)/g, (w: string) => {
    const f = SPANISH[w.toLowerCase()] ?? w;
    return f[0].toUpperCase() + f.slice(1);
  });
export const streetKey = (s: string) =>
  normalize(s)
    .split(' ')
    .map((w, i, all) => (i < all.length - 1 && SPANISH[w]) || DIRECTION[w] || w)
    .join(' ');
// A street's name without the part of town it is in: Peachtree Street Northeast is Peachtree Street to most people.
export const plain = (key: string) =>
  key.replace(/ (north|south|east|west|northeast|northwest|southeast|southwest)$/, '');
// How well a street fits what was typed: 2 the same name, 0 another street, 1 the same but for an apartment or the part of town, which
// people leave out and the Census puts on either end: N Skinker Blvd is its Skinker Blvd N. Two different parts are two streets.
const SIDE = /^(north|south|east|west|northeast|northwest|southeast|southwest)$/;
const parts = (key: string) => {
  const w = key.split(' ');
  let side = '';
  if (w.length > 2 && SIDE.test(w[0])) side = w.shift() ?? '';
  else if (w.length > 2 && SIDE.test(w[w.length - 1])) side = w.pop() ?? '';
  return [w.join(' '), side];
};
// How a name starts, as files that hold many streets are called: 'oak street' is in 'oak'.
export const start = (key: string, letters: number) =>
  key
    .slice(0, letters)
    .padEnd(letters, '_')
    .replace(/[^a-z0-9]/g, '_');
// The piece of a county's exact house numbers that has this street. N Main St and Main St S are both in 'mai'.
export const pieceKey = (street: string) => start(parts(street)[0], 3);
export function fit(typed: string, key: string) {
  if (typed === key) return 2;
  if (typed.startsWith(key + ' ')) return 1;
  const [a, s] = parts(typed),
    [b, t] = parts(key);
  return a === b && (!s || !t || s === t) ? 1 : 0;
}
// The closest we can get to a number that is not on record: {number, point} of the nearest one on that street. p: its pieces.
export function nearestNumber(p: number[], number: number) {
  let best: { number: number; point: Spot } | null = null,
    far = Infinity;
  for (let i = 0; i < p.length; i += 7) {
    const a = p[i],
      step = p[i + 1],
      n = Math.max(Math.min(a, a + step), Math.min(Math.max(a, a + step), number)),
      d = Math.abs(n - number) + ((a - number) % 2 && step % 2 === 0 ? 4 : 0);
    if (d >= far) continue;
    far = d;
    const t = step ? (n - a) / step : 0.5,
      dx = p[i + 5] - p[i + 3],
      dy = p[i + 6] - p[i + 4];
    best = {
      number: (n - a) % 2 && step % 2 === 0 ? n + (n < Math.max(a, a + step) ? 1 : -1) : n,
      point: [p[i + 3] + dx * t, p[i + 4] + dy * t, Math.atan2(dx, dy)],
    };
  }
  return best;
}
// '3003 Carlsbad Blvd, Carlsbad, CA 92008' to {number, street key, zip}. null when it does not start with a number and a letter.
export interface Asked {
  number: number;
  street: string;
  zip: string;
}
export function parse(q: string): Asked | null {
  const m = /^(\d{1,6})\s+(\S.*)$/.exec(q.trim());
  if (!m || !/[a-z]/i.test(m[2])) return null;
  const zip = /\b(\d{5})(?:-\d{4})?\s*$/.exec(m[2]);
  const text = zip ? m[2].slice(0, zip.index) : m[2];
  return { number: +m[1], street: streetKey(text.split(',')[0]), zip: zip?.[1] ?? '' };
}
// The other way round: the likely number and street of a house at x, y, from the nearest piece of street on its side. '' when none is near.
export function numberAt(streets: Houses[], x: number, y: number, far = 60) {
  let best = '',
    near = far;
  for (const [name, , p] of streets)
    for (let i = 0; i < p.length; i += 7) {
      const ax = p[i + 3],
        ay = p[i + 4],
        dx = p[i + 5] - ax,
        dy = p[i + 6] - ay,
        l = dx * dx + dy * dy;
      if (!l || ((x - ax) * dy - (y - ay) * dx > 0 ? 1 : 0) !== p[i + 2]) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)),
        d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
      if (d < near) {
        const step = p[i + 1],
          by = step % 2 ? 1 : 2;
        near = d;
        best = `${p[i] + Math.round((step * t) / by) * by} ${spellOut(name)}`;
      }
    }
  return best;
}
// Which side of its street a house number is on. sides(streets) gives (address, x, y), with the spot a record puts it at, which is
// often in the roadway; that gives a test for other spots nearby: true on the side with such numbers. null when the numbers don't tell.
export type Side = (x: number, y: number) => boolean;
interface Edge {
  d: number;
  right: number;
  ax: number;
  ay: number;
  dx: number;
  dy: number;
}
// The piece of street at p[i], if it has numbers like this one and is near x, y. d counts more when the number is beyond its ends.
function edgeAt(p: number[], i: number, number: number, x: number, y: number, far: number): Edge | null {
  const a = p[i],
    step = p[i + 1],
    b = a + step;
  if (step % 2 || (number - a) % 2) return null;
  const ax = p[i + 3],
    ay = p[i + 4],
    dx = p[i + 5] - ax,
    dy = p[i + 6] - ay,
    l = dx * dx + dy * dy;
  if (!l) return null;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)),
    d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
  if (d > far) return null;
  const off = number < Math.min(a, b) || number > Math.max(a, b) ? far : 0;
  return { d: d + off, right: p[i + 2], ax, ay, dx, dy };
}
// The closer of two, or null when that is not clear.
function closer(l: Edge | null, r: Edge | null) {
  if (!l || !r) return l ?? r;
  if (Math.abs(l.d - r.d) < 1) return null;
  return l.d < r.d ? l : r;
}
export function sides(streets: Houses[], far = 120) {
  const by = new Map<string, number[][]>();
  for (const [name, , p] of streets) {
    const k = streetKey(name),
      own = by.get(k);
    if (own) own.push(p);
    else by.set(k, [p]);
  }
  return (address: string, x: number, y: number): Side | null => {
    const q = parse(address);
    if (!q) return null;
    const best: [Edge | null, Edge | null] = [null, null];
    for (const p of by.get(q.street) || [])
      for (let i = 0; i < p.length; i += 7) {
        const e = edgeAt(p, i, q.number, x, y, far),
          known = e && best[e.right];
        if (e && (!known || e.d < known.d)) best[e.right] = e;
      }
    const o = closer(...best);
    return o && ((u, v) => ((u - o.ax) * o.dy - (v - o.ay) * o.dx > 0 ? 1 : 0) === o.right);
  };
}
// find(query, me) gives up to `most` {title, zip, fit, point: [x, y, facing]}, the best fit first, then the nearest. fit 0: a longer name that starts this way.
export interface Address {
  d: number;
  fit: number;
  title: string;
  zip: string;
  point: Spot;
  exact?: boolean; // the point is the house itself and not a spot on the street
  twin?: string; // the same number stands twice on this street: which of the two
}
// Whether a piece of street with numbers from a to a + step has this one: an even step has only odd or only even numbers.
const numbered = (a: number, step: number, number: number) =>
  number >= Math.min(a, a + step) && number <= Math.max(a, a + step) && !((number - a) % 2 && step % 2 === 0);
export function addressIndex(streets: Houses[]) {
  const rows = streets.map(([name, zip, p]) => ({ name, zip, p, key: streetKey(name) }));
  return (query: string, me: { x: number; y: number }, most = 5): Address[] => {
    const q = parse(query);
    if (!q) return [];
    const best = new Map<string, Address>();
    for (const r of rows) {
      if (q.zip && r.zip !== q.zip) continue;
      const good = fit(q.street, r.key);
      if (!good && !r.key.startsWith(q.street)) continue;
      const p = r.p;
      for (let i = 0; i < p.length; i += 7) {
        const a = p[i],
          step = p[i + 1];
        if (!numbered(a, step, q.number)) continue;
        const t = step ? (q.number - a) / step : 0.5,
          right = p[i + 2],
          dx = p[i + 5] - p[i + 3],
          dy = p[i + 6] - p[i + 4],
          x = p[i + 3] + dx * t,
          y = p[i + 4] + dy * t,
          d = Math.hypot(x - me.x, y - me.y) + (2 - good) * 1e7,
          id = r.name + r.zip,
          known = best.get(id);
        if (!known || known.d > d)
          best.set(id, {
            d,
            fit: good,
            title: `${q.number} ${spellOut(r.name)}`,
            zip: r.zip,
            point: [x, y, Math.atan2(dx, dy) + ((right ? 1 : -1) * Math.PI) / 2],
          });
      }
    } // turned towards the house
    return [...best.values()].sort((a, b) => a.d - b.d).slice(0, most);
  };
}
// A street with exact numbers, its steps added up: {name, zip, key, spots: [[number, x, y], ...]}.
export interface ExactStreet {
  name: string;
  zip: string;
  key: string;
  spots: [number: number, x: number, y: number][];
}
export function exactStreet([name, zip, numbers, xs, ys]: Exact): ExactStreet {
  let n = 0,
    x = 0,
    y = 0;
  return {
    name,
    zip,
    key: streetKey(name),
    spots: numbers.map((step, i) => [(n += step), (x += xs[i]), (y += ys[i])]),
  };
}
// Two houses with one address, such as on two roads with one name: which is which.
function which([, x, y]: ExactStreet['spots'][number], [, u, v]: ExactStreet['spots'][number]) {
  if (Math.abs(y - v) >= Math.abs(x - u)) return y > v ? 'the northern one' : 'the southern one';
  return x > u ? 'the eastern one' : 'the western one';
}
// The same question as addressIndex answers, asked of exact numbers, in every zip code: a county and the Census do not always agree on
// that. A number that stands twice on a street is two rows.
export function exactHits(streets: ExactStreet[], query: string, me: { x: number; y: number }): Address[] {
  const q = parse(query);
  if (!q) return [];
  const out: Address[] = [];
  for (const { name, zip, key, spots } of streets) {
    const good = fit(q.street, key);
    if (!good && !key.startsWith(q.street)) continue;
    const same = spots.filter(([n]) => n === q.number);
    same.forEach((p, i) => {
      out.push({
        d: Math.hypot(p[1] - me.x, p[2] - me.y) + (2 - good) * 1e7,
        fit: good,
        title: `${q.number} ${spellOut(name)}`,
        zip,
        point: [p[1], p[2]],
        exact: true,
        ...(same.length > 1 && { twin: which(p, same[i ? 0 : 1]) }),
      });
    });
  }
  return out.sort((a, b) => a.d - b.d);
}
// Exact hits first, then the ranges. One that is about the same house as an exact hit, the same street in the same zip code or close
// by, gives way to it. ok: whether a zip code is the one that was asked for.
const SAME = 300; // metres
export function exactFirst(exact: Address[], ranges: Address[], ok: (zip: string) => boolean, most = 5): Address[] {
  const street = (a: Address) => parse(a.title)?.street ?? '',
    better = (r: Address) =>
      exact.find(
        (e) =>
          fit(street(e), street(r)) > 0 &&
          (e.zip === r.zip || Math.hypot(e.point[0] - r.point[0], e.point[1] - r.point[1]) < SAME),
      ) ?? r,
    all = new Set([...exact.filter((e) => ok(e.zip)), ...ranges.map(better)]);
  return [...all].sort((a, b) => b.fit - a.fit || Number(!!b.exact) - Number(!!a.exact) || a.d - b.d).slice(0, most);
}
