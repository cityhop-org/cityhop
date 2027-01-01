// The house someone looked up: a warm glow around it and its address on a pin. House numbers come from the ends of each piece of
// street, so the spot is right to within a few houses, and the pin says so.
import type * as T from '../vendor/three.module.min.js';
import type { Pin, Point, Spot, Tile } from './types.ts';
import { tiles } from './world.ts';
import { hgt } from './tile-mesh.ts';
import { glow, nearestBuilding } from './sold-homes.ts';
import { mHere } from './materials.ts';
const S = 512,
  FRONT = 14; // metres from the middle of the street to where a house usually starts
let target: {
  title: string;
  x: number;
  y: number;
  mesh: T.Mesh | null;
  home: { n: number; P: Point[]; x: number; y: number; top: number } | null;
  tile?: Tile;
  pin?: Pin;
} | null = null;
// at: [x, y, heading], on the street and turned towards the house. Without a heading nothing says where the house is, so no pin shows.
export function aim(title: string | null, at?: Spot) {
  clear();
  target = null;
  if (!title || !at) return;
  const [x, y, heading = NaN] = at;
  target = {
    title: title.slice(0, 80),
    x: x + Math.sin(heading) * FRONT,
    y: y + Math.cos(heading) * FRONT,
    mesh: null,
    home: null,
  };
}
function clear() {
  if (target?.mesh) {
    target.mesh.removeFromParent();
    target.mesh.geometry.dispose();
  }
}
// The building that was looked up, once it is there: {t, n, title}.
export const lookedUp = () =>
  target?.home && target.tile && tiles.get(`${target.tile.i}_${target.tile.j}`) === target.tile
    ? { t: target.tile, n: target.home.n, title: target.title }
    : null;
// Called now and then: finds the building once its square is there. Returns the pin in the form listings.ts draws.
export function targetNear(me: { x: number; y: number }): { o: Pin; far: number }[] {
  if (!target) return [];
  const t = tiles.get(`${Math.floor(target.x / S)}_${Math.floor(target.y / S)}`);
  if (!t?.g || !t.outlines || !t.H) return [];
  const land = { H: t.H },
    x = target.x - t.i * S,
    y = target.y - t.j * S;
  if (target.tile !== t) {
    target.tile = t;
    const n = nearestBuilding([x, y], t.outlines),
      ground = (a: number, b: number) => hgt(land, a, b);
    target.mesh = null;
    target.home = null;
    const P = t.outlines[n],
      entry = t.entries?.[n];
    if (n >= 0 && P && entry) {
      const high = entry[0] / 10;
      target.home = {
        n,
        P,
        x: P.reduce((s, p) => s + p[0], 0) / P.length,
        y: P.reduce((s, p) => s + p[1], 0) / P.length,
        top: Math.max(...P.map((p) => ground(...p))) + high,
      };
      target.mesh = glow([{ P, high, strength: 1 }], ground, mHere) ?? null;
      if (target.mesh) t.g.add(target.mesh);
    }
  }
  const h = target.home || { x, y, top: hgt(land, x, y) + 6 },
    X = t.i * S + h.x,
    Y = t.j * S + h.y;
  target.pin ??= {
    d: { kind: 'here', text: `${target.title}. House numbers are right to within a few houses` },
    price: target.title,
    more: 'about here',
  };
  target.pin.d.x = X;
  target.pin.d.y = Y;
  target.pin.z = Math.min(h.top + 2, hgt(land, x, y) + 16); // a pin on the roof of a tower would be out of sight
  return [{ o: target.pin, far: Math.hypot(X - me.x, Y - me.y) }];
}
