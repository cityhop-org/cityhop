// Which tiles are loaded around the rider, and questions about them (height, street name).
import { pic, net } from './net.ts';
import { openIndex, begin as began, homes, sales } from './files.ts';
import { square, forget } from './square.ts';
import { DATA } from './town.ts';
import { now } from './county.ts';
import { SOURCES, on, onSource } from './sources.ts';
import { soldHomes } from './sold-homes.ts';
import { build, hgt, S } from './tile-mesh.ts';
import { shapes } from './shapes.ts';
import { mask } from './water.ts';
import { need } from './buildings/region.ts';
import { shared, paved, trustOf } from './materials.ts';
import { timed } from './frames.ts';
import { light } from './device.ts';
import * as T from '../vendor/three.module.min.js';
import type { Index, Square } from './formats.ts';
import type { Heights, Shape } from './tile-shape.ts';
import type { Rider, Tile } from './types.ts';
// How far one sees on the ground, where the haze begins, and how far before its end every square has to be there, in metres. A light device has
// fewer squares, see device.ts.
export const VIEW = light ? 950 : 1150,
  HAZE = light ? 300 : 350,
  SOON = light ? 200 : 350,
  tiles = new Map<string, Tile>(),
  world: { idx: Index | null; firstMs: number; firstBytes: number; got: number; need: number } = {
    idx: null,
    firstMs: 0,
    firstBytes: 0,
    got: 0,
    need: 0,
  };
// The same list, for code that only runs once it is here.
export const index = (): Index => {
  if (!world.idx) throw Error('The list of squares is not here yet');
  return world.idx;
};
// The ride begins once the squares this close to you are built, in metres. The rest arrive while you ride.
export const START = 200;
// What looks at a new square before anyone sees it.
export const built: ((t: Tile) => void)[] = [];
let scene: T.Scene | null = null,
  rider: Rider | null = null,
  busy = 0;
interface Waiting {
  t: Tile;
  k: string;
  d: number;
  o: Square;
  x: T.Texture;
  made: Shape | null;
  wet: ReturnType<typeof mask> | null;
  old?: Tile; // the square this one takes the place of, see restyle
}
// A square that did not come is asked for again after these waits, in ms. One hiccup of the network must not leave a hole in the city.
// After the last one it is left out for the rest of the visit.
export const AGAIN = [500, 1500, 4000];
// Those that were left out. The plain land of horizon.ts stays there, and one can ride over it.
const never = new Set<string>();
// Whether a square stands or is still to come.
export const coming = (k: string) => index().set.has(k);
const tries = new Map<string, { times: number; from: number }>();
// How many squares wait for another try.
export const missing = () => tries.size;
const early = (k: string) => performance.now() < (tries.get(k)?.from ?? 0);
const waiting: Waiting[] = [];
// How many squares are being built again, see restyle.
let redo = 0;
let building = false;
function buildOne(w: Waiting) {
  try {
    timed('building a new square', () => {
      const h = sales(w.k);
      if (h) w.o.homes = h;
      w.t.used = w.o.used;
      const g = build(w.t, w.o, w.x, w.made, w.wet);
      for (const f of built) f(w.t);
      tries.delete(w.k);
      if (w.old) swap(w.k, w.old, w.t);
      scene?.add(g);
    });
  } catch (e) {
    if (w.old) {
      w.old.stale = false;
      console.error(e);
    } else lost(w.k, e);
  }
}
// Someone fast needs what lies ahead: squares are asked for around the whole way of the next seconds, up to so many metres. Farther, such as
// 1,200, brought a third more squares and left no fewer of them missing: they only wait for each other then.
const LEAD = 4,
  MOST = light ? 400 : 650;
export const lead = (v: number) => Math.max(-300, Math.min(MOST, v * LEAD));
type Course = Pick<Rider, 'x' | 'y' | 'a' | 'v'>;
// How far a square is from the way ahead, in metres.
export function offWay(me: Course, i: number, j: number) {
  const s = Math.sin(me.a),
    c = Math.cos(me.a),
    x = (i + 0.5) * S - me.x,
    y = (j + 0.5) * S - me.y,
    to = lead(me.v),
    along = Math.max(Math.min(0, to), Math.min(Math.max(0, to), x * s + y * c)),
    dx = Math.max(0, Math.abs(x - s * along) - S / 2),
    dy = Math.max(0, Math.abs(y - c * along) - S / 2);
  return Math.sqrt(dx * dx + dy * dy);
}
// Which square is needed first: the closest. At speed one beside or behind them counts as farther away than it is, up to three times.
export function rank(me: Course, i: number, j: number) {
  const x = (i + 0.5) * S - me.x,
    y = (j + 0.5) * S - me.y,
    dx = Math.max(0, Math.abs(x) - S / 2),
    dy = Math.max(0, Math.abs(y) - S / 2),
    d = Math.sqrt(dx * dx + dy * dy),
    fast = Math.min(1, Math.abs(me.v) / 60),
    ahead = ((x * Math.sin(me.a) + y * Math.cos(me.a)) * Math.sign(me.v)) / (Math.sqrt(x * x + y * y) || 1);
  return d * (1 + fast * (1 - ahead));
}
// The same for one that is on its way. Infinity when it is not wanted any more.
const farNow = (k: string, t: Tile) => {
  const has = tiles.get(k);
  if (!has || (has !== t && has.stale !== 'coming')) return Infinity;
  return rider ? rank(rider, t.i, t.j) : 0;
};
// Building a square takes a while, so do one per frame once the ride has begun, nearest first. Before that, all at once.
// Which finished square is put up next: the ones the first picture waits for, then the nearest. Where the ride begins can change after a square
// was asked for, so its distance from back then does not say whether it is close now.
interface Turn {
  t: Pick<Tile, 'near'>;
  d: number;
}
export const inTurn = (a: Turn, b: Turn) => Number(!!b.t.near) - Number(!!a.t.near) || a.d - b.d;
const line = () => {
  for (const w of waiting) w.d = farNow(w.k, w.t);
  waiting.sort(inTurn);
};
function buildSome() {
  building = false;
  const t0 = performance.now();
  line();
  // At the start a far square that came in early waits: the ride begins when the close ones stand.
  if (!world.firstMs && !waiting[0]?.t.near && [...tiles.values()].some((t) => t.near && !t.g)) return;
  do {
    const w = waiting.shift();
    if (!w) return;
    busy--;
    if (w.old) redo--;
    if (tiles.get(w.k) !== (w.old || w.t)) w.x.dispose();
    else buildOne(w);
  } while (waiting.length && !world.firstMs && performance.now() - t0 < 40);
  if (!world.firstMs && rider) stream(rider, false);
  if (waiting.length) {
    building = true;
    requestAnimationFrame(buildSome);
  }
}
function lost(k: string, e: unknown) {
  const times = (tries.get(k)?.times ?? 0) + 1,
    pause = AGAIN.at(times - 1);
  tiles.delete(k);
  if (times <= AGAIN.length && pause !== undefined) {
    console.warn(`Square ${k} did not come, trying again`, e);
    tries.set(k, { times, from: performance.now() + pause });
    return;
  }
  console.error(e);
  tries.delete(k);
  index().set.delete(k);
  index().at = null;
  never.add(k);
}
export async function open(sc: T.Scene) {
  scene = sc;
  // In a desert it takes one more file of code, and the first square would only then find out. need() says so again when it did not come.
  need().catch(() => {});
  world.idx = await openIndex();
  paved.value = world.idx.city ? 1 : 0;
}
const hasHeights = (t: Tile | undefined): t is Tile & Heights => t?.H !== undefined;
export const at = (x: number, y: number) => {
  const t = tiles.get(`${Math.floor(x / S)}_${Math.floor(y / S)}`);
  return hasHeights(t) ? hgt(t, ((x % S) + S) % S, ((y % S) + S) % S) : null;
};
// The land where no square stands, once it is there: see horizon.ts.
export const plain: { height: ((x: number, y: number) => number | null) | null } = { height: null };
// Whether one can ride to a spot: a square stands there, is on its way, or never came.
export const passable = (x: number, y: number) => {
  const k = `${Math.floor(x / S)}_${Math.floor(y / S)}`;
  return coming(k) || never.has(k);
};
// A switch for something inside the squares: the ones it touches are built again, nearest first, two at a time. The old one stays until the
// new one stands, so there is never a hole.
for (const s of SOURCES)
  if (s.square)
    onSource(s.id, (yes) => {
      for (const t of tiles.values())
        if (!t.g || yes || s.id === 'water' || (t.homes && s.id === 'sold') || t.used?.includes(s.id)) t.stale = true;
      if (yes && s.id === 'sold') void addSales();
    });
// The graphics chip lost its pictures, as it may on a phone that was put away. Those that are not kept here have to be drawn again.
export const renew = () => {
  for (const t of tiles.values()) t.stale = true;
};
function restyle(me: Rider) {
  if (!world.firstMs || redo >= 2) return;
  const far = (t: Tile) => Math.hypot(t.i * S + 256 - me.x, t.j * S + 256 - me.y),
    list = [...tiles]
      .filter(([, t]) => t.g && t.stale === true)
      .sort((a, b) => far(a[1]) - far(b[1]))
      .slice(0, 2 - redo);
  for (const [k, old] of list) {
    old.stale = 'coming';
    const t: Tile = { i: old.i, j: old.j, near: old.near };
    load(k, t, far(old), old);
  }
}
// f is called when a square that stood already knows more, or was made again: its sales came, or the county next door.
const heard: ((t: Tile) => void)[] = [];
export const onNews = (f: (t: Tile) => void) => {
  heard.push(f);
};
function swap(k: string, old: Tile, t: Tile) {
  if (old.stale === true) t.stale = true;
  const a = groundOf(old)?.material,
    b = groundOf(t)?.material,
    trust = b && trustOf(b);
  if (old.sharp === 'in' && on('photo') && a && b && trust) {
    [a.map, b.map] = [b.map, a.map];
    trust.value = 0.4;
    t.sharp = 'in';
  }
  free(old);
  tiles.set(k, t);
  for (const f of heard) f(t);
}
// Homes sold arrive after the start, so squares that stand already get theirs now, one at a time.
async function addSales() {
  const d = await homes();
  if (!d.squares) return;
  for (const [k, t] of [...tiles]) {
    const h = sales(k),
      { entries, outlines } = t;
    if (!h || !t.g || t.homes || tiles.get(k) !== t || !entries || !outlines || !hasHeights(t)) continue;
    const lit = soldHomes(t, h, entries, outlines, (x, y) => hgt(t, x, y));
    if (lit) t.g.add(lit);
    t.picks = null;
    for (const f of heard) f(t);
    await new Promise((ok) => setTimeout(ok));
  }
}
function drop(k: string, t: Tile) {
  tiles.delete(k);
  if (now.beyond) now.beyond.forget(k);
  else forget(k);
  free(t);
}
function free(t: Tile) {
  if (!t.g) return;
  t.g.removeFromParent();
  t.g.traverse((o) => {
    if (o instanceof T.InstancedMesh) o.dispose();
    if (o instanceof T.Mesh) {
      const g: unknown = o.geometry;
      if (g instanceof T.BufferGeometry && !shared.has(g)) g.dispose();
    }
    if (!(o instanceof T.Mesh || o instanceof T.Sprite)) return;
    const m: unknown = o.material;
    if (!(m instanceof T.Material) || shared.has(m)) return;
    if ('map' in m && m.map instanceof T.Texture) m.map.dispose();
    m.dispose();
  });
}
// From higher up you can see farther, so load farther.
export const reach = (z: number) => (light ? Math.min(500, Math.max(0, z) * 4) : Math.min(800, Math.max(0, z) * 6));
// A county this close is worth getting ready for, in metres: farther than anyone sees from the ground. From the air they see more. And some
// seconds of the way ahead.
export const CLOSE = 1500,
  AHEAD = 6;
export const reachOf = (me: Pick<Rider, 'v' | 'z'>) => CLOSE + reach(me.z) + Math.abs(me.v) * AHEAD;
const gapTo = ({ i, j }: Tile, { x, y }: Rider) =>
  Math.hypot(Math.max(i * S - x, 0, x - i * S - S), Math.max(j * S - y, 0, y - j * S - S));
// The squares that have to be there and are not, the one needed first in front, and how many close by wait for another try.
function wanted(me: Rider, far: number) {
  const want: [far: number, key: string, i: number, j: number, rank: number][] = [],
    idx = index();
  let held = 0;
  idx.at ??= [...idx.set].map((k) => {
    const [i, j] = k.split('_').map(Number);
    return [k, i, j];
  });
  for (const [k, i, j] of idx.at) {
    const d = offWay(me, i, j);
    if (d >= VIEW - SOON + far || tiles.has(k)) continue;
    if (!early(k)) want.push([d, k, i, j, rank(me, i, j)]);
    else if (d < START) held++;
  }
  return { want: want.sort((a, b) => a[4] - b[4]), held };
}
function ask(want: ReturnType<typeof wanted>['want'], most: number) {
  // At the start the close ones are asked for alone, or a county would send them in one long answer with the far ones. Those follow a frame later.
  const alone = !world.firstMs && want[0]?.[0] < START;
  for (const [d, k, i, j] of want) {
    if ((alone && d >= START) || busy >= most) break;
    const t: Tile = { i, j, near: d < START };
    tiles.set(k, t);
    load(k, t, d);
  }
}
// A square is kept until it is this much farther away than where it came into view, so that nobody asks for it twice, in metres.
export const KEEP = light ? 200 : 500;
// How many squares may be on their way at once. A county sends many in one answer.
function atOnce(me: Rider) {
  if (index().squares) return 32;
  return me.z > 8 || !world.firstMs ? 8 : 4;
}
// begin is false when a finished square only makes room for the next: the ride starts from the frame loop, which then also names the street.
export function stream(me: Rider, begin = true) {
  rider = me;
  // Where the ride begins may only be known now: see main.ts.
  if (!world.firstMs) for (const t of tiles.values()) t.near = gapTo(t, me) < START;
  const far = reach(me.z),
    { want, held } = wanted(me, far);
  ask(want, atOnce(me));
  const close = [...tiles.values()].filter((t) => t.near),
    later = held + want.filter(([d, k]) => d < START && !tiles.has(k)).length;
  if (!world.firstMs) {
    world.got = close.filter((t) => t.g).length;
    world.need = close.length + later;
  }
  restyle(me);
  sharpen(me);
  const ready = !later && close.every((t) => t.g) && (close.length || (!want.length && !busy));
  if (begin && !world.firstMs && ready) start();
  for (const [k, t] of tiles) if (offWay(me, t.i, t.j) > VIEW + KEEP + far) drop(k, t);
}
// Before the first picture the squares it waits for are shared between the worker and the page, which would only wait.
let helping = false;
function help() {
  if (helping || world.firstMs) return;
  helping = true;
  setTimeout(() => {
    helping = false;
    if (!world.firstMs && shapes.help()) help();
  });
}
// The close squares stand: the ride begins.
function start() {
  shapes.alone();
  world.firstMs = Math.round(performance.now());
  world.firstBytes = net.bytes;
  began();
  void addSales();
  if (waiting.length && !building) {
    building = true;
    requestAnimationFrame(buildSome);
  }
}
// old: the square this one takes the place of, see restyle.
function load(k: string, t: Tile, d: number, old?: Tile) {
  busy++;
  if (old) redo++;
  (now.beyond ? now.beyond.square(k) : square(k, index().squares?.[k], undefined, !!t.near && !world.firstMs)).then(
    async ([o, x]) => {
      await need(o.county, !!o.a);
      const wet = o.water ? mask(o.water) : null,
        shaped = shapes.shape(o, wet?.spots, () => farNow(k, t), !t.near);
      help();
      const made = await shaped;
      waiting.push({ t, k, d, o, x, made, wet, old });
      if (!building) {
        building = true;
        if (world.firstMs) requestAnimationFrame(buildSome);
        else buildSome();
      }
    },
    (e: unknown) => {
      busy--;
      if (old) {
        redo--;
        old.stale = false;
        console.error(e);
      } else lost(k, e);
    },
  );
}
// Swap in the sharp aerial for tiles near the rider. Far ones keep the small photo, which looks the same from there.
export function groundOf(t: Tile) {
  for (const o of t.g?.children ?? [])
    if (o instanceof T.Mesh && o.material instanceof T.MeshLambertMaterial && trustOf(o.material))
      return { mesh: o, material: o.material };
  return null;
}
function sharpen(me: Rider) {
  if (!on('photo')) return;
  for (const [k, t] of tiles) {
    if (busy >= 4) return;
    if (!t.g || t.sharp || !index().sharpSet.has(k)) continue;
    if (
      Math.hypot(Math.max(t.i * S - me.x, 0, me.x - t.i * S - S), Math.max(t.j * S - me.y, 0, me.y - t.j * S - S)) > 220
    )
      continue;
    t.sharp = true;
    busy++;
    pic(`${DATA}${k}_s.webp`)
      .then((x) => {
        const m = tiles.get(k) === t && on('photo') ? groundOf(t)?.material : null,
          trust = m && trustOf(m);
        if (!trust) {
          x.dispose();
          return;
        }
        m.map?.dispose();
        m.map = x;
        t.sharp = 'in';
        trust.value = 0.4;
      })
      .catch((e: unknown) => {
        console.error(e);
        index().sharpSet.delete(k);
      })
      .finally(() => busy--);
  }
}
export function where(me: { x: number; y: number }) {
  const t = tiles.get(`${Math.floor(me.x / S)}_${Math.floor(me.y / S)}`);
  if (!t?.roads) return '';
  const x = me.x - t.i * S,
    y = me.y - t.j * S;
  let b = 30,
    n = '';
  for (const [nm, P] of t.roads)
    for (let i = 0; i + 1 < P.length; i++) {
      const [a, c] = P[i],
        dx = P[i + 1][0] - a,
        dy = P[i + 1][1] - c,
        u = Math.max(0, Math.min(1, ((x - a) * dx + (y - c) * dy) / (dx * dx + dy * dy || 1))),
        d = Math.hypot(a + dx * u - x, c + dy * u - y);
      if (d < b) {
        b = d;
        n = nm;
      }
    }
  return n;
}
export function openGates(me: Rider) {
  for (const t of tiles.values())
    t.gates?.forEach((g) => {
      const d = Math.hypot(t.i * S + g.group.position.x - me.x, -t.j * S + g.group.position.z + me.y),
        to = d < 20 ? 1.45 : 0;
      for (const [L, s] of g.leaves) L.rotation.y += (s * to - L.rotation.y) * 0.06;
    });
}
