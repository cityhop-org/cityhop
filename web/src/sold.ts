// Flats sold in the last year, on the floor where they are: a lit band around the building, and a price pin on it.
// Tile field s: [[building number, floors, [[unit, floor or 0, price in $1000, "2026-07"], ...]], ...], newest sale first.
import type { Building, FlatRecord, SaleRecord, Square } from './formats.ts';
import type { Ground, Hull, Looker, Pin, Point, SoldBuilding, Tile, Vec3 } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { tiles } from './world.ts';
import { mSold } from './materials.ts';
import { inside } from './buildings/footprint.ts';
import { homesNear, homesReach } from './sold-homes.ts';
import { money, passes, colourOf, inkOf, learn, version, onFilter } from './filter.ts';
import { timed } from './frames.ts';
export { money };
const S = 512,
  OUT = 0.3,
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
// Called once per tile while it is built. Returns the mesh of bands, or nothing.
export function soldFloors(
  t: Tile,
  entries: Pick<Square, 'b' | 's'>,
  outlines: (Point[] | null)[],
  ground: Ground,
  material = mSold,
) {
  const all = (t.hulls = hulls(entries.b, outlines, ground)),
    sold: SoldBuilding[] = (t.sold = []),
    p: number[] = [],
    parts: Lit['parts'] = [];
  for (const [n, floors, sales] of entries.s ?? []) {
    const q = all[n];
    if (!q) continue;
    const count = alike(sales.map((s) => ({ price: s[2], month: s[3] })));
    const each = (q.top - q.z) / floors,
      by = new Map<number, FlatRecord[]>();
    for (const [unit, floor, price, month] of sales) {
      let own = by.get(floor);
      if (!own) by.set(floor, (own = []));
      learn(month);
      own.push({
        unit,
        price,
        month,
        record: { of: 'sold', price: count({ price, month }) < MANY ? price : null, month },
      });
    }
    sold.push({
      q,
      each,
      records: [...by.values()]
        .flat()
        .map((s) => s.record)
        .sort(newestFirst),
      worth: (s) => (count(s) < MANY ? money(s.price) : ''),
      floors: by,
    });
    let turn = 0;
    q.P.forEach(([x, y], i) => {
      const [a, b] = q.P[(i + 1) % q.P.length];
      turn += x * b - a * y;
    });
    const s = turn > 0 ? 1 : -1;
    for (const [f, list] of by)
      if (f) {
        const from = p.length / 3,
          a = q.z + (f - 1) * each + each * 0.12,
          b = q.z + f * each - each * 0.12;
        q.P.forEach(([x, y], i) => {
          const [u, v] = q.P[(i + 1) % q.P.length],
            l = Math.hypot(u - x, v - y);
          if (l < 0.05) return;
          const dx = ((u - x) / l) * OUT,
            dy = ((v - y) / l) * OUT,
            nx = dy * s,
            ny = -dx * s,
            X = x + nx - dx,
            Y = y + ny - dy,
            U = u + nx + dx,
            V = v + ny + dy;
          p.push(X, a, -Y, U, a, -V, U, b, -V, X, a, -Y, U, b, -V, X, b, -Y);
        });
        parts.push({ records: list.map((s) => s.record), from, count: p.length / 3 - from });
      }
  }
  if (!p.length) return;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(new Float32Array((p.length / 3) * 4), 4));
  const m = (t.soldMesh = new T.Mesh(g, material));
  m.renderOrder = 2;
  return tint(m, { parts });
}
// What the filters leave of a building: its floors with a sale, how many and the middle price. Kept until the next choice.
function seen(b: SoldBuilding) {
  if (b.seen?.version === version()) return b.seen;
  const floors = new Map<number, FlatRecord[]>();
  for (const [f, list] of b.floors) {
    const l = list.filter((s) => passes(s.record));
    if (l.length) floors.set(f, l);
  }
  const all = [...floors.values()].flat(),
    own = all.filter((s) => s.record.price !== null);
  return (b.seen = {
    version: version(),
    floors,
    count: all.length,
    middle: own.length ? middle(own.map((s) => s.price)) : 0,
    month: all.reduce((m, s) => (s.month > m ? s.month : m), ''),
    pins: new Map<string | number, Pin>(),
  });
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
const REACH = 170,
  LEVEL = 60,
  MOST = 14;
// Pins to show now: one per lit floor near the rider's own height, or one summary per building from the street.
export interface Shown {
  o: Pin;
  far: number;
  q: Hull | null;
}
// The squares with homes sold that are near enough. Shows or hides what glows in every square.
function soldTiles(me: Looker, on: boolean) {
  const near: Tile[] = [];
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
type Add = (key: string | number, z: number, price: string, more: string, title: string, month: string) => void;
// One pin for a whole building, for someone on the street.
function addBuilding(add: Add, b: SoldBuilding, { count, middle, month }: ReturnType<typeof seen>) {
  add(
    'all',
    b.q.z + 7,
    middle ? money(middle) : 'Sold',
    `${count} sold`,
    `${count} sold in the last year, ${middle ? `middle price ${money(middle)}` : 'many at one price, perhaps for all of them'}`,
    month,
  );
}
// A pin for each floor near eye level.
function addFloors(add: Add, b: SoldBuilding, floors: ReturnType<typeof seen>['floors'], eye: number) {
  for (const [f, list] of floors) {
    const z = b.q.z + (f - 0.5) * b.each;
    if (!f || Math.abs(z - eye) >= LEVEL) continue;
    const s = list[0];
    add(
      f,
      z,
      b.worth(s) || 'Sold',
      `${s.unit}, ${when(s.month)}${list.length > 1 ? ` +${list.length - 1}` : ''}`,
      'Sold: ' + list.map((s) => `${s.unit} ${b.worth(s) || 'price not clear'} ${when(s.month)}`).join(' · '),
      s.month,
    );
  }
}
function addPins(found: Shown[], t: Tile, b: SoldBuilding, me: Looker, eye: number) {
  const now = seen(b);
  if (!now.count) return;
  const [x, y] = facing(b.q.P, me.x - t.i * S, me.y - t.j * S),
    X = t.i * S + x,
    Y = t.j * S + y,
    flat = Math.hypot(X - me.x, Y - me.y);
  if (flat > REACH) return;
  const add: Add = (key, z, price, more, title, month) => {
    let o = now.pins.get(key);
    if (!o)
      now.pins.set(
        key,
        (o = { d: { kind: 'unit', text: title }, price, more, colour: colourOf(month), ink: inkOf(month) }),
      );
    o.d.x = X;
    o.d.y = Y;
    o.z = z;
    found.push({ o, far: Math.hypot(flat, z - eye), q: b.q });
  };
  if ((me.z || 0) < 12) addBuilding(add, b, now);
  else addFloors(add, b, now.floors, eye);
}
export function soldNear(me: Looker, on: boolean) {
  const near = soldTiles(me, on),
    eye: Vec3 = [me.x, me.y, (me.h || 0) + (me.z || 0) + 3],
    found: Shown[] = [];
  for (const t of near) for (const b of t.sold ?? []) addPins(found, t, b, me, eye[2]);
  found.push(...homesNear(near, me));
  found.sort((a, b) => a.far - b.far);
  const out: Shown[] = [];
  for (const f of found) {
    if (out.length >= MOST) break;
    if (!hidden(eye, [f.o.d.x ?? 0, f.o.d.y ?? 0, f.o.z ?? 0], f.q, near)) out.push(f);
  }
  return out;
}
