// Flats sold in the last year: who they belong to, their colours and their price pins. Their lit pieces of wall come from flat-mesh.ts.
// Tile field s: [[building number, floors, [[unit, floor or 0, price in $1000, "2026-07"], ...]], ...], newest sale first.
import type { Building, FlatRecord, SaleRecord, Square } from './formats.ts';
import type { Ground, Hull, Looker, Pin, Point, SoldBuilding, Tile, Vec3 } from './types.ts';
import type * as FlatMesh from './flat-mesh.ts';
import * as T from '../vendor/three.module.min.js';
import { tiles, world } from './world.ts';
import { inside } from './buildings/footprint.ts';
import { homesNear, homesReach } from './sold-homes.ts';
import { money, passes, colourOf, learn, version, onFilter } from './filter.ts';
import { timed } from './frames.ts';
export { money };
const S = 512,
  MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const when = (m: string) => MONTH[+m.slice(5) - 1] + ' ' + m.slice(0, 4);
export const middle = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y),
    n = s.length >> 1;
  return s.length % 2 ? s[n] : Math.round((s[n - 1] + s[n]) / 2);
};
// How many of these sales have the same price and month as one of them. A deal for many homes is often written down for each of them
// at its full price, so from MANY on it is not shown as the price of one.
export const MANY = 3;
interface Deal {
  price: number;
  month: string;
}
export function alike(list: Deal[]) {
  const n = new Map<string, number>(),
    key = (s: Deal) => `${s.price} ${s.month}`;
  for (const s of list) n.set(key(s), (n.get(key(s)) ?? 0) + 1);
  return (s: Deal) => n.get(key(s)) ?? 0;
}
// The outline, box and height of every building in a tile, to tell what stands in front of a pin.
export const hulls = (entries: Building[], outlines: (Point[] | null)[], ground: Ground) =>
  outlines.map((P, n): Hull | null => {
    if (!P) return null;
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9,
      lo = 1e9,
      hi = -1e9;
    for (const [x, y] of P) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      const h = ground(x, y);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    const z = (lo + hi) / 2;
    return { P, x0, y0, x1, y1, z, top: z + entries[n][0] / 10 };
  });
// Colours a mesh of homes sold: each part gets the colour of its newest sale that the filters let through, or is clear when there is none.
// Only the colours are written again, never the shapes. parts: [{records, newest first, from, count}]; glow: how solid each corner is, or nothing.
interface Lit {
  parts: { records: SaleRecord[]; from: number; count: number }[];
  glow?: number[];
  version?: number;
}
export const lit = new WeakMap<T.Mesh, Lit>();
const ink = new T.Color();
export function tint<M extends T.Mesh>(mesh: M, how: Lit) {
  const { parts, glow } = how,
    c = mesh.geometry.attributes.color;
  for (const { records, from, count } of parts) {
    const r = records.find((r) => passes(r));
    if (r) ink.set(colourOf(r.month));
    for (let i = from; i < from + count; i++) {
      const solid = glow ? glow[i] : 1;
      c.setXYZW(i, ink.r, ink.g, ink.b, r ? solid : 0);
    }
  }
  c.needsUpdate = true;
  how.version = version();
  lit.set(mesh, how);
  return mesh;
}
const BUDGET = 2;
let waiting = false;
const later = () => {
  if (!waiting && 'requestAnimationFrame' in globalThis) {
    waiting = true;
    requestAnimationFrame(recolour);
  }
};
// After a new choice the squares are coloured again a few at a time, so no frame is late because of it.
export function recolour() {
  waiting = false;
  const t0 = performance.now();
  const left = timed('colours of homes sold', () => {
    for (const { soldMesh: m } of tiles.values()) {
      const how = m && lit.get(m);
      if (!how || how.version === version()) continue;
      if (performance.now() - t0 > BUDGET) return true;
      tint(m, how);
    }
    return false;
  });
  if (left) later();
}
onFilter(later);
// Those without a month stay where they are.
function newestFirst({ month: a }: SaleRecord, { month: b }: SaleRecord) {
  if (a == null || b == null || a === b) return 0;
  return a < b ? 1 : -1;
}
// The pieces of wall that light up, and their pins, are made in flat-mesh.ts. It is fetched after the first picture, when a square with such
// sales stands, and then does a square or so a frame.
const dark: Tile[] = [];
let lamps: Pick<typeof FlatMesh, 'lightFlats' | 'addPins'> | null = null,
  awake = false,
  shown = true;
export const fetchLamps = async () => (lamps ??= await import('./flat-mesh.ts'));
function wake() {
  if (awake || !('requestAnimationFrame' in globalThis)) return;
  awake = true;
  requestAnimationFrame(() => {
    void light();
  });
}
async function light() {
  awake = false;
  try {
    if (world.firstMs) await fetchLamps();
  } catch (e) {
    console.error(e); // the next square with sales asks again
    return;
  }
  const t0 = performance.now(),
    { lightFlats } = lamps ?? {};
  if (lightFlats)
    timed('lighting homes sold', () => {
      while (performance.now() - t0 < BUDGET) {
        const t = dark.shift();
        if (!t) return;
        if (!t.g || tiles.get(`${t.i}_${t.j}`) !== t) continue;
        const m = lightFlats(t);
        if (!m) continue;
        m.visible = shown;
        t.g.add(m);
      }
    });
  if (dark.length) wake();
}
// Called once per tile while it is built. Remembers who sold what. What lights up comes later.
export function soldFloors(t: Tile, entries: Pick<Square, 'b' | 's'>, outlines: (Point[] | null)[], ground: Ground) {
  const all = (t.hulls = hulls(entries.b, outlines, ground)),
    sold: SoldBuilding[] = (t.sold = []);
  for (const [n, levels, sales] of entries.s ?? []) {
    const q = all[n];
    if (!q) continue;
    const count = alike(sales.map((s) => ({ price: s[2], month: s[3] }))),
      floors = new Map<number, FlatRecord[]>();
    for (const [unit, floor, price, month] of sales) {
      let own = floors.get(floor);
      if (!own) floors.set(floor, (own = []));
      learn(month);
      own.push({
        unit,
        floor,
        price,
        month,
        record: { of: 'sold', price: count({ price, month }) < MANY ? price : null, month },
      });
    }
    sold.push({
      n,
      q,
      levels,
      pieces: [],
      records: [...floors.values()]
        .flat()
        .map((s) => s.record)
        .sort(newestFirst),
      worth: (s) => (count(s) < MANY ? money(s.price) : ''),
      floors,
    });
  }
  if (!sold.length) return;
  dark.push(t);
  wake();
}
// The point of an outline nearest to the rider, so a pin sits on the side they can see.
export function facing(P: Point[], x: number, y: number) {
  let best: Point = [0, 0],
    bd = 1e9;
  P.forEach(([a, b], i) => {
    const [c, d] = P[(i + 1) % P.length],
      dx = c - a,
      dy = d - b,
      u = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1))),
      X = a + dx * u,
      Y = b + dy * u,
      far = Math.hypot(X - x, Y - y);
    if (far < bd) {
      bd = far;
      best = [X, Y];
    }
  });
  return best;
}
// Whether another building stands between two points [x, y, height] in world metres.
export function hidden(a: Vec3, b: Vec3, own: Hull | null, near: Tile[]) {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6);
  for (let i = 1; i < steps; i++) {
    const u = i / steps,
      x = a[0] + (b[0] - a[0]) * u,
      y = a[1] + (b[1] - a[1]) * u,
      z = a[2] + (b[2] - a[2]) * u;
    for (const t of near)
      for (const q of t.hulls ?? []) {
        if (!q || q === own || z > q.top) continue;
        const X = x - t.i * S,
          Y = y - t.j * S;
        if (X > q.x0 && X < q.x1 && Y > q.y0 && Y < q.y1 && inside(q.P, X, Y)) return true;
      }
  }
  return false;
}
export const REACH = 170;
const MOST = 14;
// Pins to show now: one per lit piece near the rider's own height, or one summary per building from the street.
export interface Shown {
  o: Pin;
  far: number;
  q: Hull | null;
}
// The squares with homes sold that are near enough. Shows or hides what glows in every square.
function soldTiles(me: Looker, on: boolean) {
  const near: Tile[] = [];
  shown = on;
  for (const t of tiles.values()) {
    if (t.soldMesh) t.soldMesh.visible = on;
    if (!on || !(t.sold || t.homes)) continue;
    const X = t.i * S,
      Y = t.j * S;
    if (
      Math.hypot(Math.max(X - me.x, 0, me.x - X - S), Math.max(Y - me.y, 0, me.y - Y - S)) <
      (t.homes ? homesReach(me) : REACH)
    )
      near.push(t);
  }
  return near;
}
export function soldNear(me: Looker, on: boolean) {
  const near = soldTiles(me, on),
    eye: Vec3 = [me.x, me.y, (me.h || 0) + (me.z || 0) + 3],
    found: Shown[] = [];
  for (const t of near) for (const b of t.sold ?? []) lamps?.addPins(found, t, b, me, eye[2]);
  found.push(...homesNear(near, me));
  found.sort((a, b) => a.far - b.far);
  const out: Shown[] = [];
  for (const f of found) {
    if (out.length >= MOST) break;
    if (!hidden(eye, [f.o.d.x ?? 0, f.o.d.y ?? 0, f.o.z ?? 0], f.q, near)) out.push(f);
  }
  return out;
}
