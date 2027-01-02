// How long it takes to walk or cycle somewhere close, and which way, and the worker that finds it, which drive.ts uses too. Nothing is fetched or started before the first question, and no
// question leaves this device: only the squares with the streets around it are asked for. See issue 21.
import { placeOf } from './files.ts';
import { toLocal } from './geo.ts';
import { gz, joined, part } from './net.ts';
import { town } from './town.ts';
import type { By, Way } from './route-graph.ts';
import type { Point } from './types.ts';
import { isWaysIndex, squaresAround } from './ways-file.ts';
import type { WaysAt, WaysHead, WaysIndex } from './ways-file.ts';

export type { By, Way };
export interface Trip {
  by: By;
  from: Point; // [lat, lon]
  to: Point[];
  // Counties whose streets may be used, '' for a town of its own. The first is the one we are in: lines come back in metres from its origin.
  counties: string[];
  reach: number; // metres. Streets further than this from the start are not looked at
  most?: number; // seconds. Anything further counts as not there, and is found out sooner
}
// What the worker is sent: each part of the map once, and then questions. square: without it the part is the main roads of a county.
export interface Streets {
  name: string;
  zipped: ArrayBuffer;
  square?: { head: WaysHead; i: number; j: number };
}
export interface Question {
  name?: undefined;
  id: number;
  parts: string[];
  origin: Point;
  by: By;
  from: Point;
  to: Point[];
  most?: number;
  back?: boolean; // from each of `to` to `from`
}
// null when there are no street files, or they cannot be read.
export interface Answer {
  id: number;
  ways: (Way | null)[] | null;
}
export type Found = Answer['ways'];
// A part of the map, by the name the worker keeps it under, and how to fetch it.
export interface Piece {
  name: string;
  square?: Streets['square'];
  get: () => Promise<ArrayBuffer>;
}
export type Asked = Omit<Question, 'name' | 'id' | 'parts'> & { pieces: Piece[] };
export type Finder = (q: Asked) => Promise<Found>;

// Hands questions to the worker, with the parts of the map it does not have yet. rest: milliseconds without a question after which the worker
// and its streets are let go.
export function finder(make: () => Worker, rest = 120e3): Finder {
  let worker: Worker | null = null,
    next = 0,
    idle: ReturnType<typeof setTimeout> | undefined,
    sent = new Map<string, Promise<void>>(); // parts this worker has, or will have
  const open = new Map<number, (ways: Found) => void>();
  const close = () => {
    clearTimeout(idle);
    worker?.terminate();
    worker = null;
    sent = new Map();
    for (const done of open.values()) done(null);
    open.clear();
  };
  const rested = () => {
    if (!open.size) idle = setTimeout(close, rest);
  };
  const start = () => {
    const w = make();
    w.onerror = w.onmessageerror = close;
    w.onmessage = ({ data }: MessageEvent<Answer>) => {
      const done = open.get(data.id);
      open.delete(data.id);
      rested();
      done?.(data.ways);
    };
    return w;
  };
  const send = (w: Worker, { name, square, get }: Piece): Promise<void> => {
    const has = sent,
      known = has.get(name);
    if (known) return known;
    const got = get().then((zipped) => {
      const streets: Streets = { name, zipped, square };
      if (worker === w) w.postMessage(streets, [zipped]);
    });
    has.set(name, got);
    got.catch(() => has.delete(name));
    return got;
  };
  return async ({ pieces, ...asked }) => {
    clearTimeout(idle);
    try {
      worker ??= start();
    } catch {
      return null;
    }
    const id = next++,
      mine = worker,
      answer = new Promise<Found>((done) => open.set(id, done));
    try {
      await Promise.all(pieces.map((p) => send(mine, p)));
    } catch {
      open.delete(id);
      if (worker === mine) rested();
      return null;
    }
    if (worker === mine && open.has(id)) {
      const question: Question = { id, parts: pieces.map((p) => p.name), ...asked };
      mine.postMessage(question);
    }
    return answer;
  };
}

// Where streets come from. index: null for a county without them. square: the bytes of one.
export interface Source {
  index: (code: string) => Promise<WaysIndex | null>;
  square: (code: string, at: WaysAt) => Promise<ArrayBuffer>;
}
// The same, with each index asked for once, and again after a failure.
export function kept<S extends Source>(source: S): S {
  const lists = new Map<string, Promise<WaysIndex | null>>();
  const index = (code: string) => {
    const known = lists.get(code);
    if (known) return known;
    const got = source.index(code);
    lists.set(code, got);
    got.catch(() => lists.delete(code));
    return got;
  };
  return { ...source, index };
}
// Bytes for the streets around a spot, with what lies between two squares and comes along, see joined(). In the middle of the densest cities
// this is just about all within 3 km, and the ones left out are the furthest.
const MOST = 270e3;
const weight = (near: { code: string; s: WaysAt }[]) =>
  [...new Set(near.map((n) => n.code))]
    .flatMap((code) => joined(near.filter((n) => n.code === code).map(({ s }) => ({ at: s.at, n: s.bytes }))))
    .reduce((sum, r) => sum + r.n, 0);
// The squares of these counties around a spot, the closest first.
export async function around(
  source: Source,
  counties: string[],
  spot: Point,
  reach: number,
  most = MOST,
): Promise<{ origin: Point | undefined; pieces: Piece[] }> {
  const found = await Promise.all(counties.map((c) => source.index(c).catch(() => null))),
    near = counties
      .flatMap((code, n) => {
        const list = found[n];
        return list ? squaresAround(list, toLocal(...spot, list.origin), reach).map((s) => ({ code, list, s })) : [];
      })
      .sort((a, b) => a.s.away - b.s.away);
  while (weight(near) > most) near.pop();
  return {
    origin: found[0]?.origin,
    pieces: near.map(({ code, list: { origin, kinds, roads, size }, s }) => ({
      name: `${code}/${s.i}_${s.j}`,
      square: { head: { origin, kinds, roads, size }, i: s.i, j: s.j },
      get: () => source.square(code, s),
    })),
  };
}
// The answer is null when it cannot be known, and an entry is null when there is no way there.
export const router = (source: Source, ask: Finder) => {
  const streets = kept(source);
  return async ({ counties, reach, ...trip }: Trip): Promise<Found> => {
    const { origin, pieces } = await around(streets, counties, trip.from, reach);
    return origin && pieces.length ? ask({ ...trip, origin, pieces }) : null;
  };
};
// New York is a town of its own here, and Manhattan a county with streets like all others. Any other town has none.
const MANHATTAN = '36061';
export const countyOf = (code: string) => code || (town === 'nyc' ? MANHATTAN : '');
// Where a county's file is, null when it has none.
export const fileOf = async (code: string, kind: 'ways' | 'roads', end: 'pack' | 'json.gz') => {
  const county = countyOf(code);
  return county ? (await placeOf(county))(kind, `${kind}.${end}`) : null;
};
export const STREETS: Source = kept({
  index: async (code) => {
    const u = await fileOf(code, 'ways', 'json.gz');
    return u ? gz(u, isWaysIndex) : null;
  },
  square: async (code, { at, bytes }) => {
    const u = await fileOf(code, 'ways', 'pack');
    if (!u) throw Error('This county has no streets');
    return part(u, at, bytes);
  },
});
export const find = finder(() => new Worker(new URL('./route-worker.ts', import.meta.url), { type: 'module' }));
export const route = router(STREETS, find);
