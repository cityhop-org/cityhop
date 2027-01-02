// Homes sold, outside New York: a soft glow around the house and a price pin over it. The data is one file per county, see
// docs/housing.md. A sale's position is often the street in front, so each one looks for the building it most likely means.
import type { Building, CountySales, Houses, Sale } from './formats.ts';
import type { Ground, Looker, Pin, Point, SoldHome, Tile } from './types.ts';
import type { Shown } from './sold.ts';
import * as T from '../vendor/three.module.min.js';
import { money, when, facing, hulls, alike, MANY, tint } from './sold.ts';
import { ageOf, months, passes, records, record, colourOf, inkOf, version } from './filter.ts';
export { months };
import { sides } from './addresses.ts';
import type { Side } from './addresses.ts';
import { mGlow } from './materials.ts';
const S = 512,
  FAR = 45,
  SMALL = 35,
  WALL = 5,
  RING = 3.2,
  HOUSE = 1,
  MOST = 40; // metres, and square metres for SMALL: below it is a shed
export const area = (P: Point[]) =>
  Math.abs(
    P.reduce((t, [x, y], i) => {
      const [u, v] = P[(i + 1) % P.length];
      return t + x * v - u * y;
    }, 0),
  ) / 2;
// [[building number, [sale, ...]], ...]. The closest pairs are settled first. A house takes one sale, since each sale is of another
// home; condos and small apartment buildings may share. What finds nothing near is left out.
// fits(sale number, building number) says which are on the right side of the street; the wrong side is used only when nothing else is near.
// A row is a sale, or anything with its place, month and kind where a sale has them.
type Row = readonly [x: number, y: number, value: number, month: string, kind: number, ...rest: unknown[]];
type Corners = [x0: number, y0: number, x1: number, y1: number];
const corners = (P: Point[]) =>
  P.reduce<Corners>(
    (b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)],
    [1e9, 1e9, -1e9, -1e9],
  );
export function match<R extends Row>(
  sales: R[],
  outlines: (Point[] | null)[],
  kinds: number[],
  fits?: ((sale: number, building: number) => boolean) | null,
) {
  const pairs: [far: number, sale: number, building: number][] = [],
    boxes = outlines.map((P) => (!P || area(P) < SMALL ? null : corners(P)));
  sales.forEach((s, i) => {
    boxes.forEach((b, n) => {
      const P = outlines[n];
      if (!b || !P || Math.hypot(Math.max(b[0] - s[0], 0, s[0] - b[2]), Math.max(b[1] - s[1], 0, s[1] - b[3])) > FAR)
        return;
      const [x, y] = facing(P, s[0], s[1]),
        d = Math.hypot(x - s[0], y - s[1]);
      if (d <= FAR) pairs.push([d + (fits && !fits(i, n) ? FAR : 0), i, n]);
    });
  });
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const done = new Set<number>(),
    got = new Map<number, R[]>();
  for (const [, i, n] of pairs) {
    if (done.has(i)) continue;
    const own = got.get(n);
    if (own && (sales[i][4] === 0 || kinds[n] === HOUSE)) continue;
    done.add(i);
    if (own) own.push(sales[i]);
    else got.set(n, [sales[i]]);
  }
  for (const list of got.values()) list.sort((a, b) => (a[3] < b[3] ? 1 : -1));
  return [...got];
}
// A soft light on the walls and the lawn around some buildings: [{P, high, strength}], outlines in tile metres. One mesh, or nothing.
// With sales on the list it takes their colour, else that of the material.
interface Glow {
  P: Point[];
  high: number;
  strength: number;
  sales?: Sale[];
}
export function glow(list: Glow[], ground: Ground, material = mGlow) {
  const p: number[] = [],
    c: number[] = [],
    parts: Parameters<typeof tint>[1]['parts'] = [];
  for (const { P, high, strength, sales } of list) {
    const from = p.length / 3,
      hs = P.map(([x, y]) => ground(x, y));
    let turn = 0;
    P.forEach(([x, y], i) => {
      const [u, v] = P[(i + 1) % P.length];
      turn += x * v - u * y;
    });
    const s = turn > 0 ? 1 : -1,
      add = (x: number, h: number, y: number, a: number) => {
        p.push(x, h, -y);
        c.push(1, 1, 1, a);
      };
    P.forEach(([x, y], i) => {
      const [u, v] = P[(i + 1) % P.length],
        l = Math.hypot(u - x, v - y);
      if (l < 0.05) return;
      const nx = ((v - y) / l) * s,
        ny = (-(u - x) / l) * s,
        h = hs[i],
        g = hs[(i + 1) % P.length],
        X = x + nx * 0.12,
        Y = y + ny * 0.12,
        U = u + nx * 0.12,
        V = v + ny * 0.12,
        W = Math.min(WALL, high);
      add(X, h, Y, 0.8 * strength);
      add(U, g, V, 0.8 * strength);
      add(U, g + W, V, 0);
      add(X, h, Y, 0.8 * strength);
      add(U, g + W, V, 0);
      add(X, h + W, Y, 0); // up the wall
      const ax = x + nx * RING,
        ay = y + ny * RING,
        bx = u + nx * RING,
        by = v + ny * RING,
        H = ground(ax, ay) + 0.3,
        G = ground(bx, by) + 0.3;
      add(X, h + 0.3, Y, 0.75 * strength);
      add(U, g + 0.3, V, 0.75 * strength);
      add(bx, G, by, 0);
      add(X, h + 0.3, Y, 0.75 * strength);
      add(bx, G, by, 0);
      add(ax, H, ay, 0);
    });
    if (sales) parts.push({ records: sales.map(record), from, count: p.length / 3 - from });
  } // and out over the lawn
  if (!p.length) return;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(c, 4));
  const m = new T.Mesh(g, material);
  m.renderOrder = 2;
  if (parts.length) tint(m, { parts, glow: c.filter((_, i) => i % 4 === 3) });
  return m;
}
// The building closest to a point, -1 when there is none near.
export const nearestBuilding = ([x, y]: Point, outlines: (Point[] | null)[]) =>
  match([[x, y, 0, '', 0]], outlines, []).at(0)?.[0] ?? -1;
const middle = (P: Point[]): Point => {
  const b = corners(P);
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
};
// Which side of the street has a sale's house number. The list of numbers comes late, or never: until then the closest wall counts.
let sideOf: ReturnType<typeof sides> | null = null;
const right = (t: Tile, sales: Sale[], outlines: (Point[] | null)[], side: ReturnType<typeof sides>) => {
  const tests: (Side | null)[] = sales.map((s) => side(s[5], t.i * S + s[0], t.j * S + s[1]));
  return (i: number, n: number) => {
    const test = tests[i],
      P = outlines[n];
    if (!test || !P) return true;
    const [x, y] = middle(P);
    return test(t.i * S + x, t.j * S + y);
  };
};
// Called once the numbers are here: gives the squares already built a second look, one at a time, so glow, pin and card move together.
const stale = (t: Tile) => t.again; // asked again after a wait, in which the square may have changed
let looked: Promise<void> | null = null;
export const recheck = (tiles: Map<string, Tile>, numbers: () => Promise<Houses[]>) =>
  (looked ??= numbers().then(async (list) => {
    if (!list.length) return;
    sideOf = sides(list);
    for (const t of [...tiles.values()])
      if (t.again) {
        await new Promise((ok) => setTimeout(ok));
        const again = stale(t);
        if (!t.g?.parent || !again) continue;
        const old = t.soldMesh,
          lit = again();
        old?.removeFromParent();
        old?.geometry.dispose();
        if (lit) t.g.add(lit);
        t.picks = null;
      }
  }));
export const forget = () => {
  sideOf = null;
  looked = null;
};
// Called once per tile while it is built: all glows of the tile in one mesh, or nothing.
export function soldHomes(
  t: Tile,
  data: CountySales[],
  entries: Building[],
  outlines: (Point[] | null)[],
  ground: Ground,
) {
  const sales = data.flatMap((d) => d.sales),
    homes: SoldHome[] = (t.homes = []),
    list: Glow[] = [];
  for (const d of data) records(d.sales, d.newest);
  const boxes = (t.hulls ??= hulls(entries, outlines, ground));
  t.again = sideOf ? null : () => soldHomes(t, data, entries, outlines, ground);
  for (const [n, sold] of match(
    sales,
    outlines,
    entries.map((b) => b[1]),
    sideOf && right(t, sales, outlines, sideOf),
  )) {
    const P = outlines[n];
    if (!P) continue;
    const high = entries[n][0] / 10;
    homes.push({ P, top: Math.max(...P.map(([x, y]) => ground(x, y))) + high, q: boxes[n], sales: sold });
    list.push({
      P,
      high,
      sales: sold,
      strength: Math.max(0.5, 1 - ageOf(sold[0][3], record(sold[0]).since.newest) / 48),
    });
  }
  return (t.soldMesh = glow(list, ground));
}
// Homes ahead whose pin may show, nearest first; sold.ts leaves out the hidden ones. From the air you see farther.
export const homesReach = (me: Looker) => Math.min(700, 190 + (me.z || 0) * 4);
// The sales of a home that the filters let through. Kept, like its pin, until the next choice.
function salesOf(h: SoldHome) {
  if (h.seen && h.version === version()) return h.seen;
  h.version = version();
  h.pin = null;
  return (h.seen = h.sales.filter((s) => passes(record(s))));
}
// The pin over a home at x, y.
function pinOf(h: SoldHome, seen: Sale[], x: number, y: number): Pin {
  const [, , price, month, , address] = seen[0],
    { newest } = record(seen[0]).since,
    same = alike(h.sales.map((s) => ({ price: s[2], month: s[3] })))({ price, month });
  return {
    d: {
      kind: 'unit',
      x,
      y,
      text: seen
        .slice(0, 12)
        .map((s) => `${s[5]} ${money(s[2])} ${when(s[3])}`)
        .join(' · '),
    },
    price: same < MANY ? money(price) : 'Sold',
    more: seen.length > 1 ? `${seen.length} sold` : when(month),
    z: h.top + 2,
    address,
    colour: colourOf(month, newest),
    ink: inkOf(month, newest),
  };
}
export function homesNear(tiles: Tile[], me: Looker) {
  const far = homesReach(me),
    found: Shown[] = [],
    { x: X, y: Y, a = 0, h: ground, z = 0 } = me,
    low = ground ?? 0,
    sin = Math.sin(a),
    cos = Math.cos(a);
  for (const t of tiles)
    for (const h of t.homes ?? []) {
      const seen = salesOf(h);
      if (!seen.length) continue;
      h.at ??= middle(h.P);
      const x = t.i * S + h.at[0],
        y = t.j * S + h.at[1],
        d = Math.hypot(x - X, y - Y, h.top - low - z);
      if (d > far || (x - X) * sin + (y - Y) * cos < Math.hypot(x - X, y - Y) * 0.5) continue;
      h.pin ??= pinOf(h, seen, x, y);
      found.push({ o: h.pin, far: d, q: h.q });
    }
  return found.sort((a, b) => a.far - b.far).slice(0, MOST);
}
