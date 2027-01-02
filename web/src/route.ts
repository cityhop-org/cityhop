// How long it takes to walk, cycle or drive somewhere, and which way. Nothing is fetched or started before the first question, and no
// question leaves this device: only the street files of the counties are asked for. See issue 21.
import { placeOf } from './files.ts';
import { raw } from './net.ts';
import { DATA, town } from './town.ts';
import type { By, Way } from './route-graph.ts';
import type { Point } from './types.ts';

export type { By, Way };
export interface Trip {
  by: By;
  from: Point; // [lat, lon]
  to: Point[];
  // Counties whose streets may be used. The first is the one we are in: lines come back in metres from its origin.
  counties: string[];
  most?: number; // seconds. Anything further counts as not there, and is found out sooner
}
// What the worker is sent: the street file of a county, once, and then questions.
export interface Streets {
  code: string;
  zipped: ArrayBuffer;
}
export interface Question {
  code?: undefined;
  id: number;
  counties: string[];
  by: By;
  from: Point;
  to: Point[];
  most?: number;
}
// null when there is no street file, or it cannot be read.
export interface Answer {
  id: number;
  ways: (Way | null)[] | null;
}
type Found = Answer['ways'];

// fetchFile: the zipped street file of a county, null when it has none. rest: milliseconds without a question after which the worker and its
// streets, which can be 100 MB, are let go.
export function router(fetchFile: (code: string) => Promise<ArrayBuffer | null>, make: () => Worker, rest = 120e3) {
  let worker: Worker | null = null,
    next = 0,
    idle: ReturnType<typeof setTimeout> | undefined,
    sent = new Map<string, Promise<unknown>>(); // counties this worker has, or will have
  const open = new Map<number, (ways: Found) => void>();
  const close = () => {
    clearTimeout(idle);
    worker?.terminate();
    worker = null;
    sent = new Map();
    for (const done of open.values()) done(null);
    open.clear();
  };
  const start = () => {
    const w = make();
    w.onerror = w.onmessageerror = close;
    w.onmessage = ({ data }: MessageEvent<Answer>) => {
      const done = open.get(data.id);
      open.delete(data.id);
      if (!open.size) idle = setTimeout(close, rest);
      done?.(data.ways);
    };
    return w;
  };
  // The answer is null when this place has no street file, and an entry is null when there is no way there.
  return async ({ by, from, to, counties, most }: Trip): Promise<Found> => {
    const id = next++;
    clearTimeout(idle);
    try {
      worker ??= start();
    } catch {
      return null;
    }
    const answer = new Promise<Found>((done) => open.set(id, done)),
      mine = worker,
      has = sent;
    await Promise.all(
      counties.map((code) => {
        const known = has.get(code);
        if (known) return known;
        const got = fetchFile(code).then(
          (zipped) => {
            const streets: Streets | null = zipped && { code, zipped };
            if (streets && worker === mine) mine.postMessage(streets, [streets.zipped]);
          },
          () => has.delete(code), // asked again next time
        );
        has.set(code, got);
        return got;
      }),
    );
    if (worker === mine && open.has(id)) {
      const question: Question = { id, counties, by, from, to, most };
      mine.postMessage(question);
    }
    return answer;
  };
}
// '' is a town of its own, such as New York.
const ofTown = town === 'local' ? null : DATA + 'ways.json.gz',
  fileFor = async (code: string) => (code ? (await placeOf(code))('ways', 'ways.json.gz') : ofTown);
export const route = router(
  async (code) => {
    const u = await fileFor(code);
    return u ? raw(u) : null;
  },
  () => new Worker(new URL('./route-worker.ts', import.meta.url), { type: 'module' }),
);
