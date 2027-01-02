// Hands squares to the worker and back. Without a worker, or while it is still starting, the answer is null and the game does the work
// itself when it builds the square.
import { paved } from './materials.ts';
import type { FlatSales, Square } from './formats.ts';
import type { Shape } from './tile-shape.ts';

interface Job {
  o: Square;
  wet: Uint8Array | null | undefined;
  far: () => number; // as it is now: who moves fast is somewhere else by the time it is its turn
  first: boolean; // the first picture waits for it
  done: (d: Shape | null) => void;
  slow?: ReturnType<typeof setTimeout>;
}
// What the worker needs of a square. Sales, records and places stay here, and of the sales only how many floors the building has.
const part = (o: Square) => ({
  base: o.base,
  h: o.h,
  b: o.b,
  w: o.w,
  c: o.c,
  a: o.a,
  roofs: o.roofs,
  r: o.r,
  sw: o.sw,
  names: o.names,
  t: o.t,
  scan: o.scan,
  photo: o.photo,
  water: o.water,
  s: o.s?.map(([n, floors]): FlatSales => [n, floors, []]),
  beside: o.beside,
  county: o.county,
});
// What the worker is asked. wet: where water is, city: 1 when it is paved between the buildings.
export interface Question {
  id: number;
  o: ReturnType<typeof part>;
  wet: Uint8Array | null | undefined;
  city: number;
}
// What the worker says: that it is there, or the shape it made.
export type Answer = { ready: true } | { ready?: undefined; id: number; d: Shape | null };
// Two squares at a time lie with the worker, one it works on and one so that it never waits. At the start it is one: the game helps, see help(). The rest stay here, and the closest goes next.
export function desk(make: () => Worker, patience = 8000) {
  let w: Worker | null = null,
    ready = false,
    most = 1,
    next = 0,
    late: ReturnType<typeof setTimeout> | undefined;
  const line: Job[] = [],
    out = new Map<number, Job>();
  const close = () => {
    ready = false;
    clearTimeout(late);
    w?.terminate();
    w = null;
    for (const q of [...out.values(), ...line.splice(0)]) {
      clearTimeout(q.slow);
      q.done(null);
    }
    out.clear();
  };
  const send = () => {
    while (w && ready && out.size < most && line.length) {
      let best = 0,
        least = Infinity;
      line.forEach((q, i) => {
        const d = q.far();
        if (d < least) [best, least] = [i, d];
      });
      const q = line.splice(best, 1)[0],
        id = next++;
      // Nobody wants it any more.
      if (least === Infinity) {
        q.done(null);
        continue;
      }
      out.set(id, q);
      q.slow = setTimeout(close, patience);
      const question: Question = { id, o: part(q.o), wet: q.wet, city: paved.value };
      w.postMessage(question);
    }
  };
  try {
    w = make();
    late = setTimeout(close, patience); // one that never says it is there
    w.onerror = w.onmessageerror = close;
    w.onmessage = ({ data }: MessageEvent<Answer>) => {
      if (data.ready) {
        ready = true;
        clearTimeout(late);
      } else {
        const q = out.get(data.id);
        if (!q) return;
        out.delete(data.id);
        clearTimeout(q.slow);
        q.done(data.d);
      }
      send();
    };
  } catch {
    w = null;
  }
  return {
    get ready() {
      return ready;
    },
    // Until the first picture stands the page has nothing else to do, so it takes the next of the squares that picture waits for and makes it
    // itself. Whether there was one.
    help() {
      const n = line.findIndex((q) => q.first);
      if (n < 0) return false;
      line.splice(n, 1)[0].done(null);
      return true;
    },
    // From now on the page draws, and the worker does it all.
    alone() {
      most = 2;
      send();
    },
    // far: says how far away the square is, Infinity once it is not wanted any more. wait: whether it is worth waiting for a worker that is still starting.
    shape(o: Square, wet: Uint8Array | null | undefined, far = () => 0, wait = true): Promise<Shape | null> {
      return !w || (!ready && !wait)
        ? Promise.resolve(null)
        : new Promise((done) => {
            line.push({ o, wet, far, first: !wait, done });
            send();
          });
    },
  };
}
export const shapes = desk(
  () =>
    new Worker(
      new URL(
        `./worker.ts${location.search.includes('town=') ? `?town=${String(new URLSearchParams(location.search).get('town'))}` : ''}`,
        import.meta.url,
      ),
      { type: 'module' },
    ),
);
