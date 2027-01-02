// Fetching files, and counting every byte for the on-screen meter.
import * as T from '../vendor/three.module.min.js';
import { saved } from './read.ts';
import type { Check } from './read.ts';
import { sourceOf } from './sources.ts';
import { DATA } from './town.ts';
// by: bytes for each source, see sources.ts.
export const net: {
  bytes: number;
  files: number;
  log: { name: string; bytes: number; ms: number }[];
  waits: number[];
  from: string;
  by: Record<string, number | undefined>;
} = { bytes: 0, files: 0, log: [], waits: [], from: '', by: {} };
// Cloudflare names the data centre that answered at the end of its cf-ray header, such as ...-SIN for Singapore.
const seen = (r: { headers?: Partial<Pick<Headers, 'get'>> }) => {
  const c = /-([A-Z]{3})$/.exec(r.headers?.get?.('cf-ray') ?? '');
  if (c) net.from = c[1];
};
// The middle of the last 30 waits, request to last byte, in ms.
export const latency = () => {
  const s = [...net.waits].sort((a, b) => a - b);
  return s.length ? Math.round(s[s.length >> 1]) : null;
};
const note = (u: string, bytes: number, t0: number, from = sourceOf(u)) => {
  net.bytes += bytes;
  net.by[from] = (net.by[from] ?? 0) + bytes;
  net.files++;
  net.log.push({ name: u.replace(DATA, ''), bytes, ms: performance.now() - t0 });
  net.waits.push(performance.now() - t0);
  if (net.waits.length > 30) net.waits.shift();
  if (net.log.length > 40) net.log.shift();
};
// What the start needs is asked for by the page itself, before this code has arrived: see index.html. Each answer is used once.
export const ask = async (u: string): Promise<Response> => {
  const e = globalThis.early,
    p = e?.[u];
  if (!p) return fetch(u);
  e[u] = undefined;
  return p.catch(() => fetch(u));
};
export const unzip = async <D>(b: ArrayBuffer, is: Check<D>, name: string): Promise<D> => {
  const x: unknown = JSON.parse(
    await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
  );
  if (is(x)) return x;
  const y = saved(is, x);
  if (y === undefined) throw Error(name + ' is not in the format we know');
  console.warn(`${name}: some parts are not in the format we know and are left out`);
  return y;
};
export async function raw(u: string): Promise<ArrayBuffer> {
  const t0 = performance.now(),
    r = await ask(u);
  if (!r.ok) throw Error(`${u} ${r.status}`);
  seen(r);
  const b = await r.arrayBuffer();
  note(u, b.byteLength, t0);
  return b;
}
// A file from the map, opened and checked.
export const gz = async <D>(u: string, is: Check<D>): Promise<D> => unzip(await raw(u), is, u);
export const webp = (b: ArrayBuffer) => texture(new Blob([b], { type: 'image/webp' }));
export const pic = async (u: string) => webp(await raw(u));
async function texture(b: Blob) {
  const t = new T.Texture(await createImageBitmap(b, { imageOrientation: 'flipY' }));
  t.flipY = false;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}
// One square of a town: its shapes and its ground picture. In a county both sit side by side in the pack, so one request
// for a range of bytes brings them. A server without ranges sends the whole pack, which is then kept.
// Squares asked for at the same moment are often neighbours in the pack, so their ranges are joined: fewer requests, less waiting.
interface Piece {
  at: number;
  n: number;
}
export function joined<P extends Piece>(list: P[], gap = 24e3, most = 2e6) {
  const out: (Piece & { parts: P[] })[] = [];
  for (const r of [...list].sort((a, b) => a.at - b.at)) {
    const l = out.at(-1);
    if (l && r.at - (l.at + l.n) <= gap && r.at + r.n - l.at <= most) {
      l.n = Math.max(l.n, r.at + r.n - l.at);
      l.parts.push(r);
    } else out.push({ at: r.at, n: r.n, parts: [r] });
  }
  return out;
}
interface Wanted extends Piece {
  u: string;
  near: boolean;
  ok: (b: ArrayBuffer) => void;
  no: (e: unknown) => void;
}
const countyOf = (u: string) => /\b\d{5}\b/.exec(u)?.[0] ?? '';
// What a pack holds, for the list of downloads.
const inPack = (u: string) => {
  if (u.includes('points')) return 'house numbers';
  if (u.includes('trees')) return 'trees';
  if (u.includes('facts')) return 'homes';
  return u.includes('photo') ? 'photos' : 'squares';
};
const whole = new Map<string, Promise<ArrayBuffer>>();
let queue: Wanted[] = [];
// The place in the pack is also put in the address. A browser handles requests for one address one after another, even for different pieces. And
// when it has the beginning of a piece from the last visit, it asks for the rest only after reading that, which took two waits.
const fetchPiece = async (u: string, at: number, n: number, early?: Promise<Response>): Promise<ArrayBuffer> => {
  const all = whole.get(u);
  if (all) return (await all).slice(at, at + n);
  const t0 = performance.now(),
    r = await (early ?? fetch(`${u}?${at}-${at + n - 1}`, { headers: { Range: `bytes=${at}-${at + n - 1}` } }));
  if (!r.ok) throw Error(`${u} ${r.status}`);
  seen(r);
  if (r.status === 206) {
    const b = await r.arrayBuffer();
    note(`${countyOf(u)} ${inPack(u)}`, b.byteLength, t0, sourceOf(u));
    return b;
  }
  const pack = r.arrayBuffer();
  whole.set(u, pack);
  const b = await pack;
  note(`${countyOf(u)} whole pack`, b.byteLength, t0, sourceOf(u));
  return b.slice(at, at + n);
};
// The first answer shows whether this server sends pieces, so the rest wait for it. Online it always does, so there nothing waits.
let first: Promise<void> | null = null;
const piece = async (u: string, at: number, n: number): Promise<ArrayBuffer> => {
  if (u.startsWith('us/')) return fetchPiece(u, at, n);
  if (first) await first;
  let done: (() => void) | undefined;
  first ??= new Promise((ok) => (done = ok));
  try {
    return await fetchPiece(u, at, n);
  } finally {
    done?.();
  }
};
const line = (u: string, at: number, n: number, near: boolean) =>
  new Promise<ArrayBuffer>((ok, no) => {
    queue.push({ u, at, n, near, ok, no });
    if (queue.length === 1)
      setTimeout(() => {
        const q = queue;
        queue = [];
        for (const u of new Set(q.map((r) => r.u)))
          for (const g of [true, false].flatMap((f) => joined(q.filter((r) => r.u === u && r.near === f))))
            piece(u, g.at, g.n).then(
              (b) => {
                for (const p of g.parts) p.ok(b.slice(p.at - g.at, p.at - g.at + p.n));
              },
              (e: unknown) => {
                for (const p of g.parts) p.no(e);
              },
            );
      }, 8);
  });
// A piece the page asked for before this code was there, see index.html: the squares around the start. It can hold more than one of them.
const opened = new Map<object, Promise<ArrayBuffer>>();
const early = (u: string, at: number, n: number) => {
  const e = globalThis.earlyPieces?.find((e) => e.u === u && at >= e.at && at + n <= e.at + e.n);
  if (!e) return null;
  const known = opened.get(e) ?? fetchPiece(u, e.at, e.n, e.p);
  opened.set(e, known);
  return known.then((b) => {
    if (b.byteLength !== e.n) throw Error(`${u} came in part`);
    return b.slice(at - e.at, at - e.at + n);
  });
};
// Some bytes of a pack. near: the first picture waits for them, so they do not come in one answer with others, which would be longer. It also
// makes them the same pieces on every visit, and the browser has those.
export const part = (u: string, at: number, n: number, near = false) =>
  early(u, at, n)?.catch(() => line(u, at, n, near)) ?? line(u, at, n, near);
