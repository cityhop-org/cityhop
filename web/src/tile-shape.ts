// The heavy part of building a square: from the map's numbers to the corners and triangles of everything on it. It makes no meshes and
// touches nothing outside, so it can run in a worker (worker.ts) or, where there is none, right here. tile-mesh.ts turns the result
// into meshes.
import type { Draw, Kit } from './buildings/kit.ts';
import type { Line, Square } from './formats.ts';
import type { SignBoard } from './buildings/signs.ts';
import type { Grown } from './buildings/trees.ts';
import type { Pool } from './places/index.ts';
import type { Grounds, Planted } from './planting.ts';
import type { Point, Segment, Site } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import * as house from './buildings/house.ts';
import * as townhouse from './buildings/townhouse.ts';
import * as block from './buildings/block.ts';
import * as place from './places/index.ts';
import { lots } from './places/lots.ts';
import { grow } from './buildings/trees.ts';
import { farShape } from './buildings/detail.ts';
import { inside } from './buildings/footprint.ts';
import { hasSea, seaLevel } from './water.ts';
import { planted } from './planting.ts';
// What is needed of a square to shape it: its signs on the map (p) never go to the worker, see shapes.ts.
export type Sent = Omit<Square, 'p'>;
// The heights of a square: 33 x 33, 16 m apart.
export interface Heights {
  H: Float32Array;
}
// What every plan of a building says, whatever its kind.
export interface Planned extends Grounds {
  x?: number;
  y?: number;
  cx?: number;
  cy?: number;
  reach: number;
  signs?: SignBoard[];
  pool?: Pool;
}
// A building that is decided, and how to draw it.
export interface Built {
  spec: Planned;
  draw: Draw;
  door?: Point; // where a front door is, for houses
}
// A geometry as plain arrays, which can be handed from one thread to another without a copy, and back.
export interface Packed {
  parts: [name: string, numbers: T.TypedArray, size: number, norm: boolean][];
  index: T.TypedArray | null;
  ball: [x: number, y: number, z: number, radius: number] | null;
}
export interface Shape {
  H: Float32Array;
  sea: boolean;
  ground: Packed | null;
  far: Packed | null;
  items: Float64Array;
  signs: SignBoard[];
  doors: Point[];
  pool: Packed | null;
  stalls: Packed | null;
  road: Packed | null;
  trees: Grown[];
  planted: Planted;
}
export const S = 512;
export function hgt(t: Heights, x: number, y: number) {
  // same triangle split as the ground mesh, so roads sit on it
  const gx = Math.min(31.999, Math.max(0, x / 16)),
    gy = Math.min(31.999, Math.max(0, y / 16)),
    i = gx | 0,
    j = gy | 0,
    u = gx - i,
    v = gy - j,
    H = t.H,
    a = H[j * 33 + i],
    b = H[j * 33 + i + 1],
    c = H[j * 33 + 33 + i],
    d = H[j * 33 + 34 + i];
  return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
class Geo {
  declare p: number[];
  declare c: number[];
  declare sorted: { p: Float32Array; c: Float32Array } | null;
  constructor() {
    this.sorted = null;
    this.p = [];
    this.c = [];
  }
  v(x: number, h: number, y: number, c: T.Color) {
    this.p.push(x, h, -y);
    this.c.push(c.r, c.g, c.b);
  }
  // Sort triangles by layer, lowest first. Roads are drawn without depth, so later layers simply cover earlier ones and can't flicker.
  paintOrder(up: number[]) {
    const n = up.length / 3,
      at = Array.from({ length: n }, (_, i) => i).sort((a, b) => up[a * 3] - up[b * 3] || a - b),
      pick = (a: number[]) => {
        const o = new Float32Array(a.length);
        at.forEach((s, i) => {
          for (let k = 0; k < 9; k++) o[i * 9 + k] = a[s * 9 + k];
        });
        return o;
      };
    this.sorted = { p: pick(this.p), c: pick(this.c) };
  }
  geometry() {
    if (!this.p.length) return null;
    const b = new T.BufferGeometry();
    b.setAttribute('position', new T.Float32BufferAttribute(this.sorted?.p ?? this.p, 3));
    b.setAttribute('color', new T.Float32BufferAttribute(this.sorted?.c ?? this.c, 3));
    b.computeVertexNormals();
    b.computeBoundingSphere();
    return b;
  }
}
export const un = (a: Line) => {
  const o: Point[] = [];
  let x = 0,
    y = 0;
  for (let i = 0; i < a.length; i += 2) {
    x += a[i];
    y += a[i + 1];
    o.push([x / 10, y / 10]);
  }
  return o;
};
export const pack = (g: T.BufferGeometry | null): Packed | null =>
  g && {
    parts: Object.entries(g.attributes).map(([k, a]) => [k, a.array, a.itemSize, a.normalized]),
    index: g.index?.array ?? null,
    ball: g.boundingSphere && [
      g.boundingSphere.center.x,
      g.boundingSphere.center.y,
      g.boundingSphere.center.z,
      g.boundingSphere.radius,
    ],
  };
export function unpack(p: Packed) {
  const g = new T.BufferGeometry();
  for (const [k, a, n, norm] of p.parts) g.setAttribute(k, new T.BufferAttribute(a, n, norm));
  if (p.index) g.setIndex(new T.BufferAttribute(p.index, 1));
  if (p.ball) g.boundingSphere = new T.Sphere(new T.Vector3(p.ball[0], p.ball[1], p.ball[2]), p.ball[3]);
  return g;
}
// Every buffer in a result, to hand over. Arrays of numbers have one each.
export function buffers(x: unknown, out = new Set<ArrayBuffer>()) {
  if (ArrayBuffer.isView(x)) {
    if (x.buffer instanceof ArrayBuffer) out.add(x.buffer);
  } else if (typeof x === 'object' && x !== null)
    for (const v of Array.isArray(x) && typeof x[0] === 'number' ? [] : Object.values(x)) buffers(v, out);
  return out;
}
// A plan and how to draw it, for a kind of building whose plan only its own draw() can read.
const built = <S extends Planned>(spec: S | null, draw: (k: Kit, spec: S, near: boolean) => void): Built | null =>
  spec && {
    spec,
    draw: (k, near) => {
      draw(k, spec, near);
    },
  };
// What buildings need to know about their tile, and what they ask it to lay on the ground.
export function plans(t: Heights, o: Sent) {
  const drives: Site['drives'] = [],
    lawns: Site['lawns'] = [],
    outlines = o.b.map((b) => (b[1] === 2 ? null : un(b[3]))),
    streets: Segment[] = [],
    lanes: Segment[] = [],
    aisles: Segment[] = [],
    parked: Point[][] = [];
  // path: 1 is for feet, 2 is a parking aisle
  for (const [w, n, path, d] of o.r)
    if (path !== 1) {
      const P = un(d);
      if (path === 2) parked.push(P);
      for (let i = 0; i + 1 < P.length; i++) {
        const [x, y] = P[i],
          dx = P[i + 1][0] - x,
          dy = P[i + 1][1] - y,
          l2 = dx * dx + dy * dy;
        if (l2 > 0.01) {
          const s = { x, y, dx, dy, l2, w: w / 10 };
          (w >= 70 && (o.names[n] || w >= 80) ? streets : lanes).push(s);
          if (path === 2) aisles.push(s);
        }
      }
    }
  const boxes = outlines.map(
    (P) =>
      P &&
      P.reduce<[number, number, number, number]>(
        (b, q) => [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])],
        [1e9, 1e9, -1e9, -1e9],
      ),
  );
  const solid: Site['solid'] = (x, y, me) => {
    for (let n = 0; n < boxes.length; n++) {
      const c = boxes[n],
        P = outlines[n];
      if (c && P && n !== me && x > c[0] && x < c[2] && y > c[1] && y < c[3] && inside(P, x, y)) return true;
    }
    return false;
  };
  const ctx: Site = {
    photo: o.photo,
    entries: o.b,
    walls: o.w,
    roofs: o.roofs,
    outlines,
    streets,
    lanes,
    aisles,
    drives,
    lawns,
    ground: (x, y) => hgt(t, x, y),
    solid,
    blocked: (a, b, me) => {
      for (let i = 0; i <= 8; i++)
        if (solid(a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8, me)) return true;
      return false;
    },
  };
  // One building's plan is the same whether it is made with the others or alone, so the detail near a rider can be made from it later.
  const plan = (n: number): Built | null => {
    const b = o.b[n],
      P = outlines[n];
    if (!P) return built(townhouse.plan(b, n, ctx), townhouse.draw);
    if (b[1] === place.PLACE) {
      const q = built(place.plan(P, b, n, ctx), place.draw);
      if (q) return q;
    } else if (b[1] === 1) {
      const h = house.plan(P, b, n, ctx),
        q = built(h, house.draw);
      if (h && q) return { ...q, door: [h.x + h.u[1] * h.reach, h.y - h.u[0] * h.reach] };
    } else return built(block.plan(P, b, n, ctx), block.draw);
    return built(block.plan(P, [b[0], b[1], b[2], b[3]], n, ctx), block.draw); // plain, and without its signs
  };
  return { ctx, plan, parked, drives, lawns, outlines };
}
// wet says for each of 256 x 256 spots whether it is water, see water.ts.
export function shape(o: Sent, wet: Uint8Array | null = null): Shape {
  const H = new Float32Array(1089),
    t = { H };
  let a = o.base;
  for (let i = 0; i < 1089; i++) {
    a += o.h[i];
    H[i] = a / 10;
  }
  const sea = hasSea(o.water);
  if (sea) seaLevel(H);
  const pg = new T.BufferGeometry(),
    p: number[] = [],
    uv: number[] = [],
    ix: number[] = [];
  for (let j = 0; j < 33; j++)
    for (let i = 0; i < 33; i++) {
      p.push(i * 16, H[j * 33 + i], -j * 16);
      uv.push(i / 32, j / 32);
      if (i < 32 && j < 32) {
        const n = j * 33 + i;
        ix.push(n, n + 1, n + 33, n + 34, n + 33, n + 1);
      }
    }
  pg.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  pg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  pg.setIndex(ix);
  pg.computeVertexNormals();
  pg.computeBoundingSphere();
  const road = new Geo(),
    layers: number[] = [],
    { ctx, plan, parked, drives, lawns } = plans(t, o),
    doors: Point[] = [],
    list: (Built & { n: number })[] = [];
  o.b.forEach((b, n) => {
    const q = plan(n);
    if (!q) return;
    list.push({ n, ...q });
    if (q.door) doors[n] = q.door;
  });
  const far = farShape(list),
    signs = list.flatMap((q) => q.spec.signs ?? []),
    pool = place.pools(
      list.map((q) => q.spec),
      ctx.ground,
    );
  const asph = new T.Color('#55585b'),
    conc = new T.Color('#b9b4a8'),
    yel = new T.Color('#d9ac2e'),
    wht = new T.Color('#e8e8e4');
  const strip = (P: Point[], w: number, c: T.Color, up: number) => {
    for (let i = 0; i + 1 < P.length; i++) {
      const q = P[i],
        r = P[i + 1],
        l = Math.hypot(r[0] - q[0], r[1] - q[1]);
      if (l < 0.05) continue;
      const nx = ((-(r[1] - q[1]) / l) * w) / 2,
        ny = (((r[0] - q[0]) / l) * w) / 2,
        m = Math.ceil(l / 4),
        cr = Math.ceil(w / 3.5),
        X = w > 4 ? (w * 0.25) / l : 0;
      for (let s = 0; s < m; s++) {
        const e = (z: number, sd: number) => {
          const x = q[0] + (r[0] - q[0]) * z + nx * sd,
            y = q[1] + (r[1] - q[1]) * z + ny * sd;
          road.v(x, hgt(t, x, y) + up, y, c);
          layers.push(up);
        };
        const a = s ? s / m : -X,
          b = s === m - 1 ? 1 + X : (s + 1) / m;
        for (let c0 = 0; c0 < cr; c0++) {
          const L = -1 + (2 * c0) / cr,
            U = L + 2 / cr;
          e(a, L);
          e(b, L);
          e(b, U);
          e(a, L);
          e(b, U);
          e(a, U);
        }
      }
    }
  };
  for (const [w, , path, d] of o.r) {
    const P = un(d);
    if (path === 1) strip(P, w / 10, conc, 0.1);
    else {
      if (w >= 80) strip(P, w / 10 + 0.5, conc, 0.12);
      strip(P, w / 10, asph, 0.16);
      if (w >= 80 && w < 150) {
        strip(P, 0.16, yel, 0.2);
      }
      if (w >= 130)
        for (const s of [-1, 1])
          strip(
            P.map((q, i): Point => {
              const r = P[i + 1] || q,
                z = P[i + 1] ? q : P[i - 1] || q,
                l = Math.hypot(r[0] - z[0], r[1] - z[1]) || 1;
              return [q[0] - (((r[1] - z[1]) / l) * s * w) / 40, q[1] + (((r[0] - z[0]) / l) * s * w) / 40];
            }),
            0.12,
            wht,
            0.2,
          );
    }
  }
  for (const [a, b, w] of lawns) strip([a, b], w, new T.Color('#6a7547'), 0.07);
  for (const [P, w] of drives) strip(P, w, conc, 0.11);
  const busy = new Uint8Array(65536),
    stalls = lots(
      parked,
      ctx,
      (x, y, up, c) => {
        road.v(x, hgt(t, x, y) + up, y, c);
        layers.push(up);
      },
      (x, y) => {
        if (x >= 0 && y >= 0 && x < S && y < S) busy[(y >> 1) * 256 + (x >> 1)] = 1;
      },
    );
  road.paintOrder(layers);
  for (const [P, w] of drives)
    for (let i = 0; i + 1 < P.length; i++) {
      const [a, b] = [P[i], P[i + 1]],
        n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) + 1;
      for (let s = 0; s <= n; s++)
        for (let e = -w / 2 - 0.7; e < w / 2 + 2; e += 1.5) {
          const l = n - 1 || 1,
            x = a[0] + ((b[0] - a[0]) * s) / n + ((b[1] - a[1]) / l) * e,
            y = a[1] + ((b[1] - a[1]) * s) / n - ((b[0] - a[0]) / l) * e;
          if (x >= 0 && y >= 0 && x < S && y < S) busy[(y >> 1) * 256 + (x >> 1)] = 1;
        }
    }
  return {
    H,
    sea,
    ground: pack(pg),
    far: pack(far.geometry),
    items: far.items,
    signs,
    doors,
    pool: pack(pool),
    stalls: pack(stalls),
    road: pack(road.geometry()),
    planted: planted(
      ctx,
      list.map((q) => q.spec),
      o.r.filter((r) => r[2] === 1).map((r): [Point[], number] => [un(r[3]), r[0] / 10]),
      o.r
        .filter(([w, n, path]) => !path && w >= 70 && (o.names[n] || w >= 80))
        .map((r): [Point[], number] => [un(r[3]), r[0] / 10]),
    ),
    trees: grow(
      o.t,
      (x, y) => hgt(t, x, y),
      (a, b) => busy[b * 256 + a] === 1 || wet?.[b * 256 + a] === 1,
    ),
  };
}
