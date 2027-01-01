// Fetching files, and counting every byte for the on-screen meter.
import * as T from '../vendor/three.module.min.js';
import { SOURCES, on, sourceOf, here } from './sources.js';
// Which town: New York with no name, or one we do not know. "local" is a town you built yourself into web/data/, see CONTRIBUTING.md;
// it is never published.
export const TOWNS = {
  nyc: { name: 'New York (Manhattan)', data: 'data/nyc/' },
  local: { name: 'Your own town', data: 'data/', local: true },
};
export const FIRST = 'nyc';
const asked = new URLSearchParams(globalThis.location?.search || '').get('town');
// A five digit Census code opens that county, from one packed file with its index beside it. Online the files have a
// fingerprint in their name, listed per state in us/versions/; on the machine that builds them they sit in data/us/.
export const COUNTIES = 'data/us/',
  county = /^\d{5}$/.test(asked || '') ? asked : null;
if (county) TOWNS[county] = { name: 'County ' + county, data: COUNTIES + county + '/', county: true };
export const town = Object.hasOwn(TOWNS, asked || '') ? asked : FIRST,
  DATA = TOWNS[town].data;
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
const unzip = async (b) =>
  JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
async function raw(u) {
  const t0 = performance.now(),
    r = await ask(u);
  if (!r.ok) throw Error(u + ' ' + r.status);
  seen(r);
  const b = await r.arrayBuffer();
  note(u, b.byteLength, t0);
  return b;
}
export const gz = async (u) => unzip(await raw(u));
const webp = (b) => texture(new Blob([b], { type: 'image/webp' }));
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
// Where this county's files are, as a function of the kind and the ending.
const places = new Map();
export const placeOf = (code) => {
  if (!places.has(code))
    places.set(
      code,
      ask(`us/versions/${code.slice(0, 2)}.json`)
        .then(async (r) => {
          if (code === county) await globalThis.early?.more;
          return r;
        })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((v) => {
          const f = v?.[code];
          return (kind, end) =>
            f ? (f[kind] ? `us/${kind}/${code}/${f[kind]}.${end}` : null) : `${COUNTIES}${code}.${end}`;
        }),
    );
  return places.get(code);
};
export const place = () => placeOf(county);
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
const part = (u, at, n) =>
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
// What came for a square stays, still packed, for as long as the square does: some KB each. So a switch asks for nothing twice.
const kept = new Map();
export const forget = (k) => kept.delete(k);
// Homes sold only add a glow, so they wait until the ride has begun: world.js calls begin(), and adds them to the squares with sales(k).
let begin;
export const started = new Promise((ok) => (begin = ok));
export { begin };
// A square as the switches want it: [numbers, picture of the ground]. numbers.used says which sources are in it.
export async function square(k, where) {
  const [[o, x], wet, tops] = await Promise.all([dry(k, where), water(), roofs()]),
    used = o.photo || (!county && on('photo')) ? ['photo'] : [];
  if (measured(o, tops[k])) used.push('roofs');
  if (wet[k]) {
    o.water = wet[k];
    used.push('water');
  } else if (!on('water')) floor(o);
  for (const s of SOURCES) if (s.without && !on(s.id)) s.without(o);
  if (o.t?.length) used.push('trees');
  if (o.s?.length) used.push('sold');
  if (o.p?.length) used.push('places');
  o.used = used.sort().join();
  return [o, x];
}
// Without the water file nobody knows that the deepest ground is the floor of the sea, so it is filled up to the level of the sea.
export function floor(o) {
  let h = o.base,
    was = 0;
  const H = o.h.map((d) => (h += d));
  if (!H.some((h) => h < 0)) return;
  o.base = 0;
  o.h = H.map((v) => {
    const d = Math.max(0, v) - was;
    was += d;
    return d;
  });
}
// {square: shapes} of water and beaches. Loaded beside the first squares.
let sea = null;
export const water = () =>
  !on('water')
    ? Promise.resolve({})
    : (sea ??= (county ? place().then((f) => f('water', 'water.json.gz')) : Promise.resolve(DATA + 'water.json.gz'))
        .then((u) => (u ? gz(u) : {}))
        .then((w) => w.squares || {})
        .catch(() => ({})));
// Homes sold in this county, where public records allow it: {source, newest, squares}. {} when there are none.
let sold = null,
  have = null;
export const homes = () =>
  !on('sold')
    ? Promise.resolve({})
    : (sold ??= (county ? started.then(place).then((f) => f('sold', 'sold.json.gz')) : Promise.resolve(null))
        .then((u) => (u ? gz(u) : {}))
        .catch(() => ({}))
        .then((d) => (have = d)));
export const sales = (k) => (on('sold') && have?.squares?.[k] ? { sales: have.squares[k], newest: have.newest } : null);
async function dry(k, where) {
  let s = kept.get(k);
  if (!s) kept.set(k, (s = {}));
  if (!where) {
    const [a, g] = await Promise.all([
      s.shapes ?? raw(`${DATA}${k}.json.gz`),
      on('photo') ? (s.photo ?? raw(`${DATA}${k}.webp`)) : null,
    ]);
    s.shapes = a;
    if (g) s.photo = g;
    const o = await unzip(a);
    if (g) return [o, await webp(g)];
    unseen(o.b);
    return [o, plain(o)];
  }
  const [at, shapes, painted] = where,
    file = await place(),
    ph = on('photo') && (await photos())[k];
  // With an aerial photo, the painted ground stays behind and the roofs get their real colours.
  if (ph)
    try {
      const [a, p] = await Promise.all([
        s.shapes ?? part(file('map', 'pack'), at, shapes),
        s.photo ?? part(file('photo', 'photo.pack'), ph[0], ph[1] + ph[2]),
      ]);
      s.shapes = a;
      s.photo = p;
      const o = await unzip(a);
      recolour(o.b, new Uint8Array(p, 0, ph[1]), ph[3]);
      o.photo = true;
      return [o, await webp(p.slice(ph[1]))];
    } catch (e) {
      console.warn('No photo for', k, e.message);
    }
  if (!s.shapes) {
    const b = await part(file('map', 'pack'), at, shapes + painted);
    s.shapes = b.slice(0, shapes);
    s.painted = b.slice(shapes);
  }
  s.painted ??= await part(file('map', 'pack'), at + shapes, painted);
  return Promise.all([unzip(s.shapes), webp(s.painted)]);
}
// A town of its own has no painted ground: every square has a photo. Without it: pavement, and green where trees stand. And roofs in the
// shades that counties without photos have.
const TAR = [0xa8a6a0, 0x969490, 0xb0aca4, 0x807e7a],
  TILES = [0x706862, 0x5c5856, 0x7c6856, 0x64686e, 0x867c72];
const unseen = (b) =>
  b.forEach((q, n) => {
    const c = q[1] === 1 || q[1] === 2 ? TILES : TAR;
    q[2] = c[(n * 7) % c.length];
  });
function plain(o) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#8f8d87';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(112,132,80,.55)';
  for (let i = 0; i + 1 < (o.t || []).length; i += 2) {
    g.beginPath();
    g.arc((o.t[i] * 2 + 1) / 4, 128 - (o.t[i + 1] * 2 + 1) / 4, 2.2, 0, 7);
    g.fill();
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// {square: [buildings, wall heights, roofs]} from laser scans, see pipeline/laser.py. {} where nobody measured, which is nearly everywhere.
let tops = null;
export const roofs = () =>
  !on('roofs')
    ? Promise.resolve({})
    : (tops ??= (county ? place().then((f) => f('roofs', 'roofs.json.gz')) : Promise.resolve(null))
        .then((u) => (u ? gz(u) : {}))
        .then((r) => r.squares || {})
        .catch(() => ({})));
// Put into the buildings before anything reads them, so walls, clicks, outlines and solid buildings all agree. 0 keeps the estimate.
// What they list goes by a building's place in the square, so it only counts for the version of the square it was made for.
export function measured(o, list) {
  if (!list || !fits(o.b, list[0], list[3])) return false;
  list[1].forEach((h, n) => {
    if (h) o.b[n][0] = h;
  });
  o.roofs = list[2];
  return true;
}
// The same number as print_of in pipeline/match.py: it changes when a building is added, left out, moved or listed elsewhere.
export function printOf(buildings) {
  let h = 2166136261;
  const mix = (v) => (h = Math.imul(h ^ Math.floor(v * 1000 + 0.5), 16777619));
  for (const [, kind, , shape] of buildings) {
    const n = kind === 2 ? Math.min(5, shape.length) : shape.length;
    mix(n);
    for (let i = 0; i < n; i++) mix(shape[i]);
  }
  return h >>> 0;
}
// Files from before there were fingerprints have none: there only the number of buildings is compared.
let told = false;
export function fits(buildings, count, print) {
  const ok = count === buildings.length && (print === undefined || print === printOf(buildings));
  if (!ok && !told) {
    told = true;
    console.warn('Some heights or roof colours were made for another version of the map and are left out');
  }
  return ok;
}
// Three bytes a building, in the square's own order.
export function recolour(buildings, rgb, print) {
  if (fits(buildings, rgb.length / 3, print))
    buildings.forEach((b, n) => (b[2] = (rgb[n * 3] << 16) | (rgb[n * 3 + 1] << 8) | rgb[n * 3 + 2]));
}
// {square: [where, colours, picture]} for the squares of this county that have an aerial photo.
let shot = null;
export const photos = () =>
  !on('photo')
    ? Promise.resolve({})
    : (shot ??= place()
        .then((f) => f('photo', 'photo.json.gz'))
        .then((u) => (u ? gz(u) : {}))
        .then((p) => p.squares || {})
        .catch(() => ({})));
export async function openIndex() {
  if (!county) return gz(DATA + 'index.json.gz');
  const [i, shots] = await Promise.all([place().then((f) => gz(f('map', 'json.gz'))), photos()]);
  TOWNS[county].name = `${i.name}, ${i.state}`;
  return {
    ...i,
    shots,
    tiles: Object.keys(i.squares),
    streets: {},
    zips: {},
    bytes: { shapes: i.bytes, photos: 0, sharp: 0 },
  };
}
// What the search box can find in a town: {places, streets}.
export async function findable(id) {
  if (TOWNS[id].county) return gz((await place())('find', 'find.json.gz'));
  const d = TOWNS[id].data,
    [places, index] = await Promise.all([gz(d + 'destinations.json.gz').catch(() => ({})), gz(d + 'index.json.gz')]);
  return { places, streets: index.streets, index };
}
// House numbers of a county, a few hundred KB, fetched when someone types one.
const houses = new Map();
export const numbersOf = (code) => {
  if (!houses.has(code))
    houses.set(
      code,
      placeOf(code)
        .then((f) => f('addr', 'addr.json.gz'))
        .then((u) => (u ? gz(u) : []))
        .catch(() => []),
    );
  return houses.get(code);
};
// The [lat, lon] another county's metres are counted from. null when it cannot be had.
export const originOf = (code) =>
  placeOf(code)
    .then((f) => gz(f('map', 'json.gz')))
    .then((i) => i.origin)
    .catch(() => null);
// On your own computer the lists are where they were built. Online there is one place, so a missing piece is asked for once.
const AT_HOME = !globalThis.location || /^(localhost|127\.|\[::1\]|$)/.test(location.hostname || '');
// One piece of the list of US streets, {} when no street starts that way. Kept, so typing on asks for nothing twice.
const pieces = new Map();
export const streetPiece = (mark, start, folder = 'streets') => {
  const k = `${folder}/${mark}/${start}.json.gz`;
  if (!pieces.has(k))
    pieces.set(
      k,
      gz('us/' + k)
        .catch((e) => {
          if (AT_HOME && / 404$/.test(e.message)) return gz(COUNTIES + k);
          throw e;
        })
        .catch((e) => {
          if (/ 404$/.test(e.message)) return {};
          pieces.delete(k);
          throw e;
        }),
    );
  return pieces.get(k);
};
export const numbers = () => (county ? numbersOf(county) : Promise.resolve([]));
// Things on the street, see street-objects.js: {types, squares, source, url, licence}. null where nobody made the file, which is nearly everywhere.
let found = null;
export const objects = () =>
  !on('objects')
    ? Promise.resolve(null)
    : (found ??= (
        county
          ? place().then((f) => f('objects', 'objects.json.gz'))
          : Promise.resolve(town === 'local' ? null : DATA + 'objects.json.gz')
      )
        .then((u) => (u ? gz(u) : null))
        .catch(() => null));
// Everyday places for "What's nearby", see nearby.js: {updated, kinds}. null where nobody made the file. Asked again after a failure.
let everyday = null;
export const nearby = () =>
  (everyday ??= (
    county
      ? place().then((f) => f('near', 'near.json.gz'))
      : Promise.resolve(town === 'local' ? null : DATA + 'near.json.gz')
  )
    .then((u) => (u ? gz(u) : null))
    .catch(() => {
      everyday = null;
      return null;
    }));
// Zip borders, typical prices and the small map of a county, from national data. {} when there is none.
let near = null;
export const around = () =>
  (near ??= place()
    .then((f) => f('around', 'around.json.gz'))
    .then((u) => (u ? gz(u) : {}))
    .catch(() => ({})));
// The sources this place has, for the switches. Asks for nothing but the list of files.
export const sourcesHere = async () => here(county ? await place() : null, county, town === 'local');
