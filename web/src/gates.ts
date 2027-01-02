// Gates and bollards near the rider, from pipeline/gates.py. Where they are, which way they face and how wide they are is on the map. What they
// look like is mostly a guess: nearly all are only called "gate". They open by themselves for riders and for cars, so nobody has to stop.
// Loaded after the first picture, and only where a county has any. All are drawn from a few small parts, each many times.
import type { ObjectsFile } from './formats.ts';
import type { Rider } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { Kit, rgb } from './buildings/kit.ts';
import { K, mBuild } from './materials.ts';
import { at } from './world.ts';
const S = 512,
  STEP = 12,
  SAME = 1.5; // metres: two counties have the gates on their line both
export const REACH = 230,
  HIGH = 180, // metres, and the height from which none is drawn
  MOST = 80,
  OPENS = 1.1, // seconds
  EARLY = 1.6, // seconds before the rider is there, at their speed
  ROOM = 15,
  CLEAR = 6, // this close to a rider it is open, however fast they came
  CARS = 24; // metres
// Something that wants through.
export interface Mover {
  x: number;
  y: number;
}
// A car, and the way it drives, clockwise from north.
export interface Car extends Mover {
  a: number;
}
export interface Gate extends Mover {
  kind: string;
  a: number; // the way through it, clockwise from north
  w: number; // the opening, in metres
  open: number; // 0 to 1
  side: number; // which way the leaves swing: away from who comes
  z: number | null; // the ground
}
const PARTS = ['pillar', 'post', 'bars', 'tube', 'arm', 'motor', 'bollard', 'rail'] as const;
type Part = (typeof PARTS)[number];
const IRON = rgb('#22262a'),
  STEEL = rgb('#8b9297'),
  BRICK = rgb('#8a5442'),
  CAP = rgb('#d8d2c4'),
  WHITE = rgb('#eeeeea'),
  RED = rgb('#b52a22'),
  YELLOW = rgb('#d3a62c');
// Each part at 0, 0 on the ground. x runs across the way, y along it. Leaves are made of pieces a metre long, tubes of two metres, so that
// stretching one to fit hardly shows.
const DRAW: Record<Part, (k: Kit) => void> = {
  pillar(k) {
    k.ink(BRICK, K.BRICK);
    k.box(-0.3, 0.3, -0.3, 0.3, -0.6, 2.05);
    k.ink(CAP, K.STUCCO);
    k.box(-0.37, 0.37, -0.37, 0.37, 2.05, 2.19, true);
  },
  post(k) {
    k.ink(STEEL);
    k.box(-0.06, 0.06, -0.06, 0.06, -0.6, 1.4);
  },
  bars(k) {
    k.ink(IRON);
    for (const h of [0.22, 1.62]) k.box(0, 1, -0.025, 0.025, h, h + 0.06, true);
    for (let i = 0; i < 8; i++) k.box(i / 8 + 0.05, i / 8 + 0.075, -0.012, 0.012, 0.12, 1.84);
  },
  tube(k) {
    k.ink(STEEL);
    for (const h of [0.3, 0.55, 0.8, 1.1]) k.box(0, 2, -0.022, 0.022, h, h + 0.045, true);
    for (const x of [0, 1.95]) k.box(x, x + 0.05, -0.025, 0.025, 0.3, 1.145);
    k.quad([0.05, 0.03, 0.3], [0.12, 0.03, 0.3], [1.95, 0.03, 1.1], [1.88, 0.03, 1.1]);
    k.quad([0.12, -0.03, 0.3], [0.05, -0.03, 0.3], [1.88, -0.03, 1.1], [1.95, -0.03, 1.1]);
  },
  // Its own height is 0: it turns about its end.
  arm(k) {
    k.ink(WHITE);
    k.box(0, 0.5, -0.03, 0.03, -0.055, 0.055, true);
    k.ink(RED);
    k.box(0.5, 1, -0.03, 0.03, -0.055, 0.055, true);
  },
  motor(k) {
    k.ink(YELLOW);
    k.box(-0.18, 0.18, -0.16, 0.16, -0.5, 1.08);
    k.ink(IRON);
    k.box(-0.2, 0.2, -0.18, 0.18, 1.08, 1.14);
  },
  bollard(k) {
    const ring = (r: number, h: number, i: number): [number, number, number] => [
        Math.cos((i / 8) * 6.2832) * r,
        Math.sin((i / 8) * 6.2832) * r,
        h,
      ],
      tube = (h0: number, h1: number, r = 0.085) => {
        for (let i = 0; i < 8; i++) k.quad(ring(r, h0, i), ring(r, h0, i + 1), ring(r, h1, i + 1), ring(r, h1, i));
      };
    k.ink(IRON);
    tube(-0.5, 0.7);
    tube(0.82, 0.92);
    for (let i = 0; i < 8; i++) k.tri(ring(0.085, 0.92, i), ring(0.085, 0.92, i + 1), [0, 0, 0.95]);
    k.ink(WHITE);
    tube(0.7, 0.82, 0.088);
  },
  rail(k) {
    k.ink(STEEL);
    k.box(0, 1, -0.04, 0.04, -0.1, 0.06);
  },
};
export function part(name: Part) {
  const k = new Kit(256);
  k.frame(0, 0, 0, 1, 0);
  DRAW[name](k);
  return k.geometry() ?? new T.BufferGeometry();
}
// One part of a gate: where it stands across and along the way, how far it is turned to the left and tilted up, where along that it begins, its
// length over the one it was drawn with, and its height over that.
type Put = (
  part: Part,
  x: number,
  y: number,
  o?: { turn?: number; tilt?: number; from?: number; long?: number; tall?: number; up?: number },
) => void;
const SWING = 1.45, // radians, a little less than a right angle
  WIDE = 5.5; // metres: a street rather than a driveway
// A leaf from a hinge at x, to the right when way is 1 and to the left when -1.
interface Leaf {
  x: number;
  y?: number;
  way?: number;
  length: number;
  swing?: number;
  tall?: number;
}
function leaf(put: Put, name: 'bars' | 'tube', { x, y = 0, way = 1, length, swing = 0, tall }: Leaf) {
  const own = name === 'tube' ? 2 : 1,
    n = Math.max(1, Math.round(length / own)),
    each = length / n;
  for (let i = 0; i < n; i++)
    put(name, x, y, { turn: way > 0 ? swing : Math.PI - swing, from: i * each, long: each / own, tall });
}
const ends = (put: Put, name: Part, x: number, tall = 1) => {
  put(name, -x, 0, { tall });
  put(name, x, 0, { tall });
};
// How a gate stands: the opening and half of it in metres, how far it is open from 0 to 1, and how far its leaves are turned for that.
interface Stand {
  w: number;
  half: number;
  open: number;
  swing: number;
  side: number;
}
const KINDS: Record<string, ((put: Put, s: Stand) => void) | undefined> = {
  // Those in a street sink into the ground for who drives there.
  bollard(put, { w, half, open }) {
    const n = Math.max(1, Math.round(w / 1.5) - 1);
    for (let i = 1; i <= n; i++) put('bollard', (i * w) / (n + 1) - half, 0, { up: w > WIDE ? -open : 0 });
  },
  lift(put, { w, half, open }) {
    const two = w > 6.5,
      long = two ? half + 0.05 : w + 0.1,
      n = Math.max(1, Math.round(long)),
      ways = two ? [1, -1] : [1];
    for (const way of ways) {
      put('motor', -way * (half + 0.3), 0);
      for (let i = 0; i < n; i++)
        put('arm', -way * (half + 0.15), 0, {
          turn: way > 0 ? 0 : Math.PI,
          tilt: open * SWING,
          from: (i * long) / n,
          long: long / n,
          up: 0.94,
        });
    }
    if (!two) put('post', half + 0.2, 0, { tall: 0.62 });
  },
  sliding(put, { w, half, open, side }) {
    const n = Math.round(w * 2);
    ends(put, 'post', half + 0.15, 1.35);
    for (let i = 0; i < n; i++) put('rail', i - half - (side > 0 ? 0 : w), 0.2);
    leaf(put, 'bars', { x: -half + open * w * side, y: 0.2, length: w + 0.1 });
  },
  foot(put, { w, half, swing }) {
    ends(put, 'post', half + 0.07, 0.85);
    leaf(put, 'bars', { x: -half, length: w, swing, tall: 0.62 });
  },
  swing(put, { w, half, swing }) {
    ends(put, 'post', half + 0.12);
    leaf(put, 'tube', { x: -half, length: w, swing });
  },
  // The map only says "gate": iron leaves between brick posts across a street, steel tubes across a driveway.
  gate(put, { w, half, swing }) {
    const street = w > WIDE;
    ends(put, street ? 'pillar' : 'post', half + (street ? 0.35 : 0.1));
    for (const way of [1, -1]) leaf(put, street ? 'bars' : 'tube', { x: -way * half, way, length: half - 0.04, swing });
  },
};
// Everything a gate is made of, at how far it is open now.
export function pose({ kind, w, open, side }: Pick<Gate, 'kind' | 'w' | 'open' | 'side'>, put: Put) {
  const ease = open * open * (3 - 2 * open);
  (KINDS[kind] ?? KINDS.gate)?.(put, { w, half: w / 2, open: ease, swing: ease * SWING * side, side });
}
// The gates around a spot, the nearest first when there are too many. was: those that are there already, which stay as open as they are.
export function near(
  { types, squares }: Pick<ObjectsFile, 'types' | 'squares'>,
  x: number,
  y: number,
  was: Gate[] = [],
) {
  const found: [away: number, gate: Gate][] = [],
    i0 = Math.floor(x / S),
    j0 = Math.floor(y / S);
  for (let i = i0 - 1; i <= i0 + 1; i++)
    for (let j = j0 - 1; j <= j0 + 1; j++) {
      const k = `${i}_${j}`;
      for (const [type, a, b, heading, width] of Object.hasOwn(squares, k) ? squares[k] : []) {
        const X = i * S + a / 10,
          Y = j * S + b / 10,
          d = Math.hypot(X - x, Y - y),
          here = (g: Gate) => Math.hypot(g.x - X, g.y - Y) < SAME;
        if (d > REACH || found.some(([, g]) => here(g))) continue;
        const gate: Gate = {
          x: X,
          y: Y,
          kind: types[type],
          a: (heading * Math.PI) / 180,
          w: width / 10,
          open: 0,
          side: 1,
          z: null,
        };
        found.push([d, was.find(here) ?? gate]);
      }
    }
  return found
    .sort((a, b) => a[0] - b[0])
    .slice(0, MOST)
    .map(([, g]) => g);
}
// Whether a car is on its way through, and not just passing on the street that a driveway leads to.
const through = (g: Gate, c: Car) =>
  Math.abs(c.x - g.x) < CARS &&
  Math.abs(c.y - g.y) < CARS &&
  Math.abs((c.x - g.x) * Math.cos(g.a) - (c.y - g.y) * Math.sin(g.a)) < g.w / 2 + 2 &&
  Math.abs(Math.cos(c.a - g.a)) > 0.7;
// Opens and closes them. True when one moved. me: with their speed, and their height above the ground.
export function work(all: Gate[], dt: number, me: Pick<Rider, 'x' | 'y' | 'v' | 'z'>, cars: Iterable<Car>) {
  const fast = Math.abs(me.v),
    reach = ROOM + fast * EARLY,
    low = me.z < 12;
  let moved = false;
  for (const g of all) {
    const far = low ? Math.max(Math.abs(me.x - g.x), Math.abs(me.y - g.y)) : Infinity;
    let who: Mover | null = far < reach ? me : null;
    if (!who) for (const c of cars) if (through(g, c)) who = c;
    if (who ? g.open === 1 : g.open === 0) continue;
    if (who && !g.open && g.kind !== 'sliding')
      g.side = (g.x - who.x) * Math.sin(g.a) + (g.y - who.y) * Math.cos(g.a) < 0 ? -1 : 1;
    // Left is positive, so a leaf with its hinge on the left swings ahead when it turns left.
    // Who speeds up on the way is there sooner than the time it takes, so it also opens with every metre they come closer.
    const least = who === me ? 1 - (far - CLEAR) / (reach - CLEAR) : 0;
    g.open = Math.max(0, Math.min(1, Math.max(least, g.open + (who ? dt : -dt / 2) / OPENS)));
    moved = true;
  }
  return moved;
}
// Those that are drawn now, for the X-ray view to count.
export const shown: { all: Gate[] } = { all: [] };
export function gateways(scene: T.Scene) {
  const group = new T.Group(),
    sets = new Map<Part, T.InstancedMesh>(),
    M = new T.Matrix4(),
    A = new T.Matrix4(),
    E = new T.Euler(0, 0, 0, 'YZX');
  group.name = 'mapped gates';
  scene.add(group);
  let data: Pick<ObjectsFile, 'types' | 'squares'> | null = null,
    all: Gate[] = [],
    px = 1e9,
    py = 1e9,
    high = false,
    missing = false;
  // A set with room for n of a part. A larger one takes its place when there are more.
  const roomFor = (name: Part, n: number) => {
    const old = sets.get(name);
    if (old && old.instanceMatrix.count > n) return old;
    const o = new T.InstancedMesh(old?.geometry ?? part(name), mBuild, Math.max(64, n * 2));
    if (old) {
      o.instanceMatrix.array.set(old.instanceMatrix.array);
      old.removeFromParent();
      old.dispose();
    }
    o.name = `mapped ${name === 'bollard' ? name : 'gate'}`;
    o.frustumCulled = false;
    group.add(o);
    sets.set(name, o);
    return o;
  };
  const count: Record<Part, number> = { pillar: 0, post: 0, bars: 0, tube: 0, arm: 0, motor: 0, bollard: 0, rail: 0 };
  const draw = () => {
    for (const k of PARTS) count[k] = 0;
    for (const g of all) {
      const { z } = g;
      if (z === null) continue;
      pose(g, (name, x, y, { turn = 0, tilt = 0, from = 0, long = 1, tall = 1, up = 0 } = {}) => {
        const n = count[name]++;
        // Across the way is to the right of it. The world has x east, height up and z south.
        M.makeRotationY(-g.a).setPosition(
          g.x + x * Math.cos(g.a) + y * Math.sin(g.a),
          z + up,
          -(g.y - x * Math.sin(g.a) + y * Math.cos(g.a)),
        );
        M.multiply(A.makeRotationFromEuler(E.set(0, turn, tilt)))
          .multiply(A.makeTranslation(from, 0, 0))
          .multiply(A.makeScale(long, tall, 1))
          .toArray(roomFor(name, n).instanceMatrix.array, n * 16);
      });
    }
    for (const [name, o] of sets) {
      o.count = count[name];
      o.visible = o.count > 0;
      o.instanceMatrix.needsUpdate = true;
    }
  };
  return {
    // Another list, or none while they are switched off.
    show(d: Pick<ObjectsFile, 'types' | 'squares'> | null) {
      data = d;
      if (!d) all = [];
      px = 1e9;
      group.visible = !!d;
    },
    get all() {
      return all;
    },
    // A few times a second: which ones are near.
    look(me: Pick<Rider, 'x' | 'y' | 'z'>) {
      high = me.z > HIGH;
      group.visible = !!data && !high;
      shown.all = group.visible ? all : [];
      if (!data || high || (!missing && Math.hypot(me.x - px, me.y - py) < STEP)) return;
      px = me.x;
      py = me.y;
      all = near(data, px, py, all);
      shown.all = all;
      missing = false;
      for (const g of all) {
        const z = at(g.x, g.y);
        g.z = z === null ? null : z + 0.14; // as high as the street lies
        if (z === null) missing = true;
      }
      draw();
    },
    // Each frame.
    step(dt: number, me: Pick<Rider, 'x' | 'y' | 'v' | 'z'>, cars: Iterable<Car>) {
      if (group.visible && all.length && work(all, dt, me, cars)) draw();
    },
  };
}
