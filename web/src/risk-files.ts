// Flood zones (pipeline/us_flood.py) and wildfire (pipeline/us_fire.py) of a county: two small files, asked for when a home card opens or the
// layer is on. Here is what may be in them, and what they say about a spot. See docs/flood-and-fire.md.
import type { Check } from './read.ts';
import type { Point } from './types.ts';
import type { Flood, FloodHere } from './risk-kinds.ts';
import { FLOOD } from './risk-kinds.ts';
import { now } from './county.ts';
import { placeOf } from './files.ts';
import { gz } from './net.ts';
import { between, fields, isCount, isNumber, isNumbers, isString, list, oneOf, tuple } from './read.ts';
import { county } from './town.ts';
const isLine: Check<number[]> = (x): x is number[] => isNumbers(x) && x.length >= 4 && x.length % 2 === 0;
const about = { source: isString, url: isString, licence: isString, licence_url: isString };
export interface FloodFile {
  source: string;
  url: string;
  licence: string;
  licence_url: string;
  published: string;
  mapped: 'all' | 'part' | 'none';
  zones: [kind: number, zone: string, lines: number[]][];
  lines: number[][];
}
const floodFields = fields({
  ...about,
  published: isString,
  mapped: oneOf('all', 'part', 'none'),
  zones: list(tuple(between(0, FLOOD.length - 1), isString, list(isCount))),
  lines: list(isLine),
});
// Nothing of it is mended: a zone that went missing would read as "minimal hazard".
export const isFlood: Check<FloodFile> = (x): x is FloodFile =>
  floodFields(x) && x.zones.every(([k, , at]) => isCount(k) && at.every((n) => n < x.lines.length));
export interface FireFile {
  source: string;
  url: string;
  licence: string;
  licence_url: string;
  made: string;
  land: string;
  cell: number;
  x: number;
  y: number;
  rows: string[];
}
const fireFields = fields({
  ...about,
  made: isString,
  land: isString,
  cell: between(30, 5000),
  x: isNumber,
  y: isNumber,
  rows: list(isString),
});
export const isFire: Check<FireFile> = (x): x is FireFile =>
  fireFields(x) && x.rows.every((r) => r.length === x.rows[0].length && /^[0-4.-]*$/.test(r));
// From the metres of a county to those of this page: s metres here are one there.
export interface Move {
  s: number;
  x: number;
  y: number;
}
export interface Zone {
  kind: Flood;
  name: string; // AE, X and so on, '' for water and for what is left out
  lines: Point[][]; // in metres of the county
}
export interface FloodMap extends Omit<FloodFile, 'zones' | 'lines'> {
  zones: Zone[];
  move: Move;
}
export interface FireMap extends FireFile {
  move: Move;
}
export function readFlood({ zones, lines, ...rest }: FloodFile, move: Move): FloodMap {
  const all = lines.map((l) => {
    let x = 0,
      y = 0;
    return Array.from({ length: l.length / 2 }, (_, i): Point => {
      x += l[2 * i];
      y += l[2 * i + 1];
      return [x, y];
    });
  });
  return {
    ...rest,
    move,
    zones: zones.map(([k, name, at]) => ({ kind: FLOOD[k], name, lines: at.map((n) => all[n]) })),
  };
}
const there = ({ s, x, y }: Move, [a, b]: Point): Point => [(a - x) / s, (b - y) / s];
// A spot is in a zone when a line from it to the east crosses the lines around that zone an odd number of times. Which side each line has
// the zone on does not matter, so a border needs to be in the file only once.
function inside(lines: Point[][], x: number, y: number) {
  let hit = false;
  for (const l of lines)
    for (let i = 1; i < l.length; i++) {
      const [a, b] = l[i - 1],
        [c, d] = l[i];
      if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
    }
  return hit;
}
function far(lines: Point[][], x: number, y: number) {
  let best = Infinity;
  for (const l of lines)
    for (let i = 1; i < l.length; i++) {
      const [a, b] = l[i - 1],
        u = l[i][0] - a,
        v = l[i][1] - b,
        t = Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1)));
      best = Math.min(best, Math.hypot(a + u * t - x, b + v * t - y));
    }
  return best;
}
export interface FloodAt {
  kind: FloodHere;
  name: string;
  near: { kind: Flood; name: string; far: number } | null; // the closest other zone with a risk, when it is closer than NEAR
}
// Metres. A line may be off by more than the width of a lot, so a home this close to one may as well be on its other side.
const NEAR = 30;
export function floodAt(d: FloodMap, spot: Point): FloodAt {
  if (d.mapped === 'none') return { kind: 'unmapped', name: '', near: null };
  const [x, y] = there(d.move, spot),
    own = d.zones.find((z) => inside(z.lines, x, y)),
    other = d.zones
      .filter((z) => z !== own && z.kind !== 'water' && z.kind !== 'unmapped')
      .map(({ kind, name, lines }) => ({ kind, name, far: far(lines, x, y) * d.move.s }))
      .filter((z) => z.far < NEAR)
      .sort((a, b) => a.far - b.far);
  const near = other.length ? other[0] : null;
  if (own) return { kind: own.kind, name: own.name, near };
  return d.mapped === 'part' ? { kind: 'elsewhere', name: '', near } : { kind: 'minimal', name: 'X', near };
}
export interface FireAt {
  level: number; // 0 to 4, see FIRE in risk-kinds.ts
  worst: number; // the highest one within AROUND
}
const AROUND = 800; // metres, half a mile
// null where the map has no number.
export function fireAt(d: FireMap, spot: Point): FireAt | null {
  const [x, y] = there(d.move, spot),
    i = Math.floor((x - d.x) / d.cell),
    j = Math.floor((d.y - y) / d.cell),
    of = (a: number, b: number) => {
      const c = d.rows[b]?.[a];
      return c >= '0' && c <= '4' ? Number(c) : -1;
    },
    level = of(i, j);
  if (level < 0) return null;
  const n = Math.round(AROUND / d.cell);
  let worst = level;
  for (let a = -n; a <= n; a++)
    for (let b = -n; b <= n; b++) if (a * a + b * b <= n * n) worst = Math.max(worst, of(i + a, j + b));
  return { level, worst };
}
const thanked = new Set<string>();
function thank(what: string, source: string) {
  if (thanked.has(what + source)) return;
  thanked.add(what + source);
  document.getElementById('credit')?.append(` ${what}: ${source}, made simpler.`);
}
function moveOf(code: string): Move {
  const { beyond } = now;
  if (!beyond || !code || code === county) return { s: 1, x: 0, y: 0 };
  const [x, y] = beyond.move.spot(code, [0, 0]),
    [a] = beyond.move.spot(code, [1000, 0]);
  return { s: (a - x) / 1000, x, y };
}
const floods = new Map<string, Promise<Got<FloodMap>>>(),
  fires = new Map<string, Promise<Got<FireMap>>>();
const addressOf = async (code: string, kind: 'flood' | 'fire') =>
  code ? (await placeOf(code))(kind, `${kind}.json.gz`) : null;
// What is known of a county: none when we have no file, lost when it did not come.
export type Got<T> = { map: T } | 'none' | 'lost';
async function got<T>(
  all: Map<string, Promise<Got<T>>>,
  code: string,
  kind: 'flood' | 'fire',
  load: (u: string) => Promise<T>,
): Promise<Got<T>> {
  const u = await addressOf(code, kind).catch(() => null);
  if (!u) return 'none';
  const known = all.get(code);
  if (known) return known;
  const made = load(u).then(
    (map): Got<T> => ({ map }),
    (e: unknown): Got<T> => {
      if (e instanceof Error && / 404$/.test(e.message)) return 'none'; // it is not there, and will not be a minute later
      all.delete(code); // the next question asks again
      console.warn(`The ${kind} map did not come`, e);
      return 'lost';
    },
  );
  all.set(code, made);
  return made;
}
export const flood = (code: string) =>
  got(floods, code, 'flood', async (u) => {
    const d = await gz(u, isFlood);
    thank('Flood zones', d.source);
    return readFlood(d, moveOf(code));
  });
export const fire = (code: string) =>
  got(fires, code, 'fire', async (u) => {
    const d = await gz(u, isFire);
    thank('Wildfire', `${d.source} (${d.made})`);
    return { ...d, move: moveOf(code) };
  });
