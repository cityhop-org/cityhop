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
import type { Covers } from './buildings/desert.ts';
import { extra, here, isCasino, shapeIn } from './buildings/region.ts';
import { farShape } from './buildings/detail.ts';
import { inside } from './buildings/footprint.ts';
import { overlap, withSigns } from './buildings/overlap.ts';
import { hasSea } from './water.ts';
import { level } from './level.ts';
import { pieces, planted, row } from './planting.ts';
import { freeFor, stood } from './real-trees.ts';
import { WIDE, beside, reachOf, sidewalksOf } from './sidewalks.ts';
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
  moved: Map<number, Point[]>; // the walls of buildings that stand a little behind their outline
  H: Float32Array;
  sea: boolean;
  ground: Packed | null;
  far: Packed | null;
  cover: Packed | null; // roofs over streets for feet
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
    b.computeVertexNormals();
    // Streets are a fifth of what a city takes on the graphics chip, so colours and normals are kept small, in steps of four bytes.
    const normal = b.attributes.normal.array,
      c = this.sorted?.c ?? this.c,
      few = new Int8Array((c.length / 3) * 4),
      tint = new Uint16Array(few.length).fill(65535);
    for (let i = 0, k = 0; i < c.length; i++, k += i % 3 ? 1 : 2) {
      few[k] = Math.round(normal[i] * 127);
      tint[k] = Math.round(c[i] * 65535);
    }
    b.setAttribute('normal', new T.BufferAttribute(few, 4, true));
    b.setAttribute('color', new T.BufferAttribute(tint, 4, true));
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
// A line as its straight pieces, w metres wide.
export function segments(P: Point[], w: number) {
  const out: Segment[] = [];
  for (let i = 0; i + 1 < P.length; i++) {
    const [x, y] = P[i],
      dx = P[i + 1][0] - x,
      dy = P[i + 1][1] - y,
      l2 = dx * dx + dy * dy;
    if (l2 > 0.01) out.push({ x, y, dx, dy, l2, w });
  }
  return out;
}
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
// The map often has the roof over a street as a building too. covers() in desert.ts draws it, so that one is left out.
function arches(o: Sent, outlines: (Point[] | null)[]) {
  const spots = extra.desert ? (o.a ?? []).flatMap(un) : [];
  return o.b.flatMap((b, n) => {
    const P = outlines[n];
    return P && b[1] === place.PLACE && b[4] === 'roof' && spots.some(([x, y]) => inside(P, x, y)) ? [n] : [];
  });
}
const TALL = 300; // decimetres
// What stands along a covered street looks at it, as at any other street.
const walked = (o: Sent): Segment[] => pieces((o.a ?? []).map((l): [Point[], number] => [un(l), 12]));
// The pieces of a street, which know how far its sidewalk reaches.
const withWalk = (pieces: Segment[], code?: string) => {
  const walk = reachOf(code);
  if (walk) for (const s of pieces) s.walk = walk;
  return pieces;
};
// What buildings need to know about their tile, and what they ask it to lay on the ground.
export function plans(t: Heights, o: Sent) {
  const drives: Site['drives'] = [],
    lawns: Site['lawns'] = [],
    outlines = o.b.map((b) => (b[1] === 2 ? null : un(b[3]))),
    streets = walked(o),
    lanes: Segment[] = [],
    aisles: Segment[] = [],
    parked: Point[][] = [];
  // path: 1 is for feet, 2 is a parking aisle
  for (const [at, [w, n, path, d]] of o.r.entries()) {
    if (path === 1) continue;
    const P = un(d),
      code = o.sw?.[at];
    if (path === 2) parked.push(P);
    for (const s of withWalk(segments(P, w / 10), code)) {
      (w >= 70 && (o.names[n] || w >= 80) ? streets : lanes).push(s);
      if (path === 2) aisles.push(s);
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
    looks: new Map(
      o.c?.map(([n, colour, glass, hotel]) => [
        n,
        { colour: colour < 0 ? undefined : colour, glass: !!glass, hotel: !!hotel },
      ]),
    ),
    levels: new Map(o.s?.map(([n, floors]) => [n, floors])),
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
  if (ctx.looks && isCasino(o.county)) extra.desert?.resorts(ctx.looks, o.b, outlines);
  const { buried, outline, signs } = overlap(o.b, outlines, ctx.ground);
  const gone = new Set([...buried, ...arches(o, outlines)]);
  // One building's plan is the same whether it is made with the others or alone, so the detail near a rider can be made from it later.
  const plan = (n: number): Built | null => {
    shapeIn(o.county);
    if (gone.has(n)) return null;
    const other = signs.get(n),
      b = other ? withSigns(o.b[n], other) : o.b[n],
      P = outline.get(n) ?? outlines[n];
    if (!P) return built(townhouse.plan(b, n, ctx), townhouse.draw);
    // A hotel as high as a tower is one: its walls and its light are in finish.ts.
    if (b[1] === place.PLACE) {
      const q =
        b[4] === 'hotel' && (b[0] > TALL || isCasino(o.county)) && ctx.looks?.has(n)
          ? null
          : built(place.plan(P, b, n, ctx), place.draw);
      if (q) return q;
    } else if (b[1] === 1) {
      const h = house.plan(P, b, n, ctx),
        q = built(h, house.draw);
      if (h && q) return { ...q, door: [h.x + h.u[1] * h.reach, h.y - h.u[0] * h.reach] };
    } else return built(block.plan(P, b, n, ctx), block.draw);
    return built(block.plan(P, [b[0], b[1], b[2], b[3]], n, ctx), block.draw); // plain, and without its signs
  };
  return { ctx, plan, parked, drives, lawns, outlines, moved: outline };
}
export const heights = (o: Pick<Square, 'base' | 'h'>) => {
  const H = new Float32Array(1089);
  let a = o.base;
  for (let i = 0; i < 1089; i++) {
    a += o.h[i];
    H[i] = a / 10;
  }
  return H;
};
// The land as a sheet of 32 x 32 cells.
function land(H: Float32Array) {
  const g = new T.BufferGeometry(),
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
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
const ASPHALT = new T.Color('#55585b'),
  CONCRETE = new T.Color('#b9b4a8'),
  YELLOW = new T.Color('#d9ac2e'),
  WHITE = new T.Color('#e8e8e4'),
  GRASS = new T.Color('#6a7547'),
  PAVING = new T.Color('#8f8a84'),
  GRAVEL = new T.Color('#a08d72');
// What is painted on the ground, layer over layer. up: how high a layer lies, which is also the order they are drawn in.
class Paint {
  declare road: Geo;
  declare layers: number[];
  declare t: Heights;
  constructor(t: Heights) {
    this.road = new Geo();
    this.layers = [];
    this.t = t;
  }
  corner(x: number, y: number, up: number, c: T.Color) {
    this.road.v(x, hgt(this.t, x, y) + up, y, c);
    this.layers.push(up);
  }
  // A strip w metres wide along P, in pieces small enough to follow the ground.
  strip(P: Point[], w: number, c: T.Color, up: number) {
    for (let i = 0; i + 1 < P.length; i++) this.piece(P[i], P[i + 1], w, c, up);
  }
  piece(q: Point, r: Point, w: number, c: T.Color, up: number) {
    const l = Math.hypot(r[0] - q[0], r[1] - q[1]);
    if (l < 0.05) return;
    const nx = ((-(r[1] - q[1]) / l) * w) / 2,
      ny = (((r[0] - q[0]) / l) * w) / 2,
      m = Math.ceil(l / 4),
      cr = Math.ceil(w / 3.5),
      X = w > 4 ? (w * 0.25) / l : 0,
      e = (z: number, sd: number) => {
        this.corner(q[0] + (r[0] - q[0]) * z + nx * sd, q[1] + (r[1] - q[1]) * z + ny * sd, up, c);
      };
    for (let s = 0; s < m; s++) {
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
  geometry() {
    this.road.paintOrder(this.layers);
    return this.road.geometry();
  }
}
function paintRoad(paint: Paint, P: Point[], w: number) {
  if (w >= 80) paint.strip(P, w / 10 + 0.5, CONCRETE, 0.12);
  paint.strip(P, w / 10, ASPHALT, 0.16);
  if (w >= 80 && w < 150) paint.strip(P, 0.16, YELLOW, 0.2);
  if (w >= 130) for (const s of [-1, 1]) paint.strip(beside(P, (s * w) / 40), 0.12, WHITE, 0.2);
}
// Every street and path. The paths come back, for nothing may stand on them, and with them the sidewalks that the map says a street has.
// Where it says nothing, none is drawn.
function paintStreets(paint: Paint, { r, sw }: Sent) {
  const paths: [Point[], number][] = [],
    sidewalks: [Point[], number][] = [];
  r.forEach(([w, , path, d], n) => {
    const P = un(d);
    if (path === 1) paths.push([P, w / 10]);
    else {
      paintRoad(paint, P, w);
      if (sw) for (const Q of sidewalksOf(P, w / 10, sw[n])) sidewalks.push([Q, WIDE]);
    }
  });
  paths.push(...sidewalks);
  for (const [P, w] of paths) paint.strip(P, w, CONCRETE, 0.1); // below every street, so that none is crossed
  return paths;
}
// Keeps trees off a drive w metres wide from a to b.
function keepClear([ax, ay]: Point, [bx, by]: Point, w: number, busy: (x: number, y: number) => void) {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay)) + 1,
    l = n - 1 || 1;
  for (let s = 0; s <= n; s++)
    for (let e = -w / 2 - 0.7; e < w / 2 + 2; e += 1.5)
      busy(ax + ((bx - ax) * s) / n + ((by - ay) / l) * e, ay + ((by - ay) * s) / n - ((bx - ax) / l) * e);
}
// Where the trunk of a real tree may stand: on no street, path or driveway, in no building, bay or water.
const groundFor = (ctx: Site, specs: Planned[], paths: [Point[], number][], wet: Uint8Array | null) =>
  freeFor({
    ways: [...ctx.streets, ...ctx.lanes, ...pieces(ctx.drives), ...pieces(paths)],
    shapes: [...ctx.outlines, ...specs.map(row)].filter((P) => P !== null),
    bays: (ctx.stalls ?? []).filter((s) => !s[4]),
    wet,
  });
// The roofs over streets for feet.
const coversOf = (o: Sent, ctx: Site): Covers =>
  (o.a && extra.desert?.covers(o.a.map(un), ctx)) ?? { geometry: null, floors: [], under: () => false };
// What is different at night in a casino city and under such a roof: light on the ground, and which palms have a lamp at their foot.
interface Lit {
  light?: (pos: number[], col: number[], idx: number[]) => void;
  tree?: (x: number, y: number) => boolean;
}
function afterDark(o: Sent, ctx: Site, specs: Planned[], plants: Planted, roofs: Covers): Lit {
  const casino = isCasino(o.county),
    { desert } = extra;
  if (!desert || !(casino || roofs.geometry)) return {};
  const light = desert.nightLight(specs, plants.streetlight, roofs, ctx.ground);
  if (!casino) return { light };
  return {
    light,
    tree: desert.litTrees(
      specs,
      ctx.streets.filter((s) => s.w >= 13),
    ),
  };
}
// wet says for each of 256 x 256 spots whether it is water, see water.ts.
export function shape(o: Sent, wet: Uint8Array | null = null): Shape {
  shapeIn(o.county);
  const H = heights(o),
    t = { H },
    sea = hasSea(o.water);
  if (o.water ?? o.beside) level(H, o.water ?? [], o.beside);
  const { ctx, plan, parked, drives, lawns, moved } = plans(t, o),
    doors: Point[] = [],
    list: (Built & { n: number })[] = [];
  o.b.forEach((b, n) => {
    const q = plan(n);
    if (!q) return;
    list.push({ n, ...q });
    if (q.door) doors[n] = q.door;
  });
  const far = farShape(list),
    specs = list.map((q) => q.spec),
    signs = specs.flatMap((q) => q.signs ?? []),
    paint = new Paint(t),
    roofs = coversOf(o, ctx),
    paths = paintStreets(paint, o);
  for (const [P, w] of roofs.floors) paint.strip(P, w, PAVING, 0.09);
  for (const [a, b, w] of lawns) paint.strip([a, b], w, here?.dry ? GRAVEL : GRASS, 0.07);
  for (const [P, w] of drives) paint.strip(P, w, CONCRETE, 0.11);
  const spots = new Uint8Array(65536),
    busy = (x: number, y: number) => {
      if (x >= 0 && y >= 0 && x < S && y < S) spots[(y >> 1) * 256 + (x >> 1)] = 1;
    },
    stalls = lots(
      parked,
      ctx,
      (x, y, up, c) => {
        paint.corner(x, y, up, c);
      },
      busy,
    );
  for (const [P, w] of drives) for (let i = 0; i + 1 < P.length; i++) keepClear(P[i], P[i + 1], w, busy);
  const plants = planted(
      ctx,
      specs,
      paths,
      o.r
        .filter(([w, n, path]) => !path && w >= 70 && (o.names[n] || w >= 80))
        .map((r): [Point[], number] => [un(r[3]), r[0] / 10]),
      o.scan,
    ),
    lit = afterDark(o, ctx, specs, plants, roofs),
    pool = place.pools(specs, ctx.ground, lit.light);
  return {
    moved,
    H,
    sea,
    ground: pack(land(H)),
    far: pack(far.geometry),
    cover: pack(roofs.geometry),
    items: far.items,
    signs,
    doors,
    pool: pack(pool),
    stalls: pack(stalls),
    road: pack(paint.geometry()),
    planted: plants,
    trees: grow(
      o.t,
      (x, y) => hgt(t, x, y),
      (a, b) => spots[b * 256 + a] === 1 || wet?.[b * 256 + a] === 1,
      o.scan && stood(o.scan, groundFor(ctx, specs, paths, wet), roofs.under),
      lit.tree,
    ),
  };
}
