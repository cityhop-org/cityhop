// Draws the planting and small things close to the rider that planting.ts placed, and the soft shade where walls meet the ground.
// Loaded after the first picture. The switches are in sources.ts: plants for what stands there, surfaces for the shade.
import type { Line } from './formats.ts';
import { onJoin } from './county.ts';
import type { Plant } from './planting.ts';
import type { Objects } from './street-objects.ts';
import type { Ground, Point, Rider, Tile, Vec3 } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { S as SIZE, hgt } from './tile-mesh.ts';
import { row } from './buildings/townhouse.ts';
import { PLANTS } from './planting.ts';
import { K, mBuild, mLeaf, mTree, shared } from './materials.ts';
import { Kit, rgb } from './buildings/kit.ts';
import { nearTree, farTree } from './buildings/trees.ts';
import { extra } from './buildings/region.ts';
import { on, onSource } from './sources.ts';
import { model as street, near as found, paint as signs } from './street-objects.ts';

// Trees have a second, simpler model for further away.
type Kind = Plant | 'bloomFar' | 'pineFar' | 'palmFar';
const FAR: Partial<Record<Plant, Kind>> = { bloom: 'bloomFar', pine: 'pineFar', palm: 'palmFar' },
  isCar = (kind: Kind) => kind === 'sedan' || kind === 'suv',
  corners = (shape: Line) => {
    const { L, F, world } = row(shape);
    return [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => world((a * L) / 2, b * F));
  };
// How far each kind is drawn in metres, and the most of each at once.
export const KINDS: Record<Kind, [reach: number, most: number]> = {
  bed: [85, 700],
  hedge: [110, 600],
  shrub: [75, 400],
  island: [170, 120],
  lamp: [170, 120],
  sedan: [150, 160],
  suv: [150, 160],
  bloom: [75, 50],
  bloomFar: [260, 260],
  pine: [85, 60],
  pineFar: [330, 500],
  streetlight: [260, 120],
  stopsign: [130, 60],
  palm: [90, 80],
  palmFar: [420, 500],
  blockwall: [420, 3500],
};
const ALL: Kind[] = [
  'bed',
  'hedge',
  'shrub',
  'island',
  'lamp',
  'sedan',
  'suv',
  'bloom',
  'bloomFar',
  'pine',
  'pineFar',
  'streetlight',
  'stopsign',
  'palm',
  'palmFar',
  'blockwall',
];
const HIGH = 180,
  STEP = 10,
  SHADE = 110;
// Dark at the foot of the wall, clear again a bit under two metres out. Follows the ground. Returns {p, c} for one tile.
export function shade(outlines: (Point[] | null)[], ground: Ground) {
  const p: number[] = [],
    c: number[] = [],
    WIDE = 1.7,
    DARK = 0.5;
  for (const P of outlines) {
    if (!P || P.length < 3) continue;
    const turn =
      P.reduce((s, q, i) => {
        const r = P[(i + 1) % P.length];
        return s + q[0] * r[1] - r[0] * q[1];
      }, 0) > 0
        ? 1
        : -1;
    P.forEach((q, i) => {
      const r = P[(i + 1) % P.length],
        l = Math.hypot(r[0] - q[0], r[1] - q[1]);
      if (l < 0.3) return;
      const ux = (r[0] - q[0]) / l,
        uy = (r[1] - q[1]) / l,
        m = Math.ceil(l / 6),
        v = (s: number, d: number, a: number) => {
          const x = q[0] + ux * s + uy * d * turn,
            y = q[1] + uy * s - ux * d * turn;
          p.push(x, ground(x, y) + 0.17, -y);
          c.push(0, 0, 0, a);
        };
      for (let j = 0; j < m; j++) {
        const a = (j * l) / m,
          b = ((j + 1) * l) / m;
        v(a, 0, DARK);
        v(b, 0, DARK);
        v(b, WIDE, 0);
        v(a, 0, DARK);
        v(b, WIDE, 0);
        v(a, WIDE, 0);
      }
    });
  }
  return { p, c };
}

const GREEN = rgb('#4b6632'),
  SOIL = rgb('#6b4a35'),
  KERB = rgb('#c3beb2'),
  BLOCKS = rgb('#b9a288'),
  BLACK = rgb('#1d2023');
// The shapes and colours of traffic.ts.
interface Cars {
  PAINT: T.Color[];
  sedan?: () => T.BufferGeometry;
  suv?: () => T.BufferGeometry;
}
const HEDGE = { a: 0.62, b: 0.42, h: 0.82 };
// A ring of twelve corners round a planted island, a by b metres, with rounded ends.
const ring = (a: number, b: number, h: number) =>
  Array.from({ length: 12 }, (_, i): Vec3 => {
    const t = (i / 12) * 6.2832 + 0.26,
      c = Math.cos(t),
      s = Math.sin(t),
      q = (v: number) => Math.sign(v) * Math.abs(v) ** 0.45;
    return [q(c) * a, q(s) * b, h];
  });
// How each thing is drawn, standing on the ground at 0, x along the wall, y away from the street.
const DRAW: Record<string, ((k: Kit) => void) | undefined> = {
  bed(k) {
    k.ink(SOIL, K.MULCH);
    k.box(-0.62, 0.62, -0.72, 0.72, -0.4, 0.07);
  },
  hedge(k) {
    const { a, b, h } = HEDGE;
    k.ink(GREEN, K.LEAF);
    k.shade(0.62);
    k.quad([-a, -b, 0], [a, -b, 0], [a, -b + 0.05, h], [-a, -b + 0.05, h], 0, 0, 1.2, 0.8);
    k.quad([a, b, 0], [-a, b, 0], [-a, b - 0.05, h], [a, b - 0.05, h], 0, 0, 1.2, 0.8);
    k.quad([a, -b, 0], [a, b, 0], [a, b - 0.05, h], [a, -b + 0.05, h], 0, 0, 0.8, 0.8);
    k.quad([-a, b, 0], [-a, -b, 0], [-a, -b + 0.05, h], [-a, b - 0.05, h], 0, 0, 0.8, 0.8);
    k.shade(1.1);
    k.quad([-a, -b + 0.05, h], [a, -b + 0.05, h], [a, b - 0.05, h], [-a, b - 0.05, h], 0, 0, 1.2, 0.8);
  },
  shrub(k) {
    k.ink(GREEN, K.LEAF);
    k.ball(0, 0, 0.35, 0.55, 0.52, 0.5);
  },
  // x points away from the aisle
  island(k) {
    const A = ring(2.5, 1.22, -0.3),
      B = ring(2.48, 1.2, 0.16),
      C = ring(2.33, 1.05, 0.16),
      D = ring(2.33, 1.05, 0.1);
    k.ink(KERB, K.STUCCO);
    for (let i = 0; i < 12; i++) {
      const j = (i + 1) % 12;
      k.quad(A[i], A[j], B[j], B[i]);
      k.quad(B[i], B[j], C[j], C[i]);
    }
    k.ink(SOIL, K.MULCH);
    for (let i = 1; i < 11; i++)
      k.tri(D[0], D[i], D[i + 1], [D[0][0], D[0][1], D[i][0], D[i][1], D[i + 1][0], D[i + 1][1]]);
  },
  // One metre long, and stretched to fit.
  blockwall(k) {
    k.ink(BLOCKS, K.STUCCO);
    k.box(-0.5, 0.5, -0.1, 0.1, -0.5, 1.72);
    k.shade(0.9);
    k.box(-0.5, 0.5, -0.14, 0.14, 1.72, 1.8, true);
  },
  lamp(k) {
    k.ink(BLACK);
    k.box(-0.14, 0.14, -0.14, 0.14, -0.3, 0.5);
    k.box(-0.05, 0.05, -0.05, 0.05, 0.5, 3.3);
    k.box(-0.19, 0.19, -0.19, 0.19, 3.3, 3.38);
    k.box(-0.2, 0.2, -0.2, 0.2, 3.82, 3.9, true);
    k.box(-0.1, 0.1, -0.1, 0.1, 3.9, 4.02);
    k.ink(rgb('#fff0cc'), K.GLOW, 230);
    k.box(-0.14, 0.14, -0.14, 0.14, 3.38, 3.82);
  },
};
export function model(kind: string, cars: Partial<Cars> = {}): T.BufferGeometry {
  const real = kind === 'streetlight' ? street('light') : kind === 'stopsign' && street('stop');
  if (real) return real.geometry();
  if (kind === 'sedan' && cars.sedan) return cars.sedan();
  if (kind === 'suv' && cars.suv) return cars.suv();
  const k = new Kit(256);
  k.frame(0, 0, 0, 1, 0);
  DRAW[kind]?.(k);
  return k.geometry() ?? new T.BufferGeometry();
}
const none = () => new T.BufferGeometry();
const TREES: Partial<Record<Kind, () => [T.BufferGeometry, T.Material]>> = {
  bloom: () => [nearTree('bloom', 120, 0.4, 0.085), mLeaf],
  bloomFar: () => [farTree('bloom', 1), mTree],
  pine: () => [nearTree('pine', 110, 0.34, 0.05, 0.06), mLeaf],
  pineFar: () => [farTree('pine', 1, 0.06), mTree],
  palm: () => [extra.desert?.palms()[0] ?? none(), mLeaf],
  palmFar: () => [extra.desert?.palms()[1] ?? none(), mTree],
};
const BLOSSOM = ['#ffffff', '#ffe9f2', '#f5b8d2', '#e58bb4', '#ffffff'].map(rgb);

// An estimated street light or stop sign gives way to a real one this close, in metres, of any of these kinds.
const REAL: Partial<Record<Kind, [apart: number, kinds: string[]]>> = {
  streetlight: [45, ['light']],
  stopsign: [30, ['stop', 'signal', 'yield']],
};
const size = (kind: Kind, z: number): Vec3 => {
  if (kind.startsWith('pine')) return [3 + z * 1.5, 20 + z * 9, 3 + z * 1.5];
  if (kind.startsWith('palm')) return [1.9 + z * 0.6, 6.5 + z * 8, 1.9 + z * 0.6];
  if (kind === 'blockwall') return [z + 0.1, 1, 1];
  if (kind.startsWith('bloom')) return [1.7 + z * 0.9, 4.2 + z * 2, 1.7 + z * 0.9];
  return kind === 'hedge' ? [1, z, 1] : [z, z, z];
};
// How high above the ground each kind is put: trees a little into it.
const lift = (kind: Kind) => {
  if (isCar(kind)) return 0.1;
  return kind in TREES ? -0.45 : 0.02;
};
// The colour that the one of the model is multiplied with. r, 0 to 1, tells one plant or car from the next.
function paintIn(tint: T.Color, kind: Kind, r: number, cars: T.Color[]) {
  switch (kind) {
    case 'bloom':
    case 'bloomFar':
      return tint.copy(BLOSSOM[(r * 5) | 0]).multiplyScalar(kind === 'bloom' ? 2.8 : 1.5);
    case 'sedan':
    case 'suv':
      return tint.copy(cars[(r * cars.length) | 0]);
    case 'hedge':
    case 'shrub':
      return tint.setRGB(0.8 + r * 0.5, 0.85 + r * 0.3, 0.8);
    case 'blockwall':
      return tint.setRGB(0.88 + r * 0.24, 0.86 + r * 0.2, 0.84 + r * 0.14);
    case 'pine':
    case 'pineFar':
      return tint.setRGB(0.8 + r * 0.4, 0.85 + r * 0.25, 0.8);
    default:
      return tint.setRGB(1, 1, 1);
  }
}
// How far a rider is from a square.
const gap = (t: Tile, x: number, y: number) =>
  Math.hypot(Math.max(0, t.i * SIZE - x, x - (t.i + 1) * SIZE), Math.max(0, t.j * SIZE - y, y - (t.j + 1) * SIZE));
// Whether one of the real things around stands so close to x, y in square t that an estimated one gives way.
const taken = (kind: Kind, there: ReturnType<typeof found>, t: Tile, x: number, y: number) => {
  const real = REAL[kind];
  return !!real?.[1].some((k) =>
    there[k]?.some((r) => Math.hypot(r[0] - t.i * SIZE - x, r[1] - t.j * SIZE - y) < real[0]),
  );
};
// cars: the shapes and colours of traffic.ts, handed over so that this file loads on its own. objects() gives what street photos show, see street-objects.ts, or null.
export function garden(
  scene: T.Scene,
  tiles: Map<string, Tile>,
  objects: () => Promise<Objects | null> = () => Promise.resolve(null),
  cars: Cars = { PAINT: ['#ffffff'].map(rgb) },
) {
  const sheet = signs(),
    paint = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
    sets = new Map<Kind, T.InstancedMesh>(),
    M = new T.Matrix4(),
    turn = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0),
    v = new T.Vector3(),
    s = new T.Vector3(),
    tint = new T.Color(),
    known = new WeakMap<Tile, { foot?: T.Mesh }>();
  const mShade = new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -90,
      side: T.DoubleSide,
    }),
    group = new T.Group();
  group.name = 'estimated'; // these names are for the X-ray view, see origins.ts
  scene.add(group);
  shared.add(mShade);
  const materialOf = (kind: Kind) => {
    if (REAL[kind]) return sheet;
    return isCar(kind) ? paint : mBuild;
  };
  for (const kind of ALL) {
    const most = KINDS[kind][1],
      [g, m]: [T.BufferGeometry, T.Material] = TREES[kind]?.() ?? [model(kind, cars), materialOf(kind)],
      o = new T.InstancedMesh(g, m, most);
    o.name = `estimated ${kind}`;
    sets.set(kind, o);
    o.instanceColor = new T.InstancedBufferAttribute(new Float32Array(most * 3).fill(1), 3);
    o.count = 0;
    o.visible = false;
    o.frustumCulled = false;
    group.add(o);
  }
  let px = 1e9,
    py = 1e9,
    high = false,
    squares = 0;
  mShade.visible = on('surfaces');
  onSource('surfaces', (yes) => {
    mShade.visible = yes;
  });
  let photos: Objects | null = null;
  const ask = () => {
    void objects().then((d) => {
      photos = d;
      px = 1e9;
    });
  };
  ask();
  onSource('objects', ask);
  onJoin(ask);
  onSource('plants', (yes) => {
    group.visible = yes;
    px = 1e9;
  });
  // The shade round the buildings of a square, made when it first comes near. True when that was now: one is enough for a frame.
  const shadeNear = (t: Tile, me: Pick<Rider, 'x' | 'y'>) => {
    if (!t.g) return false;
    const k = known.get(t) || {},
      near = on('surfaces') && gap(t, me.x, me.y) < SHADE;
    known.set(t, k);
    if (k.foot) k.foot.visible = near;
    if (!near || k.foot || !t.H) return false;
    const heights = { H: t.H },
      { p, c } = shade(
        [...(t.outlines ?? []), ...(t.entries ?? []).filter((b) => b[1] === 2).map((b) => corners(b[3]))],
        (x, y) => hgt(heights, x, y),
      ),
      g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(c, 4));
    g.computeBoundingSphere();
    k.foot = new T.Mesh(g, mShade);
    k.foot.renderOrder = -1;
    t.g.add(k.foot);
    return true;
  };
  // Palms come with the first desert, which may be after this file, over a county line.
  const bringPalms = () => {
    for (const kind of ['palm', 'palmFar'] as const) {
      const o = sets.get(kind),
        g = extra.desert && TREES[kind]?.()[0];
      if (o && g) o.geometry = g;
    }
  };
  // Puts everything around px, py in its place again.
  const replant = () => {
    bringPalms();
    const there = photos && on('objects') ? found(photos, px, py) : {},
      n: Partial<Record<Kind, number>> = {};
    // i: where the thing starts in the list q.
    const put = (kind: Kind, t: Tile, q: Float32Array, i: number) => {
      const o = sets.get(kind),
        at = n[kind] ?? 0;
      if (!o?.instanceColor || at >= KINDS[kind][1]) return;
      n[kind] = at + 1;
      const [sx, sy, sz] = size(kind, q[i + 4]);
      M.compose(
        v.set(t.i * SIZE + q[i], q[i + 2] + lift(kind), -(t.j * SIZE + q[i + 1])),
        turn.setFromAxisAngle(up, isCar(kind) ? q[i + 3] - Math.PI / 2 : q[i + 3]),
        s.set(sx, sy, sz),
      ).toArray(o.instanceMatrix.array, at * 16);
      paintIn(tint, kind, q[i + 5], cars.PAINT).toArray(o.instanceColor.array, at * 3);
    };
    const putAll = (kind: Plant, t: Tile, q: Float32Array) => {
      const distant = FAR[kind] ?? kind,
        reach = KINDS[distant][0];
      if (gap(t, px, py) > reach) return;
      for (let i = 0; i < q.length; i += 6) {
        const d = Math.hypot(t.i * SIZE + q[i] - px, t.j * SIZE + q[i + 1] - py);
        if (d < reach && !taken(kind, there, t, q[i], q[i + 1])) put(d > KINDS[kind][0] ? distant : kind, t, q, i);
      }
    };
    for (const t of tiles.values())
      for (const kind of PLANTS) {
        const q = t.g && t.planted?.[kind];
        if (q) putAll(kind, t, q);
      }
    for (const [kind, o] of sets) {
      o.count = n[kind] || 0;
      o.visible = o.count > 0;
      if (o.count && o.instanceColor) o.instanceMatrix.needsUpdate = o.instanceColor.needsUpdate = true;
    }
  };
  return (me: Pick<Rider, 'x' | 'y' | 'z'>) => {
    const was = high;
    high = me.z > HIGH;
    group.visible = on('plants') && !high;
    if (high) return;
    for (const t of tiles.values()) if (shadeNear(t, me)) break;
    if (!group.visible) return;
    let count = 0;
    for (const t of tiles.values()) if (t.planted) count++;
    if (count === squares && !was && Math.hypot(me.x - px, me.y - py) < STEP) return;
    px = me.x;
    py = me.y;
    squares = count;
    replant();
  };
}
