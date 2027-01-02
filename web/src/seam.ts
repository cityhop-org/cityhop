// One square where two or more counties meet: what each county's own squares say there, as one square of this page. Each county's file holds
// everything that touches the county, so what lies on the line is in both, and what lies beyond it is only in the other one. Hence the rules:
//   the ground   each point is as high, and looks as, the county it lies in says
//   buildings    of all, and one that is in two files counts once. So do streets and places
//   trees        each county plants its own side, or woods on the line would be twice as dense. But where one has a laser scan of a spot, on
//                either side, its real trees stand there and no others
//   water        of all: the Census cuts it at the line
// Nothing here touches the page or the network but ground(), which paints. lines.ts decides which counties a square needs.
import * as T from '../vendor/three.module.min.js';
import type { Building, Road, Sign, Square, TaxRecord, Water } from './formats.ts';
import type { Point } from './types.ts';
import type { Shift } from './shift.ts';
import { inside } from './buildings/footprint.ts';
import { row } from './buildings/townhouse.ts';
import { back, isSame, pairs, put } from './shift.ts';
import { looked } from './real-trees.ts';
import { S, heights, hgt, un } from './tile-shape.ts';
// A square of a county as it came, and where that county keeps it.
export interface Part {
  i: number;
  j: number;
  o: Square;
  x?: T.Texture;
}
// A county in this square. border: its outline in metres of this page.
export interface Side {
  by: Shift;
  border: Point[][];
  parts: Part[];
}
export type Box = [x0: number, y0: number, x1: number, y1: number];
// The piece of a line inside a box, as two shares of its length. null when it stays outside.
export function inBox([ax, ay]: Point, [bx, by]: Point, [x0, y0, x1, y1]: Box): Point | null {
  let from = 0,
    to = 1;
  const dx = bx - ax,
    dy = by - ay;
  for (const [d, room] of [
    [-dx, ax - x0],
    [dx, x1 - ax],
    [-dy, ay - y0],
    [dy, y1 - ay],
  ]) {
    if (d === 0) {
      if (room < 0) return null;
      continue;
    }
    const t = room / d;
    if (d < 0) from = Math.max(from, t);
    else to = Math.min(to, t);
    if (from > to) return null;
  }
  return [from, to];
}
type Edge = [a: Point, b: Point];
const edges = (rings: Point[][]) => rings.flatMap((P) => P.map((a, i): Edge => [a, P[(i + 1) % P.length]]));
const holds = (list: Edge[], x: number, y: number) => {
  let hit = false;
  for (const [[a, b], [c, d]] of list) if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
  return hit;
};
// Whether a shape reaches into a box.
export function reaches(rings: Point[][], box: Box) {
  const all = edges(rings);
  return all.some(([a, b]) => inBox(a, b, box)) || holds(all, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
}
// For points in this square: which side's county holds them. -1 for none. Only the edges that can matter here are looked at.
function keeper(sides: Pick<Side, 'border'>[], X: number, Y: number) {
  const near = sides.map((s) =>
    edges(s.border).filter(
      ([a, b]) => Math.max(a[1], b[1]) >= Y && Math.min(a[1], b[1]) <= Y + S && Math.max(a[0], b[0]) >= X,
    ),
  );
  return (x: number, y: number) => near.findIndex((list) => holds(list, x, y));
}
// A county and where its squares are, without what is in them.
export interface Plot extends Pick<Side, 'by' | 'border'> {
  parts: Pick<Part, 'i' | 'j'>[];
}
// Whose square says how high the ground is at a spot, as places in the lists, and how far that square is. That is 0 where it holds the spot.
interface Source {
  side: number;
  part: number;
  off: number;
}
const NOBODY: Source = { side: -1, part: -1, off: Infinity };
const ROOM = 0.02; // metres: a point on the edge of two squares is in both
function closest({ by, parts }: Plot, side: number, x: number, y: number) {
  const [u, v] = back(by, x, y);
  let best = NOBODY;
  for (let part = 0; part < parts.length; part++) {
    const a = u - parts[part].i * S,
      b = v - parts[part].j * S,
      far = Math.hypot(Math.max(0, -a, a - S), Math.max(0, -b, b - S)),
      off = far < ROOM ? 0 : far;
    if (off < best.off) best = { side, part, off };
    if (!off) break;
  }
  return best;
}
// The county the spot lies in says it. Where that one has no square, or is not here, it is the first that has one, and where nobody has, the
// closest square of any. So the answer goes by the spot alone and never by the square that asks: two squares side by side get the same one for
// the edge between them. For that every square has to ask the same counties, in the same order.
function judge(plots: Plot[], X: number, Y: number) {
  const whose = keeper(plots, X, Y);
  return (x: number, y: number) => {
    const own = whose(x, y);
    let best = own < 0 ? NOBODY : closest(plots[own], own, x, y);
    for (let n = 0; best.off && n < plots.length; n++) {
      const other = closest(plots[n], n, x, y);
      if (other.off < best.off) best = other;
    }
    return best;
  };
}
const CELLS = 33,
  CELL = 16;
function corners(i: number, j: number, f: (x: number, y: number) => void) {
  for (let b = 0; b < CELLS; b++) for (let a = 0; a < CELLS; a++) f(i * S + a * CELL, j * S + b * CELL);
}
// For how many corners of the square i_j each of those squares says how high the ground is, by county. whole: whether they hold all of it.
export function sources(i: number, j: number, plots: Plot[]) {
  const from = judge(plots, i * S, j * S),
    count = plots.map(({ parts }) => parts.map(() => 0));
  let whole = true;
  corners(i, j, (x, y) => {
    const { side, part, off } = from(x, y);
    if (off) whole = false;
    if (side >= 0) count[side][part]++;
  });
  return { whole, count };
}
function land(around: Side[], i: number, j: number) {
  const from = judge(around, i * S, j * S),
    sheets = around.map((s) => s.parts.map((p) => ({ H: heights(p.o) }))),
    h: number[] = [];
  let last = 0;
  corners(i, j, (x, y) => {
    const { side, part } = from(x, y);
    let dm = last;
    if (side >= 0) {
      const { by, parts } = around[side],
        [u, v] = back(by, x, y);
      dm = Math.round(hgt(sheets[side][part], u - parts[part].i * S, v - parts[part].j * S) * 10);
    }
    h.push(dm - last);
    last = dm;
  });
  return { base: 0, h };
}
interface Seen {
  x: number;
  y: number;
  w: number;
  d: number;
  P: Point[];
}
// Where a building is, in the metres of its square.
function seen(b: Building): Seen | null {
  let P: Point[];
  if (b[1] === 2) {
    const r = row(b[3]);
    P = [r.world(-r.L / 2, -r.F), r.world(r.L / 2, -r.F), r.world(r.L / 2, r.F), r.world(-r.L / 2, r.F)];
  } else P = un(b[3]);
  if (!P.length) return null;
  const xs = P.map((p) => p[0]),
    ys = P.map((p) => p[1]),
    x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, d: y1 - y0, P };
}
// Whether two counties mean the same building: it lies in the same place and is as large, or its middle is inside the other.
const SLACK = 2.5;
const same = (a: Seen, b: Seen) =>
  (Math.hypot(a.x - b.x, a.y - b.y) < SLACK && Math.abs(a.w - b.w) < SLACK && Math.abs(a.d - b.d) < SLACK) ||
  (Math.abs(a.x - b.x) < b.w && Math.abs(a.y - b.y) < b.d && inside(b.P, a.x, a.y));
// The same building, this many tenths of a metre over. Its shape stays exactly as it was.
function moved(b: Building, dx: number, dy: number): Building {
  const [x, y, ...rest] = b[3],
    line = [x + dx, y + dy, ...rest],
    signs = (list: Sign[]) =>
      list.map(([u, v, name, kind]): Sign => [Math.round(u + dx / 10), Math.round(v + dy / 10), name, kind]);
  return b[1] === 4
    ? [b[0], b[1], b[2], line, b[4], b[5], signs(b[6]), b[7]]
    : [b[0], b[1], b[2], line, b[4] && signs(b[4])];
}
const OFF = 0.6; // metres that one street may lie beside itself in two files
const onLine = (P: Point[], x: number, y: number) =>
  P.some(([a, b], i) => {
    const [c, d] = P[Math.min(i + 1, P.length - 1)],
      dx = c - a,
      dy = d - b,
      f = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(a + dx * f - x, b + dy * f - y) < OFF;
  });
// Water of a county's square i_j, in metres from X, Y on this page.
export function waterAt(water: Water[], by: Shift, i: number, j: number, X: number, Y: number) {
  const m: Shift = { s: by.s, x: by.x + by.s * i * S - X, y: by.y + by.s * j * S - Y };
  return water.map(([kind, ...rings]): Water => [kind, ...rings.map((r) => pairs(m, r))]);
}
// Fills the lists of a square from one side after another. The first one is taken as it is.
class Seam {
  declare X: number;
  declare Y: number;
  declare o: Square;
  declare walls: string;
  declare walks: string[];
  declare asked: boolean; // whether any of them has been asked about its sidewalks
  declare tops: unknown[];
  declare years: number[];
  declare seen: Seen[];
  declare roads: Map<string, Point[][]>;
  declare used: Set<string>;
  declare whose: ReturnType<typeof keeper>;
  constructor(i: number, j: number, sides: Side[], around: Side[]) {
    this.X = i * S;
    this.Y = j * S;
    this.whose = keeper(sides, this.X, this.Y);
    this.o = { ...land(around, i, j), b: [], r: [], names: [], p: [], t: [] };
    this.walls = '';
    this.walks = [];
    this.asked = false;
    this.tops = [];
    this.years = [];
    this.seen = [];
    this.roads = new Map();
    this.used = new Set();
  }
  holds(x: number, y: number) {
    return x >= this.X && y >= this.Y && x < this.X + S && y < this.Y + S;
  }
  // From a place in a county's square to one in this square, both in metres.
  from(side: Side, part: Part) {
    return (x: number, y: number): Point => {
      const [u, v] = put(side.by, part.i * S + x, part.j * S + y);
      return [u - this.X, v - this.Y];
    };
  }
  add(side: Side, n: number, alone: boolean) {
    const fresh: { seen: Seen[]; roads: [string, Point[]][] } = { seen: [], roads: [] },
      before = this.o.scan && { ...this.o.scan, boxes: [...this.o.scan.boxes] };
    for (const part of side.parts) {
      const at = this.from(side, part),
        { o } = part;
      this.buildings(o, at, isSame(side.by), fresh.seen);
      this.streets(o, at, fresh.roads);
      this.covers(o, at);
      this.places(o, at);
      this.trees(o, at, alone ? null : n);
      this.scan(o, at, before);
      this.water(o, side.by, part);
      for (const u of o.used?.split(',') ?? []) if (u) this.used.add(u);
      if (o.photo) this.o.photo = true;
      if (isSame(side.by)) this.keep(o);
    }
    // Only what another county brought can be the same thing twice.
    this.seen.push(...fresh.seen);
    for (const [k, P] of fresh.roads) {
      const l = this.roads.get(k);
      if (l) l.push(P);
      else this.roads.set(k, [P]);
    }
  }
  buildings(o: Square, at: (x: number, y: number) => Point, asIs: boolean, fresh: Seen[]) {
    o.b.forEach((b, n) => {
      const was = seen(b);
      if (!was && !asIs) return;
      let now = b;
      if (was) {
        // A building belongs to the square that holds its middle. One whose middle the pipeline put just over the edge is counted at the edge.
        const [x, y] = at(was.x, was.y),
          [u, v] = at(Math.max(0, Math.min(S - ROOM, was.x)), Math.max(0, Math.min(S - ROOM, was.y))),
          dx = x - was.x,
          dy = y - was.y;
        if (!asIs && !this.holds(u + this.X, v + this.Y)) return;
        const here = asIs ? was : { ...was, x, y, P: was.P.map(([a, c]): Point => [a + dx, c + dy]) };
        if (this.seen.some((q) => same(here, q))) return;
        fresh.push(here);
        if (!asIs) now = moved(b, Math.round(dx * 10), Math.round(dy * 10));
      }
      this.look(o, n);
      this.o.b.push(now);
      this.walls += o.w?.[n] ?? '0';
      this.tops.push(o.roofs?.[n] ?? 0);
    });
  }
  // A covered street that crosses the line is whole in both files, so the second one is left out.
  covers(o: Square, at: (x: number, y: number) => Point) {
    for (const line of o.a ?? [])
      for (const Q of runs(un(line).map(([x, y]) => at(x, y)))) {
        const same = (this.o.a ?? []).some((l) => Q.every(([x, y]) => onLine(un(l), x, y)));
        if (!same) (this.o.a ??= []).push(toLine(Q));
      }
  }
  // What the map says about the looks of building n goes with it to its new place.
  look(o: Square, n: number) {
    const c = o.c?.find((q) => q[0] === n);
    if (c) (this.o.c ??= []).push([this.o.b.length, c[1], c[2], c[3]]);
  }
  // What only a town of its own knows. Its buildings came first, so they kept their places in the list.
  keep(o: Square) {
    Object.assign(this.o, o.s && { s: o.s }, o.g && { g: o.g });
    this.years = o.y ?? [];
  }
  // Cut at the edge of this square, as the pipeline does, so that each piece follows the ground it lies on.
  streets(o: Square, at: (x: number, y: number) => Point, fresh: [string, Point[]][]) {
    this.asked ||= o.sw !== undefined;
    for (const [n, [w, name, path, line]] of o.r.entries()) {
      const key = `${w} ${path} ${o.names[name]}`,
        P = un(line).map(([x, y]) => at(x, y));
      for (const Q of runs(P)) {
        if (this.known(key, Q)) continue;
        fresh.push([key, Q]);
        this.o.r.push([w, this.name(o.names[name]), path, toLine(Q)]);
        this.walks.push(o.sw?.[n] ?? '0');
      }
    }
  }
  name(text: string) {
    const n = this.o.names.indexOf(text);
    return n < 0 ? this.o.names.push(text) - 1 : n;
  }
  // Whether another county brought this street already: every point lies on it.
  known(key: string, Q: Point[]) {
    const have = this.roads.get(key);
    return !!have && Q.every(([x, y]) => have.some((P) => onLine(P, x, y)));
  }
  places(o: Square, at: (x: number, y: number) => Point) {
    for (const [x, y, name, kind] of o.p) {
      const [u, v] = at(x, y);
      if (!this.holds(u + this.X, v + this.Y)) continue;
      if (this.o.p.some((q) => q[2] === name && q[3] === kind && Math.hypot(q[0] - u, q[1] - v) < 30)) continue;
      this.o.p.push([Math.round(u), Math.round(v), name, kind]);
    }
    const homes = (o.v ?? []).flatMap(([x, y, ...rest]): TaxRecord[] => {
      const [u, v] = at(x, y);
      return this.holds(u + this.X, v + this.Y) ? [[Math.round(u), Math.round(v), ...rest]] : [];
    });
    if (homes.length) (this.o.v ??= []).push(...homes);
  }
  // side: whose trees these are, null when nobody else has any here. They stand on a grid of 2 m.
  trees(o: Square, at: (x: number, y: number) => Point, side: number | null) {
    for (let n = 0; n + 1 < o.t.length; n += 2) {
      const [x, y] = at(o.t[n] * 2 + 1, o.t[n + 1] * 2 + 1),
        X = x + this.X,
        Y = y + this.Y;
      if (!this.holds(X, Y)) continue;
      if (side !== null) {
        const owner = this.whose(X, Y);
        if (owner >= 0 && owner !== side) continue;
      }
      this.o.t.push(x >> 1, y >> 1);
    }
  }
  // before: what the counties added earlier had looked at. Of two scans of one spot the first counts.
  scan({ scan }: Square, at: (x: number, y: number) => Point, before: Square['scan']) {
    if (!scan) return;
    const all = (this.o.scan ??= { boxes: [], trees: [], flown: scan.flown });
    if (all.flown !== scan.flown) all.flown = undefined;
    for (const [x0, y0, x1, y1] of scan.boxes) all.boxes.push([...at(x0, y0), ...at(x1, y1)]);
    for (let n = 0; n + 3 < scan.trees.length; n += 4) {
      const [x, y] = at(scan.trees[n], scan.trees[n + 1]);
      if (this.holds(x + this.X, y + this.Y) && !looked(before, x, y))
        all.trees.push(x, y, scan.trees[n + 2], scan.trees[n + 3]);
    }
  }
  water(o: Square, by: Shift, { i, j }: Part) {
    if (o.water) (this.o.water ??= []).push(...waterAt(o.water, by, i, j, this.X, this.Y));
  }
  done(): Square {
    const { o, walls, tops } = this;
    if (o.scan) o.t = o.t.filter((_, n) => !looked(o.scan, o.t[n & ~1] * 2 + 1, o.t[n | 1] * 2 + 1));
    if (/[^0]/.test(walls)) o.w = walls;
    if (this.asked) o.sw = this.walks.join('');
    if (this.years.length) o.y = o.b.map((_, n) => this.years[n] ?? 0);
    if (tops.some((t) => t !== 0)) o.roofs = tops;
    o.used = [...this.used].sort().join();
    return o;
  }
}
const WHOLE: Box = [0, 0, S, S];
// The pieces of a line inside the square.
function runs(P: Point[]) {
  const out: Point[][] = [];
  let open: Point[] | null = null;
  for (let i = 0; i + 1 < P.length; i++) {
    const [a, b] = [P[i], P[i + 1]],
      cut = inBox(a, b, WHOLE);
    if (!cut || cut[0] === cut[1]) {
      open = null;
      continue;
    }
    const at = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    if (!open || cut[0] > 0) out.push((open = [at(cut[0])]));
    open.push(at(cut[1]));
    if (cut[1] < 1) open = null;
  }
  return out;
}
// Back to a first point and steps, in tenths of a metre.
function toLine(P: Point[]): Road[3] {
  const out: number[] = [];
  let px = 0,
    py = 0;
  for (const [x, y] of P) {
    const a = Math.round(x * 10),
      b = Math.round(y * 10);
    out.push(a - px, b - py);
    px = a;
    py = b;
  }
  return out;
}
// The square i_j of this page. sides: the counties in it, the one whose squares are this page's own first. around: every county that is here,
// with the squares that say how high the ground is, see sources().
export function merge(i: number, j: number, sides: Side[], around = sides): Square {
  const s = new Seam(i, j, sides, around);
  sides.forEach((side, n) => {
    s.add(side, n, sides.length < 2);
  });
  return s.done();
}
const shot = (p: Part) => !!p.o.used?.split(',').includes('photo');
// The picture of its ground, each side's from its own pictures. An aerial photo shows both sides of a line, so it is not cut there.
export function ground(i: number, j: number, sides: Side[]): T.Texture {
  const fine = sides.some((s) => s.parts.some(shot)),
    N = fine ? 512 : 256,
    k = N / S,
    c = document.createElement('canvas'),
    g = c.getContext('2d');
  c.width = c.height = N;
  if (!g) throw Error('This browser cannot draw a canvas');
  g.fillStyle = '#7c8258'; // the pipeline's colour for open land
  g.fillRect(0, 0, N, N);
  const X = (x: number) => (x - i * S) * k,
    Y = (y: number) => N - (y - j * S) * k;
  // Pictures lie upside down in memory, as the graphics chip wants them: see texture() in net.ts. One painted here, as in square.ts, does not.
  const lay = (side: Side, p: Part) => {
    const image: unknown = p.x?.image,
      [x0, y0] = put(side.by, p.i * S, p.j * S),
      [x1, y1] = put(side.by, (p.i + 1) * S, (p.j + 1) * S),
      a = Math.floor(X(x0)),
      b = Math.ceil(X(x1)),
      top = Math.floor(Y(y1)),
      low = Math.ceil(Y(y0));
    if (image instanceof HTMLCanvasElement) g.drawImage(image, a, top, b - a, low - top);
    if (!(image instanceof ImageBitmap)) return;
    g.save();
    g.translate(0, low);
    g.scale(1, -1);
    g.drawImage(image, a, 0, b - a, low - top);
    g.restore();
  };
  // First everything, the first side on top, so that no spot stays empty. Then each on its own land.
  for (const s of [...sides].reverse()) for (const p of s.parts) lay(s, p);
  if (sides.length > 1)
    for (const s of sides) {
      g.save();
      g.beginPath();
      for (const P of s.border) {
        P.forEach(([x, y], n) => {
          if (n) g.lineTo(X(x), Y(y));
          else g.moveTo(X(x), Y(y));
        });
        g.closePath();
      }
      g.clip('evenodd');
      for (const p of s.parts) lay(s, p);
      g.restore();
    }
  for (const s of sides) for (const p of s.parts) if (shot(p)) lay(s, p);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
