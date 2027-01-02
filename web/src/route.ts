// How long it takes to walk, cycle or drive somewhere, and which way. Nothing is fetched or started before the first question, and no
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
// What the worker is sent: each square once, and then questions.
export interface Streets {
  name: string;
  head: WaysHead;
  i: number;
  j: number;
  zipped: ArrayBuffer;
}
export interface Question {
  name?: undefined;
  id: number;
  squares: string[];
  origin: Point;
  by: By;
  from: Point;
  to: Point[];
  most?: number;
}
// null when there are no street files, or they cannot be read.
export interface Answer {
  id: number;
  ways: (Way | null)[] | null;
}
type Found = Answer['ways'];
// Where streets come from. index: null for a county without them. square: the bytes of one.
export interface Source {
  index: (code: string) => Promise<WaysIndex | null>;
  square: (code: string, at: WaysAt) => Promise<ArrayBuffer>;
}
// Bytes for one question, with what lies between two squares and comes along, see joined(). In the middle of the densest cities this is just
// about all within 3 km, and the ones left out are the furthest.
const MOST = 270e3;
const weight = (near: { code: string; s: WaysAt }[]) =>
  [...new Set(near.map((n) => n.code))]
    .flatMap((code) => joined(near.filter((n) => n.code === code).map(({ s }) => ({ at: s.at, n: s.bytes }))))
    .reduce((sum, r) => sum + r.n, 0);

// rest: milliseconds without a question after which the worker and its streets are let go.
export function router(source: Source, make: () => Worker, rest = 120e3) {
  let worker: Worker | null = null,
    next = 0,
    idle: ReturnType<typeof setTimeout> | undefined,
    sent = new Map<string, Promise<void>>(); // squares this worker has, or will have
  const open = new Map<number, (ways: Found) => void>(),
    lists = new Map<string, Promise<WaysIndex | null>>();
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
  // Asked once for each county, and again after a failure.
  const listOf = (code: string) => {
    const known = lists.get(code);
    if (known) return known;
    const got = source.index(code);
    lists.set(code, got);
    got.catch(() => lists.delete(code));
    return got;
  };
  const send = (w: Worker, code: string, list: WaysIndex, s: WaysAt): [name: string, sent: Promise<void>] => {
    const name = `${code}/${s.i}_${s.j}`,
      has = sent,
      known = has.get(name);
    if (known) return [name, known];
    const { origin, kinds, roads, size } = list,
      got = source.square(code, s).then((zipped) => {
        const streets: Streets = { name, head: { origin, kinds, roads, size }, i: s.i, j: s.j, zipped };
        if (worker === w) w.postMessage(streets, [zipped]);
      });
    has.set(name, got);
    got.catch(() => has.delete(name));
    return [name, got];
  };
  // The answer is null when it cannot be known, and an entry is null when there is no way there.
  return async ({ by, from, to, counties, reach, most }: Trip): Promise<Found> => {
    const found = await Promise.all(counties.map((c) => listOf(c).catch(() => null))),
      origin = found[0]?.origin;
    if (!origin) return null;
    const near = counties
      .flatMap((code, n) => {
        const list = found[n];
        return list ? squaresAround(list, toLocal(...from, list.origin), reach).map((s) => ({ code, list, s })) : [];
      })
      .sort((a, b) => a.s.away - b.s.away);
    while (weight(near) > MOST) near.pop();
    if (!near.length) return null;
    clearTimeout(idle);
    try {
      worker ??= start();
    } catch {
      return null;
    }
    const id = next++,
      mine = worker,
      answer = new Promise<Found>((done) => open.set(id, done)),
      squares = near.map(({ code, list, s }) => send(mine, code, list, s));
    try {
      await Promise.all(squares.map(([, sent]) => sent));
    } catch {
      open.delete(id);
      if (worker === mine) rested();
      return null;
    }
    if (worker === mine && open.has(id)) {
      const question: Question = { id, squares: squares.map(([name]) => name), origin, by, from, to, most };
      mine.postMessage(question);
    }
    return answer;
  };
}
// New York is a town of its own here, and Manhattan a county with streets like all others. Any other town has none.
const MANHATTAN = '36061',
  fileOf = async (code: string, end: 'pack' | 'json.gz') => {
    const county = code || (town === 'nyc' && MANHATTAN);
    return county ? (await placeOf(county))('ways', `ways.${end}`) : null;
  };
export const route = router(
  {
    index: async (code) => {
      const u = await fileOf(code, 'json.gz');
      return u ? gz(u, isWaysIndex) : null;
    },
    square: async (code, { at, bytes }) => {
      const u = await fileOf(code, 'pack');
      if (!u) throw Error('This county has no streets');
      return part(u, at, bytes);
    },
  },
  () => new Worker(new URL('./route-worker.ts', import.meta.url), { type: 'module' }),
);
