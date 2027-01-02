// Riding over a county line. Every county is a map of its own, with its own middle and its own grid of squares. This page goes on counting
// from the county it was opened with. When another one comes near, its lists are fetched, and the squares of this page that it reaches into
// are made from both (seam.ts). Everything else, from the walls to the traffic, sees ordinary squares and knows nothing of counties.
// Loaded by border.ts when a line comes near. A county that is far away again is forgotten.
import type { AroundFile, Square, Water, Where } from './formats.ts';
import type { Box, Part, Side } from './seam.ts';
import type { Shift } from './shift.ts';
import type { Point, Rider } from './types.ts';
import type { Mover } from './county.ts';
import type * as T from '../vendor/three.module.min.js';
import { gz } from './net.ts';
import { TOWNS, town } from './town.ts';
import { around, homes, listOf, release, smallMap, water } from './files.ts';
import { awayFrom, enter, join, now, unpack } from './county.ts';
import { AGAIN, index, reachOf, tiles } from './world.ts';
import { forget as forgetPacked, square as load } from './square.ts';
import { SOURCES, on, onSource } from './sources.ts';
import { isBeside } from './formats.ts';
import { REACH, reachesIn, seaNear } from './level.ts';
import { ground, merge, reaches, sources, waterAt } from './seam.ts';
import { S } from './tile-shape.ts';
import {
  back,
  isSame,
  put,
  putAround,
  putFind,
  putHouses,
  putNear,
  putObjects,
  putSchools,
  putSold,
  putSpot,
  shiftOf,
} from './shift.ts';
// Metres. A county is forgotten once it is this much farther away than where it is fetched, so that one who rides to and fro asks once.
const GONE = 3000,
  // What the rider may need of a county they are about to enter: zip codes, prices, the small map, and who lies behind it.
  SOON = 1500,
  // They have to be this far over a line before the page calls it another county. Else a street along it would change that all the time.
  OVER = 15,
  // What belongs to a county can stick out this far over its line.
  ROOM = 60,
  // How far beside a square the ground is looked up where no county has any. Each square has some of a county's in it, so for none of its
  // spots the closest is farther away than this, and the square beside it knows the same one.
  WIDE = Math.ceil(S * Math.SQRT2),
  // After the tries of AGAIN, a list is left alone for this long, in ms.
  REST = 30000,
  PARTS = 40;
// What is known of a county before it is here, from the small map of the one beside it.
interface Outline {
  name: string;
  rings: Point[][];
}
interface Land extends Outline {
  code: string;
  title: string;
  by: Shift;
  squares: Record<string, Where | undefined>;
  known: boolean; // whether what lies around it has been looked at
}
const key = (i: number, j: number) => `${i}_${j}`;
// The squares of this page that a county's square lies in.
export function over(by: Shift, i: number, j: number): Point[] {
  const [x0, y0] = put(by, i * S, j * S),
    [x1, y1] = put(by, (i + 1) * S, (j + 1) * S),
    out: Point[] = [];
  for (let a = Math.floor((x0 + 1) / S); a <= Math.floor((x1 - 1) / S); a++)
    for (let b = Math.floor((y0 + 1) / S); b <= Math.floor((y1 - 1) / S); b++) out.push([a, b]);
  return out;
}
// The sea in and around a square of this page, of every county that is here. Each says so of its own side only, and New York calls water sea
// that the counties around it do not. Two squares side by side have to know the same of it, or their shores would not meet: see level.ts.
export const seas = (
  lands: { by: Shift; squares: Record<string, unknown>; water: Record<string, Water[] | undefined> }[],
  i: number,
  j: number,
) =>
  lands.flatMap(({ by, squares, water }) =>
    under(by, squares, i, j, REACH).flatMap(([a, b]) =>
      waterAt(seaNear(water[key(a, b)]), by, a, b, i * S, j * S).filter(reachesIn),
    ),
  );
// The squares of a county that lie in a square of this page. Of its own county that is the one with the same name. wide: also those that lie
// so many metres beside it.
export function under(by: Shift, squares: Record<string, unknown>, i: number, j: number, wide = 0): Point[] {
  if (isSame(by) && !wide) return Object.hasOwn(squares, key(i, j)) ? [[i, j]] : [];
  const [x0, y0] = back(by, i * S - wide, j * S - wide),
    [x1, y1] = back(by, (i + 1) * S + wide, (j + 1) * S + wide),
    out: Point[] = [];
  for (let a = Math.floor(x0 / S); a <= Math.floor(x1 / S); a++)
    for (let b = Math.floor(y0 / S); b <= Math.floor(y1 / S); b++)
      if (Object.hasOwn(squares, key(a, b))) out.push([a, b]);
  return out;
}
// What the functions below need to know of a county.
type Plain = Pick<Land, 'code' | 'rings' | 'by' | 'squares'>;
interface Used<L> {
  l: L;
  own: Point[]; // squares of it
}
// The counties in a square of this page. Away from any line that is one. One that has squares there but no land only counts when nobody else has any.
export function sidesOf<L extends Plain>(lands: L[], i: number, j: number): Used<L>[] {
  const box: Box = [i * S - ROOM, j * S - ROOM, i * S + S + ROOM, j * S + S + ROOM],
    all = lands.flatMap((l) => {
      const own = under(l.by, l.squares, i, j);
      return own.length ? [{ l, own }] : [];
    }),
    in_ = all.length > 1 ? all.filter((s) => reaches(s.l.rings, box)) : all;
  return in_.length ? in_ : all;
}
// The squares that say how high the ground of a square is, of every county that is here. Found with the lists alone, so only those are fetched.
// say: for how many corners each one does, in words.
function groundFrom<L extends Plain>(lands: L[], i: number, j: number) {
  const look = (wide: number) => {
      const plots = lands.map(({ by, rings, squares }) => ({
        by,
        border: rings,
        parts: under(by, squares, i, j, wide).map(([a, b]) => ({ i: a, j: b })),
      }));
      return { plots, ...sources(i, j, plots) };
    },
    near = look(1),
    { plots, count } = near.whole ? near : look(WIDE),
    say: string[] = [],
    from = lands.map((l, n): Used<L> => {
      const own: Point[] = [];
      plots[n].parts.forEach((p, m) => {
        if (!count[n][m]) return;
        own.push([p.i, p.j]);
        say.push(`${l.code}/${key(p.i, p.j)}:${count[n][m]}`);
      });
      return { l, own };
    });
  return { from, say: say.join() };
}
const codes = (sides: { l: Plain }[]) => sides.map((s) => s.l.code).join();
// What a square is to be made of. name says it in words: when a county comes or goes and it changes, the square is made again. asItCame: a
// square of the page's own county alone.
export function planOf<L extends Plain>(lands: L[], i: number, j: number) {
  const sides = sidesOf(lands, i, j),
    asItCame = sides.length === 1 && isSame(sides[0].l.by);
  if (!sides.length || asItCame) return { sides, asItCame, from: [], name: codes(sides) };
  const { from, say } = groundFrom(lands, i, j);
  return { sides, asItCame, from, name: `${codes(sides)} on ${say}` };
}
// The counties that come so near that they are wanted, and those that are so far that they can go. mine: the one the rider is in.
export function sortOut(
  known: Iterable<[code: string, rings: Point[][]]>,
  me: Pick<Rider, 'x' | 'y' | 'v' | 'z'>,
  here: string[],
  mine: string | null,
) {
  const near: string[] = [],
    far: string[] = [],
    reach = reachOf(me);
  for (const [code, rings] of known) {
    const d = awayFrom(rings, me.x, me.y).far;
    if (d < reach && !here.includes(code)) near.push(code);
    if (d > reach + GONE && here.includes(code) && code !== mine) far.push(code);
  }
  return { near, far };
}
const pause = (ms = 0) => new Promise((ok) => setTimeout(ok, ms));
const [COAST, STUCK] = [
  'The map ends here. Ahead is open water, or another country.',
  'The next county did not load. We will try again in a moment.',
];

// What main.ts has anyway. Handed over, or the files it needs at the start would be cut into more of them.
interface Tools {
  say: (text: string) => void;
  learnAround: (a: AroundFile) => void;
}
export async function lines({ say, learnAround }: Tools) {
  // '' is New York, whose map is not that of a county. It lies in the same way among the counties around it.
  const first = now.county ?? '',
    firstZips = first ? {} : { ...index().zips };
  const beside = await gz('beside.json.gz', isBeside),
    outlines = new Map<string, Outline>(),
    lands: Land[] = [],
    coming = new Map<string, number>(), // and how often that was tried
    rest = new Map<string, number>(), // counties that did not come, until when they are left alone
    shifts = new Map<string, Shift>();
  const shift = (code: string): Shift => {
    const m = shifts.get(code);
    if (!m) throw Error(`County ${code} is not here`);
    return m;
  };
  const move: Mover = {
    spot: (c, p) => putSpot(shift(c), p),
    find: (c, d) => putFind(shift(c), d),
    houses: (c, d) => putHouses(shift(c), d),
    near: (c, d) => putNear(shift(c), d),
    schools: (c, d) => putSchools(shift(c), d),
    around: (c, d) => putAround(shift(c), d),
    sold: (c, d) => putSold(shift(c), d),
    objects: (c, d) => putObjects(shift(c), d),
  };
  // Takes over what a county's small map says about itself and the counties around it.
  const learn = async (code: string) => {
    const map = await smallMap(code);
    if (code) learnAround(await around(code));
    [code, ...(beside[code || town] ?? [])].forEach((c, n) => {
      const b = map?.counties.at(n);
      if (b && !outlines.has(c)) outlines.set(c, { name: b[0], rings: b[2].map(unpack) });
    });
  };
  // What each square that is here was made of, so that only those that change are made again.
  const made = new Map<string, string>(),
    parts = new Map<string, Promise<Part>>(),
    tried = new Map<string, number>();
  let dirty = false,
    changes = 0; // how often a county came or went
  // A county's square, read and ready. Up to four squares of this page share one, and they are mostly made at about the same time.
  const part = (l: Land, i: number, j: number): Promise<Part> => {
    const k = key(i, j),
      id = `${l.code} ${k}`,
      known = parts.get(id);
    if (known) return known;
    const p = load(k, l.squares[k], l.code).then(([o, x]) => ({ i, j, o, x }));
    parts.set(id, p);
    p.catch(() => parts.delete(id));
    for (const old of parts.keys()) {
      if (parts.size <= PARTS) break;
      parts.delete(old);
    }
    return p;
  };
  for (const s of SOURCES)
    if (s.square)
      onSource(s.id, () => {
        parts.clear();
      });
  // A side that did not come must not take the others with it: the square stands without it, and is made again a little later.
  const later = (k: string) => {
    const n = tried.get(k) ?? 0,
      wait = AGAIN.at(n);
    if (wait === undefined || n >= AGAIN.length) return;
    tried.set(k, n + 1);
    setTimeout(() => {
      const t = tiles.get(k);
      if (t) t.stale = true;
    }, wait);
  };
  // Made all the same when one of its squares does not come: then the next best says how high the ground is. lost: why one did not.
  const groundAround = async (from: Used<Land>[]) => {
    let lost: unknown = null;
    const around = await Promise.all(
      from.map(async ({ l, own }): Promise<Side> => {
        const all = await Promise.allSettled(own.map(([a, b]) => part(l, a, b)));
        for (const p of all) if (p.status === 'rejected') lost = p.reason;
        return { by: l.by, border: l.rings, parts: all.flatMap((p) => (p.status === 'fulfilled' ? [p.value] : [])) };
      }),
    );
    return { around, lost };
  };
  async function square(k: string): Promise<[Square, T.Texture]> {
    const [o, x] = await assemble(k),
      [i, j] = k.split('_').map(Number);
    o.beside = seas(await Promise.all(lands.map(async (l) => ({ ...l, water: await water(l.code) }))), i, j);
    return [o, x];
  }
  async function assemble(k: string): Promise<[Square, T.Texture]> {
    const [i, j] = k.split('_').map(Number),
      { sides, asItCame, from, name } = planOf(lands, i, j),
      then = changes;
    let broken: unknown = Error(`Square ${k} is in no county that is here`);
    const all = await Promise.all(
        sides.map(async ({ l, own }) => {
          if (asItCame) return { l, own: [] }; // as it is: see below
          try {
            return { l, own: await Promise.all(own.map(([a, b]) => part(l, a, b))) };
          } catch (e) {
            broken = e;
            return null;
          }
        }),
      ),
      got = all.filter((s) => s !== null);
    if (!got.length) throw broken;
    const every = got.length === sides.length;
    made.set(k, every ? name : codes(got));
    if (changes !== then) dirty = true;
    const { l } = got[0],
      alone = got.length === 1 && isSame(l.by),
      { around, lost } = alone ? { around: [], lost: null } : await groundAround(from);
    if (every && !lost) tried.delete(k);
    else {
      console.warn(`Square ${k} stands without a part that did not come`, lost ?? broken);
      later(k);
    }
    if (alone) return load(k, l.squares[k], l.code);
    const list = got.map(({ l, own }): Side => ({ by: l.by, border: l.rings, parts: own })),
      o = merge(i, j, list, around);
    if (l.code.slice(0, 2) !== first.slice(0, 2)) o.county = l.code;
    return [o, ground(i, j, list)];
  }
  function forget(k: string) {
    made.delete(k);
    tried.delete(k);
    const [i, j] = k.split('_').map(Number);
    for (const l of lands)
      for (const [a, b] of under(l.by, l.squares, i, j)) {
        if (over(l.by, a, b).some(([u, v]) => key(u, v) !== k && tiles.has(key(u, v)))) continue;
        forgetPacked(key(a, b), l.code);
        parts.delete(`${l.code} ${key(a, b)}`);
      }
  }
  // Squares whose counties are not those they were made of are made again, the closest first: see restyle() in world.ts.
  // A few at a time, for each takes a millisecond or two.
  let renewing = false;
  const renew = async () => {
    renewing = true;
    dirty = false;
    let since = performance.now();
    for (const [k, t] of [...tiles]) {
      if (performance.now() - since > 5) {
        await pause();
        since = performance.now();
      }
      if (tiles.get(k) !== t) continue;
      const { name } = planOf(lands, t.i, t.j);
      if (name && name !== (made.get(k) ?? first)) t.stale = true;
    }
    renewing = false;
  };
  // Puts a county's squares on the list of this page, in pieces, for a large one has tens of thousands.
  const enlist = async (l: Land) => {
    const { set } = index();
    let n = 0;
    for (const k of Object.keys(l.squares)) {
      const [i, j] = k.split('_').map(Number);
      for (const [a, b] of over(l.by, i, j)) {
        const q = key(a, b);
        if (set.has(q)) continue;
        set.add(q);
        index().at?.push([q, a, b]);
      }
      if (++n % 1500 === 0) await pause();
    }
  };
  const leave = (code: string) => {
    const at = lands.findIndex((l) => l.code === code);
    if (at < 0) return;
    changes++;
    const [l] = lands.splice(at, 1),
      { set } = index();
    for (const k of Object.keys(l.squares)) {
      const [i, j] = k.split('_').map(Number);
      for (const [a, b] of over(l.by, i, j))
        if (!lands.some((m) => under(m.by, m.squares, a, b).length)) set.delete(key(a, b));
    }
    index().at = index().at?.filter(([k]) => set.has(k));
    release(code);
    index().zips = { ...firstZips };
    for (const m of lands) if (m.known) void around(m.code).then(learnAround);
    join();
  };
  const fetchLand = async (code: string, { name, rings }: Outline) => {
    const list = await listOf(code);
    // The two files that say who is behind a line have to agree, or a wrong county would be put there.
    if (list.name.replace(/ County$/, '') !== name) throw Error(`${code} is ${list.name}, not ${name}`);
    shifts.set(code, shiftOf(list.origin, index().origin));
    const land: Land = {
      code,
      name,
      title: `${list.name}, ${list.state}`,
      rings,
      by: shift(code),
      squares: list.squares,
      known: false,
    };
    if (on('sold')) await homes(code);
    lands.push(land);
    // The squares of this page are its own, so what they say comes first: see merge(). And the others not as they came: squares made at
    // different times have to ask them in the same order, see judge() in seam.ts.
    lands.sort((a, b) => Number(isSame(b.by)) - Number(isSame(a.by)) || a.code.localeCompare(b.code));
    changes++;
    await enlist(land);
    dirty = true;
    join();
  };
  const fetchSoon = (code: string) => {
    const o = outlines.get(code);
    if (!o || coming.has(code) || (rest.get(code) ?? 0) > performance.now()) return;
    const go = (n: number): Promise<void> => {
      coming.set(code, n);
      return fetchLand(code, o).catch(async (e: unknown) => {
        release(code);
        const wait = AGAIN.at(n);
        if (wait === undefined) throw e;
        console.warn(`County ${code} did not come, trying again`, e);
        await pause(wait);
        return go(n + 1);
      });
    };
    void go(0)
      .catch((e: unknown) => {
        console.warn(`County ${code} did not come`, e);
        rest.set(code, performance.now() + REST);
      })
      .then(() => coming.delete(code));
  };
  // The first county is here already.
  await learn(first);
  const here = index(),
    list = first
      ? await listOf(first)
      : { origin: here.origin, squares: Object.fromEntries(here.tiles.map((k) => [k, undefined])) },
    own = outlines.get(first);
  shifts.set(first, shiftOf(list.origin, list.origin));
  lands.push({
    code: first,
    name: own?.name ?? '',
    title: TOWNS[town].name,
    rings: own?.rings ?? [],
    by: shift(first),
    squares: list.squares,
    known: true,
  });
  const at = (x: number, y: number) => lands.find((l) => awayFrom(l.rings, x, y).far === 0)?.code ?? null;
  let told = false;
  const stuck = new Set<string>();
  function end(x: number, y: number) {
    for (const [code, { rings }] of outlines) {
      if (awayFrom(rings, x, y).far) continue;
      if (coming.has(code)) return true;
      if (rest.has(code) && !lands.some((l) => l.code === code) && !stuck.has(code)) {
        stuck.add(code);
        say(STUCK);
      }
      return false; // land without squares: nobody lives there
    }
    if (!told) say(COAST);
    told = true;
    return false;
  }
  now.beyond = {
    move,
    codes: () => lands.map((l) => l.code),
    at,
    of: (k) => made.get(k)?.split(' ')[0] ?? first, // the counties alone, see planOf()
    square,
    forget,
    end,
  };
  let looked = false;
  // Called about twice a second.
  return (me: Rider) => {
    const known = [...outlines].map(([c, o]): [string, Point[][]] => [c, o.rings]),
      { near, far } = sortOut(
        known,
        me,
        lands.map((l) => l.code),
        now.county ?? '',
      );
    near.forEach(fetchSoon);
    for (const code of far) if (code) leave(code);
    if (dirty && !renewing) void renew();
    const here = lands.find((l) => awayFrom(l.rings, me.x, me.y).far === 0);
    for (const l of lands)
      if (!l.known && !looked && awayFrom(l.rings, me.x, me.y).far < SOON) {
        looked = l.known = true;
        void learn(l.code).then(() => (looked = false));
      }
    if (here && here.code !== (now.county ?? '') && awayFrom(here.rings, me.x, me.y).edge > OVER)
      enter(here.code, here.title);
  };
}
