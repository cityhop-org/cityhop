// The county the rider is in. It starts as the one in the address and changes when they ride over a county line, see lines.ts. All metres
// on the page go on counting from the first one. Small, because every start needs it.
import type { AroundFile, FindFile, Houses, NearFile, ObjectsFile, SchoolsFile, SoldFile, Square } from './formats.ts';
import type { Texture } from '../vendor/three.module.min.js';
import type { Point, Spot } from './types.ts';
import { county, town } from './town.ts';
// Puts what a county's files say into the metres of this page. Those of the first county stay as they are.
export interface Mover {
  spot: (code: string, p: Spot) => Spot;
  find: (code: string, d: FindFile) => FindFile;
  houses: (code: string, d: Houses[]) => Houses[];
  near: (code: string, d: NearFile) => NearFile;
  schools: (code: string, d: SchoolsFile) => SchoolsFile;
  around: (code: string, d: AroundFile) => AroundFile;
  sold: (code: string, d: SoldFile) => SoldFile;
  objects: (code: string, d: ObjectsFile) => ObjectsFile;
}
// What lines.ts does for the rest once it is loaded, which is when a county line comes near.
export interface Beyond {
  move: Mover;
  codes: () => string[]; // the counties that are here, the first one first
  at: (x: number, y: number) => string | null; // which of them a spot is in
  of: (k: string) => string; // the counties a square is made of, with commas
  square: (k: string) => Promise<[Square, Texture]>;
  forget: (k: string) => void;
  end: (x: number, y: number) => boolean; // the rider got to where no square is. True when one is still to come
}
// name: of that county, once the page has to say it. ended: the rider got to where the map ends before lines.ts was here.
export const now: { county: string | null; name: string; beyond: Beyond | null; ended: boolean } = {
  county,
  name: '',
  beyond: null,
  ended: false,
};
// The rider got to where no square is. Whether one is still to come, so that they need not stop.
export function toCome(x: number, y: number) {
  if (now.beyond) return now.beyond.end(x, y);
  now.ended = true;
  return false;
}
// '' in a town of its own.
export const countyAt = (x: number, y: number) => now.beyond?.at(x, y) ?? now.county ?? '';
// Their codes. '' is a town of its own, such as New York.
export const counties = (): string[] => now.beyond?.codes() ?? [county ?? ''];
// What an address of this page calls the place the rider is in.
export const placeNow = () => now.county ?? town;
const entered: (() => void)[] = [],
  joined: (() => void)[] = [];
// f is called each time the rider has come into another county.
export const onEnter = (f: () => void) => {
  entered.push(f);
};
// f is called each time a county next door has come or gone.
export const onJoin = (f: () => void) => {
  joined.push(f);
};
export function enter(code: string, name: string) {
  now.county = code || null;
  now.name = name;
  for (const f of entered) f();
}
export const join = () => {
  for (const f of joined) f();
};
// How far a spot is from a shape, in metres. 0 inside it.
export function awayFrom(rings: Point[][], x: number, y: number) {
  let far = Infinity,
    hit = false;
  for (const P of rings)
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [a, b] = P[i],
        [c, d] = P[j];
      if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
      far = Math.min(far, offLine(a, b, c - a, d - b, x, y));
    }
  return { far: hit ? 0 : far, edge: far };
}
function offLine(a: number, b: number, dx: number, dy: number, x: number, y: number) {
  const f = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a + dx * f - x, b + dy * f - y);
}
// A first point and then steps, in whole metres, as the points themselves.
export const unpack = (a: number[]) => {
  const p: Point[] = [];
  let x = 0,
    y = 0;
  for (let i = 0; i < a.length; i += 2) {
    x += a[i];
    y += a[i + 1];
    p.push([x, y]);
  }
  return p;
};
export const R = 6378137,
  rad = Math.PI / 180;
// Where a map counts its metres from, on the one map all of them are cut from, and how much that one stretches there.
export const sums = ([la, lo]: Point) => ({
  k: Math.cos(la * rad),
  x: R * lo * rad,
  y: R * Math.asinh(Math.tan(la * rad)),
});
