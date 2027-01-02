// One square of the city: from packed bytes to the numbers the drawing code reads, with only the sources that are switched on.
import * as T from '../vendor/three.module.min.js';
import { fileOf, onRelease, photos, roofs, scans, water } from './files.ts';
import { isSquare, isTreeLists } from './formats.ts';
import type { Building, Line, Measured, Scan, Shot, Square, TreeLists, Where } from './formats.ts';
import { besides } from './level.ts';
import { part, raw, unzip, webp } from './net.ts';
import { on, SOURCES } from './sources.ts';
import { county, DATA } from './town.ts';
// What came for a square stays, still packed, for as long as the square does: some KB each. So a switch asks for nothing twice.
interface Kept {
  shapes?: ArrayBuffer;
  photo?: ArrayBuffer;
  painted?: ArrayBuffer;
  trees?: ArrayBuffer;
}
const kept = new Map<string, Kept>();
// Squares that were left behind, the last one at the end. Who turns around gets them from here and not from the network.
const LEFT = 48,
  left = new Set<string>();
const keep = (id: string) => {
  const s: Kept = kept.get(id) ?? {};
  kept.set(id, s);
  left.delete(id);
  return s;
};
export function forget(k: string, code = county ?? '') {
  const id = `${code} ${k}`;
  if (!kept.has(id)) return;
  left.delete(id);
  left.add(id);
  for (const first of left) {
    if (left.size <= LEFT) break;
    left.delete(first);
    kept.delete(first);
  }
}
// A county that is far away takes all of its squares along, also those that only said how high the ground beside a line is: see lines.ts.
onRelease((code) => {
  for (const id of kept.keys())
    if (id.startsWith(`${code} `)) {
      kept.delete(id);
      left.delete(id);
    }
});
// The sources that come inside the squares, as far as this one has them.
const within = (o: Square) => [
  ...(o.t.length ? ['trees'] : []),
  ...(o.s?.length ? ['sold'] : []),
  ...(o.p.length ? ['places'] : []),
];
// A square as the switches want it: [numbers, picture of the ground]. numbers.used says which sources are in it.
// Of another county when `code` says so, and then in that county's own metres: seam.ts puts those into place. near: the first picture waits for it.
export async function square(
  k: string,
  where?: Where,
  code = county ?? '',
  near = false,
): Promise<[Square, T.Texture]> {
  const [[o, x], wet, tops, scan] = await Promise.all([
      dry(k, code, where, near),
      water(code),
      roofs(code),
      scanned(k, code, near),
    ]),
    used = o.photo || (!code && on('photo')) ? ['photo'] : [];
  if (measured(o, tops[k])) used.push('roofs');
  homesAbove(o.b);
  const sea = wet[k];
  if (sea) {
    o.water = sea;
    used.push('water');
  } else if (!on('water')) floor(o);
  const beside = besides(wet, k);
  if (beside.length) o.beside = beside;
  for (const s of SOURCES) if (s.without && !on(s.id)) s.without(o);
  used.push(...within(o));
  if (scan) {
    o.t = [];
    o.scan = scan;
    used.push('scan');
  }
  o.used = used.sort().join();
  return [o, x];
}
// The trees a laser scan found in a square. null where nobody looked, or when they did not come: then the estimated ones stay.
async function scanned(k: string, code: string, near: boolean): Promise<Scan | null> {
  try {
    const list = await scans(code),
      all = list?.squares;
    if (!all || !Object.hasOwn(all, k)) return null;
    const s = keep(`${code} ${k}`),
      [at, bytes] = all[k];
    s.trees ??= await part(await fileOf('trees', 'trees.pack', code), at, bytes, near);
    return {
      boxes: [[0, 0, 512, 512]],
      trees: listed(await unzip(s.trees, isTreeLists, `Trees of ${k}`)),
      flown: /^\d{4}$/.test(list.flown) ? list.flown : undefined,
    };
  } catch (e) {
    console.warn('No real trees for', k, e instanceof Error ? e.message : e);
    return null;
  }
}
// One tree after another. The file says in which square metre each stands, so this is the middle of it.
export function listed([xs, ys, heights, widths]: TreeLists) {
  let x = 0.5;
  return xs.flatMap((step, n) => [(x += step), ys[n] + 0.5, heights[n], widths[n]]);
}
// Without the water file nobody knows that the deepest ground is the floor of the sea, so it is filled up to the level of the sea.
export function floor(o: Pick<Square, 'base' | 'h'>) {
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
// A town of its own has no painted ground: every square has a photo. Without it: pavement, and green where trees stand. And roofs in the
// shades that counties without photos have.
const TAR = [0xa8a6a0, 0x969490, 0xb0aca4, 0x807e7a],
  TILES = [0x706862, 0x5c5856, 0x7c6856, 0x64686e, 0x867c72];
const unseen = (b: Building[]) => {
  b.forEach((q, n) => {
    const c = q[1] === 1 || q[1] === 2 ? TILES : TAR;
    q[2] = c[(n * 7) % c.length];
  });
};
// A square of a town, which has files of its own for it.
async function ofTown(s: Kept, k: string): Promise<[Square, T.Texture]> {
  const [a, g] = await Promise.all([
    s.shapes ?? raw(`${DATA}${k}.json.gz`),
    on('photo') ? (s.photo ?? raw(`${DATA}${k}.webp`)) : null,
  ]);
  s.shapes = a;
  if (g) s.photo = g;
  const o = await unzip(a, isSquare, k);
  if (g) return [o, await webp(g)];
  unseen(o.b);
  return [o, plain(o)];
}
// A square of a county with an aerial photo: the painted ground stays behind and the roofs get their real colours.
async function withPhoto(
  s: Kept,
  k: string,
  files: [map: string, photo: string],
  [at, shapes]: Where,
  ph: Shot,
  near: boolean,
): Promise<[Square, T.Texture]> {
  const [a, p] = await Promise.all([
    s.shapes ?? part(files[0], at, shapes, near),
    s.photo ?? part(files[1], ph[0], ph[1] + ph[2], near),
  ]);
  s.shapes = a;
  s.photo = p;
  const o: Square = await unzip(a, isSquare, k);
  recolour(o.b, new Uint8Array(p, 0, ph[1]), ph[3]);
  o.photo = true;
  return [o, await webp(p.slice(ph[1]))];
}
async function dry(k: string, code: string, where: Where | undefined, near: boolean): Promise<[Square, T.Texture]> {
  const s = keep(`${code} ${k}`);
  if (!where) return ofTown(s, k);
  const [at, shapes, painted] = where,
    map = await fileOf('map', 'pack', code),
    ph = on('photo') ? (await photos(code))[k] : undefined;
  if (ph)
    try {
      return await withPhoto(s, k, [map, await fileOf('photo', 'photo.pack', code)], where, ph, near);
    } catch (e) {
      console.warn('No photo for', k, e instanceof Error ? e.message : e);
    }
  if (!s.shapes) {
    const b = await part(map, at, shapes + painted, near);
    s.shapes = b.slice(0, shapes);
    s.painted = b.slice(shapes);
  }
  s.painted ??= await part(map, at + shapes, painted, near);
  return Promise.all([unzip(s.shapes, isSquare, k), webp(s.painted)]);
}
function plain(o: Square) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (!g) throw Error('This browser cannot draw a canvas');
  g.fillStyle = '#8f8d87';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(112,132,80,.55)';
  for (let i = 0; i + 1 < o.t.length; i += 2) {
    g.beginPath();
    g.arc((o.t[i] * 2 + 1) / 4, 128 - (o.t[i + 1] * 2 + 1) / 4, 2.2, 0, 7);
    g.fill();
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// Put into the buildings before anything reads them, so walls, clicks, outlines and solid buildings all agree. 0 keeps the estimate.
// What they list goes by a building's place in the square, so it only counts for the version of the square it was made for.
export function measured(o: Square, list?: Measured) {
  if (!list || !fits(o.b, list[0], list[3])) return false;
  list[1].forEach((h, n) => {
    if (h) o.b[n][0] = h;
  });
  o.roofs = list[2];
  return true;
}
// A supermarket on the ground floor makes the map builder call the whole building one. Where that is higher than any store, people live or work
// above it: an ordinary building then, with windows, and the name of the store in the street. Done before anything reads the buildings, so that
// flats that sold in it, clicks and walls all agree. Its place in the list and its outline stay.
const STORE = 150; // dm: the walls of large stores are up to some 14 m high
export function homesAbove(buildings: Building[]) {
  buildings.forEach((b, n) => {
    if (b[1] !== 4 || b[4] !== 'market' || b[0] <= STORE) return;
    const [height, , colour, shape, , name] = b,
      signs = [...b[6]];
    if (name && !signs.some((s) => s[2] === name)) signs.push([...middle(shape), name, 'shop']);
    buildings[n] = [height, 0, colour, shape, signs];
  });
}
// The average of an outline's corners, in metres.
function middle(shape: Line): [x: number, y: number] {
  let x = 0,
    y = 0,
    a = 0,
    b = 0;
  for (let i = 0; i < shape.length; i += 2) {
    x += a += shape[i];
    y += b += shape[i + 1];
  }
  const n = (shape.length / 2) * 10;
  return [x / n, y / n];
}
// The same number as print_of in pipeline/match.py: it changes when a building is added, left out, moved or listed elsewhere.
export function printOf(buildings: Building[]) {
  let h = 2166136261;
  const mix = (v: number) => (h = Math.imul(h ^ Math.floor(v * 1000 + 0.5), 16777619));
  for (const [, kind, , shape] of buildings) {
    const n = kind === 2 ? Math.min(5, shape.length) : shape.length;
    mix(n);
    for (let i = 0; i < n; i++) mix(shape[i]);
  }
  return h >>> 0;
}
// Files from before there were fingerprints have none: there only the number of buildings is compared.
let told = false;
export function fits(buildings: Building[], count: number, print?: number) {
  const ok = count === buildings.length && (print === undefined || print === printOf(buildings));
  if (!ok && !told) {
    told = true;
    console.warn('Some heights or roof colours were made for another version of the map and are left out');
  }
  return ok;
}
// Three bytes a building, in the square's own order.
export function recolour(buildings: Building[], rgb: Uint8Array, print?: number) {
  if (fits(buildings, rgb.length / 3, print))
    buildings.forEach((b, n) => (b[2] = (rgb[n * 3] << 16) | (rgb[n * 3 + 1] << 8) | rgb[n * 3 + 2]));
}
