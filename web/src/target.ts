// The house someone looked up: a warm glow around it and its address on a pin. Where a county publishes its addresses the spot is exact, and
// it lies in the house. Elsewhere house numbers come from the ends of each piece of street, so it is right to within a few houses, and the
// pin says so.
import type * as T from '../vendor/three.module.min.js';
import type { Pin, Point, Rider, Spot, Tile } from './types.ts';
import { tiles, world } from './world.ts';
import { hgt } from './tile-mesh.ts';
import { fit, parse, streetKey } from './addresses.ts';
import { inside } from './buildings/footprint.ts';
import { glow, nearestBuilding } from './sold-homes.ts';
import { mHere } from './materials.ts';
const S = 512,
  FRONT = 14, // metres from the middle of the street to where a house usually starts
  ASTRIDE = 60, // a building this close to the edge of a square can belong to the next one
  ROUND = 120, // the squares this close have to stand before we look for the street
  OWN = 80, // the street in the address wins from a closer one up to here
  LEFT = 40; // whoever is farther from the house than this has ridden on
let target: {
  title: string;
  x: number;
  y: number;
  exact: boolean;
  by: string; // who published the exact spot, '' while that is not known
  settled: boolean;
  mesh: T.Mesh | null;
  home: { n: number; P: Point[]; x: number; y: number; top: number } | null;
  from: Tile[]; // the squares the building was looked for in
  tile?: Tile; // the one it is in
  pin?: Pin;
} | null = null;
// at: [x, y, heading], on the street and turned towards the house. Without a heading nothing says where the house is, so no pin shows.
// exact: at is the house itself. settle() then brings the rider to the street.
export function aim(title: string | null, at?: Spot, exact = false) {
  clear();
  target = null;
  if (!title || !at) return;
  const [x, y, heading = NaN] = at;
  target = {
    title: title.slice(0, 80),
    x: exact ? x : x + Math.sin(heading) * FRONT,
    y: exact ? y : y + Math.cos(heading) * FRONT,
    exact,
    by: '',
    settled: !exact,
    mesh: null,
    home: null,
    from: [],
  };
}
// Who published the exact spot. null: nobody we know of, so it is not called exact any more.
export function vouch(name: string | null) {
  if (!target?.exact) return;
  target.exact = name !== null;
  target.by = name ?? '';
  target.pin = undefined;
}
function clear() {
  if (target?.mesh) {
    target.mesh.removeFromParent();
    target.mesh.geometry.dispose();
    target.mesh = null;
  }
}
// The building that was looked up, once it is there: {t, n, title, by}.
export const lookedUp = () =>
  target?.home && target.tile && tiles.get(`${target.tile.i}_${target.tile.j}`) === target.tile
    ? { t: target.tile, n: target.home.n, title: target.title, by: target.by }
    : null;
// The squares within `far` of a spot: those that stand, and whether that is all of them.
function around(x: number, y: number, far: number) {
  const stand: Tile[] = [];
  let all = true;
  for (let i = Math.floor((x - far) / S); i <= Math.floor((x + far) / S); i++)
    for (let j = Math.floor((y - far) / S); j <= Math.floor((y + far) / S); j++) {
      const t = tiles.get(`${i}_${j}`);
      if (t?.g) stand.push(t);
      else if (t || world.idx?.set.has(`${i}_${j}`)) all = false;
    }
  return { stand, all };
}
interface Beside {
  far: number;
  at: Point;
}
// The closest point of a path to x, y, all in the metres of square t, if it is closer than what we had.
function nearer(best: Beside | null, t: Tile, path: Point[], x: number, y: number): Beside | null {
  let out = best;
  const u = x - t.i * S,
    v = y - t.j * S;
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, b] = path[i],
      dx = path[i + 1][0] - a,
      dy = path[i + 1][1] - b,
      share = Math.max(0, Math.min(1, ((u - a) * dx + (v - b) * dy) / (dx * dx + dy * dy || 1))),
      far = Math.hypot(a + dx * share - u, b + dy * share - v);
    if (!out || far < out.far) out = { far, at: [a + dx * share + t.i * S, b + dy * share + t.j * S] };
  }
  return out;
}
// Where to stand to see a house: on its own street when that is close, else on the nearest one with a name, else on any road.
export function streetBeside(list: Tile[], x: number, y: number, title: string): Spot | null {
  const street = parse(title)?.street ?? '';
  let own: Beside | null = null,
    named: Beside | null = null,
    any: Beside | null = null;
  for (const t of list) {
    for (const [name, path] of t.roads ?? []) {
      named = nearer(named, t, path, x, y);
      if (fit(street, streetKey(name))) own = nearer(own, t, path, x, y);
    }
    for (const [path] of t.lines ?? []) any = nearer(any, t, path, x, y);
  }
  const best = own && own.far <= OWN ? own : (named ?? any);
  return best && [...best.at, Math.atan2(x - best.at[0], y - best.at[1])];
}
// An exact spot is in the house. Once the squares around it stand, the rider goes to the street in front and looks at it. At the start
// that is before the first picture.
export function settle(me: Rider) {
  if (!target || target.settled) return;
  const { x, y } = target,
    { stand, all } = around(x, y, ROUND);
  if (Math.hypot(me.x - x, me.y - y) > LEFT) target.settled = true;
  if (target.settled || !all || !stand.length) return;
  target.settled = true;
  const spot = streetBeside(stand, x, y, target.title) ?? streetBeside([...tiles.values()], x, y, target.title);
  if (spot) Object.assign(me, { x: spot[0], y: spot[1], a: spot[2], v: 0, h: null });
}
// The building at the spot: for an exact one that it stands in, else the closest.
function building(x: number, y: number, exact: boolean, own: Tile, near: Tile[]) {
  if (exact)
    for (const t of near) {
      const n = t.outlines?.findIndex((P) => P && inside(P, x - t.i * S, y - t.j * S)) ?? -1;
      if (n >= 0) return { t, n };
    }
  return { t: own, n: nearestBuilding([x - own.i * S, y - own.j * S], own.outlines ?? []) };
}
function light(goal: NonNullable<typeof target>, own: Tile, near: Tile[]) {
  clear();
  const { t, n } = building(goal.x, goal.y, goal.exact, own, near),
    P = t.outlines?.[n],
    entry = t.entries?.[n];
  goal.tile = t;
  goal.home = null;
  if (!P || !entry || !t.H) return;
  const land = { H: t.H },
    ground = (a: number, b: number) => hgt(land, a, b),
    high = entry[0] / 10;
  goal.home = {
    n,
    P,
    x: P.reduce((s, p) => s + p[0], 0) / P.length,
    y: P.reduce((s, p) => s + p[1], 0) / P.length,
    top: Math.max(...P.map((p) => ground(...p))) + high,
  };
  goal.mesh = glow([{ P, high, strength: 1 }], ground, mHere) ?? null;
  if (goal.mesh) t.g?.add(goal.mesh);
}
// Where its pin stands, and what it says.
function pinned(goal: NonNullable<typeof target>, own: Tile, H: Float32Array) {
  const { home, tile = own, exact, by, title } = goal,
    ground = hgt({ H }, goal.x - own.i * S, goal.y - own.j * S);
  goal.pin ??= {
    d: {
      kind: 'here',
      text: exact
        ? `${title}. The exact spot${by && `, from ${by}`}`
        : `${title}. House numbers are right to within a few houses`,
    },
    price: title,
    more: exact ? 'exact' : 'about here',
  };
  goal.pin.d.x = home ? tile.i * S + home.x : goal.x;
  goal.pin.d.y = home ? tile.j * S + home.y : goal.y;
  goal.pin.z = Math.min((home?.top ?? ground + 6) + 2, ground + 16); // a pin on the roof of a tower would be out of sight
  return goal.pin;
}
// Called now and then: finds the building once its square is there. Returns the pin in the form listings.ts draws.
export function targetNear(me: { x: number; y: number }): { o: Pin; far: number }[] {
  if (!target) return [];
  const own = tiles.get(`${Math.floor(target.x / S)}_${Math.floor(target.y / S)}`);
  if (!own?.g || !own.outlines || !own.H) return [];
  const near = target.exact ? around(target.x, target.y, ASTRIDE).stand : [own],
    { from } = target;
  if (near.length !== from.length || near.some((t, i) => t !== from[i])) {
    target.from = near;
    light(target, own, near);
  }
  const o = pinned(target, own, own.H),
    { x = target.x, y = target.y } = o.d;
  return [{ o, far: Math.hypot(x - me.x, y - me.y) }];
}
