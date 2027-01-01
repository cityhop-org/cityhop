// Fetching files, and counting every byte for the on-screen meter.
import * as T from '../vendor/three.module.min.js';
import { sourceOf } from './sources.js';
import { county, DATA } from './town.js';
// by: bytes for each source, see sources.js.
export const net = { bytes: 0, files: 0, log: [], waits: [], from: '', by: {} };
// Cloudflare names the data centre that answered at the end of its cf-ray header, such as ...-SIN for Singapore.
const seen = (r) => {
  const c = /-([A-Z]{3})$/.exec(r.headers?.get?.('cf-ray') || '');
  if (c) net.from = c[1];
};
// The middle of the last 30 waits, request to last byte, in ms.
export const latency = () => {
  const s = [...net.waits].sort((a, b) => a - b);
  return s.length ? Math.round(s[s.length >> 1]) : null;
};
const note = (u, bytes, t0, from = sourceOf(u)) => {
  net.bytes += bytes;
  net.by[from] = (net.by[from] || 0) + bytes;
  net.files++;
  net.log.push({ name: u.replace(DATA, ''), bytes, ms: performance.now() - t0 });
  net.waits.push(performance.now() - t0);
  if (net.waits.length > 30) net.waits.shift();
  if (net.log.length > 40) net.log.shift();
};
// What the start needs is asked for by the page itself, before this code has arrived: see index.html. Each answer is used once.
export const ask = async (u) => {
  const e = globalThis.early,
    p = e?.[u];
  if (!p) return fetch(u);
  delete e[u];
  return p.catch(() => fetch(u));
};
export const unzip = async (b) =>
  JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
export async function raw(u) {
  const t0 = performance.now(),
    r = await ask(u);
  if (!r.ok) throw Error(u + ' ' + r.status);
  seen(r);
  const b = await r.arrayBuffer();
  note(u, b.byteLength, t0);
  return b;
}
export const gz = async (u) => unzip(await raw(u));
export const webp = (b) => texture(new Blob([b], { type: 'image/webp' }));
export const pic = async (u) => webp(await raw(u));
async function texture(b) {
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
export function joined(list, gap = 24e3, most = 2e6) {
  const out = [];
  for (const r of [...list].sort((a, b) => a.at - b.at)) {
    const l = out.at(-1);
    if (l && r.at - (l.at + l.n) <= gap && r.at + r.n - l.at <= most) {
      l.n = Math.max(l.n, r.at + r.n - l.at);
      l.parts.push(r);
    } else out.push({ at: r.at, n: r.n, parts: [r] });
  }
  return out;
}
const whole = new Map();
let queue = [];
// Online it always does, so there nothing waits.
let first = null;
const piece = async (u, at, n) => {
  if (u.startsWith('us/')) return fetchPiece(u, at, n);
  if (first) await first;
  let done;
  first ??= new Promise((ok) => (done = ok));
  try {
    return await fetchPiece(u, at, n);
  } finally {
    done?.();
  }
}; // the first answer shows whether this server sends pieces
// The place in the pack is also put in the address. A browser handles requests for one address one after another, even for different pieces.
const fetchPiece = async (u, at, n) => {
  if (whole.has(u)) return (await whole.get(u)).slice(at, at + n);
  const t0 = performance.now(),
    r = await fetch(`${u}?${at}`, { headers: { Range: `bytes=${at}-${at + n - 1}` } });
  if (!r.ok) throw Error(u + ' ' + r.status);
  seen(r);
  if (r.status === 206) {
    const b = await r.arrayBuffer();
    note(`${county} ${u.includes('photo') ? 'photos' : 'squares'}`, b.byteLength, t0, sourceOf(u));
    return b;
  }
  whole.set(u, r.arrayBuffer());
  const b = await whole.get(u);
  note(`${county} whole pack`, b.byteLength, t0);
  return b.slice(at, at + n);
};
export const part = (u, at, n) =>
  new Promise((ok, no) => {
    queue.push({ u, at, n, ok, no });
    if (queue.length === 1)
      setTimeout(() => {
        const q = queue;
        queue = [];
        for (const u of new Set(q.map((r) => r.u)))
          for (const g of joined(q.filter((r) => r.u === u)))
            piece(u, g.at, g.n).then(
              (b) => g.parts.forEach((p) => p.ok(b.slice(p.at - g.at, p.at - g.at + p.n))),
              (e) => g.parts.forEach((p) => p.no(e)),
            );
      }, 8);
  });
