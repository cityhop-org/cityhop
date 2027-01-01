// Hands squares to the worker and back. Without a worker, or while it is still starting, the answer is null and the game does the work
// itself when it builds the square.
import { paved } from './materials.js';
// What the worker needs of a square. Sales, records and places stay here.
const part = (o) => ({
  base: o.base,
  h: o.h,
  b: o.b,
  w: o.w,
  roofs: o.roofs,
  r: o.r,
  names: o.names,
  t: o.t,
  photo: o.photo,
  water: o.water,
});
// Two squares at a time lie with the worker, one it works on and one so that it never waits. The rest stay here, and the closest goes next.
export function desk(make, patience = 8000) {
  let w = null,
    ready = false,
    next = 0;
  const line = [],
    out = new Map();
  const close = () => {
    ready = false;
    w?.terminate?.();
    w = null;
    for (const q of [...out.values(), ...line.splice(0)]) {
      clearTimeout(q.slow);
      q.done(null);
    }
    out.clear();
  };
  const send = () => {
    while (w && ready && out.size < 2 && line.length) {
      const q = line.splice(
          line.reduce((b, q, i) => (q.far < line[b].far ? i : b), 0),
          1,
        )[0],
        id = next++;
      out.set(id, q);
      q.slow = setTimeout(close, patience);
      w.postMessage({ id, o: part(q.o), wet: q.wet, city: paved.value });
    }
  };
  try {
    w = make();
    w.onerror = w.onmessageerror = close;
    w.onmessage = ({ data }) => {
      if (data.ready) ready = true;
      else {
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
  const late = setTimeout(() => {
    if (!ready) close();
  }, patience);
  late.unref?.();
  return {
    get ready() {
      return ready;
    },
    // far: how far away the square is. wait: whether it is worth waiting for a worker that is still starting.
    shape(o, wet, far = 0, wait = true) {
      return !w || (!ready && !wait)
        ? Promise.resolve(null)
        : new Promise((done) => {
            line.push({ o, wet, far, done });
            send();
          });
    },
  };
}
export const shapes = desk(
  () =>
    new Worker(
      new URL(
        `./worker.js${globalThis.location?.search.includes('town=') ? '?town=' + new URLSearchParams(location.search).get('town') : ''}`,
        import.meta.url,
      ),
      { type: 'module' },
    ),
);
