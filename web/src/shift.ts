// From one county's metres to another's. Every county counts from its own middle, and its metres are those of the one map they are all cut
// from, shrunk by how much that map stretches there. So two counties differ by a step and a small factor, never by a turn, and a street on
// the line lands on itself. Loaded with lines.ts.
import type {
  AroundFile,
  Border,
  FindFile,
  Houses,
  NearFile,
  ObjectsFile,
  Sale,
  SchoolsFile,
  SoldFile,
} from './formats.ts';
import type { Point, Spot } from './types.ts';
import { sums } from './county.ts';
import { S } from './tile-shape.ts';
// A metre there is s metres here, and what it counts from lies at x, y.
export interface Shift {
  s: number;
  x: number;
  y: number;
}
export function shiftOf(from: Point, to: Point): Shift {
  const a = sums(from),
    b = sums(to);
  return { s: b.k / a.k, x: (a.x - b.x) * b.k, y: (a.y - b.y) * b.k };
}
export const isSame = ({ s, x, y }: Shift) => s === 1 && x === 0 && y === 0;
export const put = (m: Shift, x: number, y: number): Point => [m.x + m.s * x, m.y + m.s * y];
// And the other way.
export const back = (m: Shift, x: number, y: number): Point => [(x - m.x) / m.s, (y - m.y) / m.s];
export const putSpot = (m: Shift, [x, y, a]: Spot): Spot => (a === undefined ? put(m, x, y) : [...put(m, x, y), a]);
// x, y, x, y, ... in whole metres.
export const pairs = (m: Shift, a: number[]) => a.map((v, i) => Math.round(i % 2 ? m.y + m.s * v : m.x + m.s * v));
// A first point and then steps, in units of which there are `of` in a metre. Each point is rounded, not each step, so nothing adds up.
export function steps(m: Shift, a: number[], of = 1) {
  const out: number[] = [];
  let x = 0,
    y = 0,
    px = 0,
    py = 0;
  for (let i = 0; i < a.length; i += 2) {
    x += a[i];
    y += a[i + 1];
    const u = Math.round((m.x + (m.s * x) / of) * of),
      v = Math.round((m.y + (m.s * y) / of) * of);
    out.push(u - px, v - py);
    px = u;
    py = v;
  }
  return out;
}
const spots = (m: Shift, all: Record<string, Spot>) =>
  Object.fromEntries(Object.entries(all).map(([k, p]) => [k, putSpot(m, p)]));
export const putFind = (m: Shift, d: FindFile): FindFile => ({
  places: spots(m, d.places),
  streets: spots(m, d.streets),
});
// Seven numbers a piece, of which the last four are its two ends. See formats.ts.
export const putHouses = (m: Shift, list: Houses[]): Houses[] =>
  list.map(([street, zip, n]) => [
    street,
    zip,
    n.map((v, i) => {
      if (i % 7 < 3) return v;
      return i % 7 === 3 || i % 7 === 5 ? m.x + m.s * v : m.y + m.s * v;
    }),
  ]);
export const putNear = (m: Shift, d: NearFile): NearFile => ({
  ...d,
  kinds: Object.fromEntries(
    Object.entries(d.kinds).map(([k, list]) => [
      k,
      list.map(([x, y, name, county, edge]) => [...put(m, x, y), name, county, edge && steps(m, edge)]),
    ]),
  ),
});
export const putSchools = (m: Shift, d: SchoolsFile): SchoolsFile => ({
  ...d,
  schools: d.schools.map(([x, y, ...rest]) => [...put(m, x, y), ...rest]),
});
const border = (m: Shift, [name, at, rings]: Border): Border => [
  name,
  put(m, at[0], at[1]),
  rings.map((r) => steps(m, r)),
];
export function putAround(m: Shift, { zips, prices, map }: AroundFile): AroundFile {
  return {
    zips: zips && Object.fromEntries(Object.entries(zips).map(([z, rings]) => [z, rings.map((r) => pairs(m, r))])),
    prices: prices && {
      ...prices,
      areas: prices.areas.map(([value, rent, rings]) => [value, rent, rings.map((r) => steps(m, r))]),
    },
    map: map && {
      ...map,
      counties: map.counties.map((b) => border(m, b)),
      cities: map.cities.map((b) => border(m, b)),
    },
  };
}
// Lists by square go into the squares of this page. A record starts with, or has after `skip` values, where it is in its square, in units
// of which there are `of` in a metre.
function resort<R>(m: Shift, squares: Record<string, R[]>, of: number, at: (r: R) => Point, to: (r: R, p: Point) => R) {
  const out: Record<string, R[]> = {};
  for (const [k, list] of Object.entries(squares)) {
    const [i, j] = k.split('_').map(Number);
    for (const r of list) {
      const [u, v] = at(r),
        [x, y] = put(m, i * S + u / of, j * S + v / of),
        a = Math.floor(x / S),
        b = Math.floor(y / S);
      (out[`${a}_${b}`] ??= []).push(to(r, [Math.round((x - a * S) * of), Math.round((y - b * S) * of)]));
    }
  }
  return out;
}
export const putSold = (m: Shift, d: SoldFile): SoldFile => ({
  ...d,
  squares:
    d.squares &&
    resort(
      m,
      d.squares,
      1,
      (s) => [s[0], s[1]],
      ([, , ...rest], p): Sale => [...p, ...rest],
    ),
});
export const putObjects = (m: Shift, d: ObjectsFile): ObjectsFile => ({
  ...d,
  squares: resort(
    m,
    d.squares,
    10,
    (r) => [r[1], r[2]],
    ([type, , , ...rest], p) => [type, ...p, ...rest],
  ),
});
