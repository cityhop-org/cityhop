// Where one area ends and the next begins: counties, cities and towns, zip codes. Only numbers, no page: border-lines.ts draws what comes out.
// Neighbours share their border point for point, so each line is in the files twice, and a city often ends where its county does. Here every
// border is cut into short pieces, and a piece that lies on one that is already there is left out. The first kind in KINDS wins.
import type { Border, MapFile } from './formats.ts';
import type { Point } from './types.ts';
import { awayFrom, counties, countyAt, now, unpack } from './county.ts';
// The same names as their switches in sources.ts. highs: districts that only have high schools, over those for the younger ones. They go with
// the switch for districts, see switchOf. uppers, middles, firsts: school zones of each level, which share a switch too.
export const KINDS = ['counties', 'districts', 'highs', 'uppers', 'middles', 'firsts', 'cities', 'zips'] as const;
export type Kind = (typeof KINDS)[number];
export const isZone = (k: Kind) => k === 'uppers' || k === 'middles' || k === 'firsts';
export function switchOf(k: Kind) {
  if (isZone(k)) return 'zones';
  return k === 'highs' ? 'districts' : k;
}
export type Box = [x0: number, y0: number, x1: number, y1: number];
export interface Area {
  name: string;
  rings: Point[][];
  box: Box;
}
export type Areas = Partial<Record<Kind, Area[]>>;
// Consecutive points of one border. from: how far along its ring the first one is, so that dashes go on from one piece of the map to the next.
export interface Run {
  kind: Kind;
  from: number;
  points: Point[];
}
const PIECE = 24, // metres, the longest piece
  TWICE = 3, // the same border in two files, or of two neighbours, is rounded to metres
  // Borders of two kinds that are meant to be one differ by this much, because the Census makes each simpler by itself.
  // Zones of one level come from people who draw each by itself.
  DRAWN = 12,
  MEANT = 30,
  // How far beside a line to look for what lies there. Farther than MEANT when it is about all kinds at once.
  BESIDE = 4,
  LEAST = 72, // shorter than this, what sticks out beside another line is a leftover and no border
  CELL = 64;
const boxOf = (rings: Point[][]): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings)
    for (const [x, y] of r) {
      b[0] = Math.min(b[0], x);
      b[1] = Math.min(b[1], y);
      b[2] = Math.max(b[2], x);
      b[3] = Math.max(b[3], y);
    }
  return b;
};
export const area = (name: string, rings: Point[][]): Area => ({ name, rings, box: boxOf(rings) });
// "DeKalb" for DeKalb County, but "Orleans Parish" and "Baltimore city" in full: see pipeline/around.py.
export const countyName = (n: string) =>
  /( (Parish|Borough|Area|Municipality|Municipio|Island|Region|city)|^Carson City|^District of Columbia)$/.test(n)
    ? n
    : `${n} County`;
// Two files have the same area when it has the same name and about the same box. They may have made its border simpler in two ways.
const SAME = 400;
export const isKnown = (all: Area[], a: Area) =>
  all.some((b) => b.name === a.name && b.box.every((v, i) => Math.abs(v - a.box[i]) < SAME));
const add = (all: Area[], a: Area) => {
  if (a.rings.length && !isKnown(all, a)) all.push(a);
};
// Those of several files. One that reaches into two counties is in the file of each.
export function joined(lists: Area[][]) {
  const all: Area[] = [];
  for (const l of lists) for (const a of l) add(all, a);
  return all;
}
// A county whose land is this close, in metres, is asked for its towns, zip codes and school districts too.
const BEYOND = 1500;
// Which counties' files are needed: that of the one the rider is in, and of those whose land is close.
export function countiesNear({ x, y }: { x: number; y: number }) {
  const have = counties(),
    here = now.county ?? '';
  if (have.length < 2) return [here];
  const out = new Set([here]);
  for (let i = 0; i < 8; i++)
    out.add(countyAt(x + BEYOND * Math.sin((i * Math.PI) / 4), y + BEYOND * Math.cos((i * Math.PI) / 4)));
  return [...out].filter((c) => have.includes(c));
}
// The areas of some small maps, one for each county that is near, and zip codes as index.json.gz has them.
export function gather(maps: MapFile[], zips: Record<string, number[][]>, on: (k: Kind) => boolean): Areas {
  const out: Areas = {},
    borders = (list: Border[], name = (n: string) => n) => list.map(([n, , rings]) => area(name(n), rings.map(unpack)));
  // Counties are always there: where there is none, there is water, and no line.
  out.counties = [];
  for (const m of maps) for (const a of borders(m.counties, countyName)) add(out.counties, a);
  if (on('cities')) {
    out.cities = [];
    for (const m of maps) for (const a of borders(m.cities)) add(out.cities, a);
  }
  if (on('zips'))
    out.zips = Object.entries(zips).map(([z, rings]) =>
      area(
        z,
        rings.map((r) => Array.from({ length: r.length >> 1 }, (_, i): Point => [r[2 * i], r[2 * i + 1]])),
      ),
    );
  return out;
}
const isIn = ({ rings, box }: Area, x: number, y: number) => {
  if (x < box[0] || y < box[1] || x > box[2] || y > box[3]) return false;
  let hit = false;
  for (const P of rings)
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const a = P[i],
        b = P[j];
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
  return hit;
};
const size = ({ box: [a, b, c, d] }: Area) => (c - a) * (d - b);
// The area of a kind at a spot. The smallest one, since a town can lie inside another.
export function areaAt(list: Area[] | undefined, x: number, y: number): Area | null {
  let best: Area | null = null;
  for (const a of list ?? []) if (isIn(a, x, y) && (!best || size(a) < size(best))) best = a;
  return best;
}
// How far a spot is from the border of an area, in metres.
export const toBorder = (a: Area, x: number, y: number) => awayFrom(a.rings, x, y).edge;
// An area as one box sees it: only the edges that count for a spot in that box, [x, y, x, y] one after another. Most have thousands elsewhere.
interface Slice {
  size: number;
  edges: number[];
}
function slice(a: Area, [x0, y0, , y1]: Box): Slice {
  const edges: number[] = [];
  for (const P of a.rings)
    for (let i = 1; i < P.length; i++) {
      const [ax, ay] = P[i - 1],
        [bx, by] = P[i];
      if (ay > y0 !== by > y0 || ay > y1 !== by > y1 || (ay > y0 && ay <= y1))
        if (Math.max(ax, bx) > x0) edges.push(ax, ay, bx, by);
    }
  return { size: size(a), edges };
}
function within(list: Slice[], x: number, y: number): Slice | null {
  let best: Slice | null = null;
  for (const s of list) {
    if (best && s.size >= best.size) continue;
    const { edges } = s;
    let hit = false;
    for (let i = 0; i < edges.length; i += 4)
      if (
        edges[i + 1] > y !== edges[i + 3] > y &&
        x < ((edges[i + 2] - edges[i]) * (y - edges[i + 1])) / (edges[i + 3] - edges[i + 1]) + edges[i]
      )
        hit = !hit;
    if (hit) best = s;
  }
  return best;
}
interface Piece {
  a: Point;
  b: Point;
  at: number;
  kind: Kind;
}
const along = (p: Piece, q: Piece) => {
  const a = p.b[0] - p.a[0],
    b = p.b[1] - p.a[1],
    c = q.b[0] - q.a[0],
    d = q.b[1] - q.a[1];
  // Two kinds were made simpler apart, so a corner of one is often a curve of the other.
  return Math.abs(a * c + b * d) > (p.kind === q.kind ? 0.95 : 0.7) * Math.hypot(a, b) * Math.hypot(c, d);
};
// Whether the middle of a piece is on another one. DRAWN is half a piece long, so for zones only what lies beside it counts: what comes after
// its end is the same line going on.
function isOn(p: Piece, q: Piece, x: number, y: number) {
  if (p.kind !== q.kind) return off(q, x, y) < MEANT;
  if (off(q, x, y) < TWICE) return true;
  const t = share(q, x, y);
  return isZone(p.kind) && t >= 0 && t <= 1 && off(q, x, y) < DRAWN;
}
// How far along a piece a spot is: 0 at its start, 1 at its end.
function share({ a, b }: Piece, x: number, y: number) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  return ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1);
}
function off(p: Piece, x: number, y: number) {
  const { a, b } = p,
    t = Math.max(0, Math.min(1, share(p, x, y)));
  return Math.hypot(a[0] + (b[0] - a[0]) * t - x, a[1] + (b[1] - a[1]) * t - y);
}
// Pieces by where they are, to find one that lies on another.
class Laid {
  declare cells: Map<string, Piece[]>;
  declare size: number; // of a cell, no less than the longest piece
  constructor(size: number) {
    this.cells = new Map();
    this.size = size;
  }
  put(p: Piece) {
    const k = this.cell((p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2),
      list = this.cells.get(k);
    if (list) list.push(p);
    else this.cells.set(k, [p]);
  }
  cell(x: number, y: number) {
    return `${Math.floor(x / this.size)}_${Math.floor(y / this.size)}`;
  }
  // Whether a piece lies along one that is there already, and so means the same line.
  has(p: Piece) {
    const x = (p.a[0] + p.b[0]) / 2,
      y = (p.a[1] + p.b[1]) / 2;
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++)
        for (const q of this.cells.get(this.cell(x + i * this.size, y + j * this.size)) ?? [])
          if (along(p, q) && isOn(p, q, x, y)) return true;
    return false;
  }
}
// Calls f with each edge of a ring that may reach into a box, and how far along the ring it begins.
function eachEdge(P: Point[], [x0, y0, x1, y1]: Box, f: (a: Point, b: Point, from: number) => void) {
  let at = 0;
  for (let i = 1; i < P.length; i++) {
    const a = P[i - 1],
      b = P[i],
      across = Math.max(a[0], b[0]) > x0 && Math.min(a[0], b[0]) < x1,
      upright = Math.max(a[1], b[1]) > y0 && Math.min(a[1], b[1]) < y1;
    if (across && upright) f(a, b, at);
    at += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
}
// The borders inside a box, each once. piece: how finely they are cut, in metres.
export function dividing(areas: Areas, [x0, y0, x1, y1]: Box, on: (k: Kind) => boolean, piece = PIECE): Run[] {
  const cell = Math.max(CELL, piece),
    laid = new Laid(cell),
    out: Run[] = [],
    room = 2 * cell, // what lies just outside counts too, or a line would be drawn twice at the edge of the box
    reaches = ({ box: b }: Area, r: number) => b[0] < x1 + r && b[2] > x0 - r && b[1] < y1 + r && b[3] > y0 - r,
    wide: Box = [x0 - room - BESIDE, y0 - room - BESIDE, x1 + room + BESIDE, y1 + room + BESIDE],
    near = (k: Kind) => areas[k]?.filter((a) => reaches(a, room + BESIDE)) ?? [],
    land = near('counties').map((a) => slice(a, wide));
  for (const kind of KINDS) {
    if (!on(kind)) continue;
    const all = near(kind),
      here = all.map((a) => slice(a, wide)),
      fresh: Piece[] = [];
    // Another area on each side. At a coast there is none on one of them, and that is no border.
    const divides = ({ a, b }: Piece) => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]),
        nx = ((a[1] - b[1]) / l) * BESIDE,
        ny = ((b[0] - a[0]) / l) * BESIDE,
        x = (a[0] + b[0]) / 2,
        y = (a[1] + b[1]) / 2;
      return (
        within(here, x + nx, y + ny) !== within(here, x - nx, y - ny) &&
        within(land, x + nx, y + ny) !== null &&
        within(land, x - nx, y - ny) !== null
      );
    };
    const cut = (a: Point, b: Point, from: number) => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]),
        n = Math.ceil(l / piece);
      for (let i = 0; i < n; i++) {
        const spot = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
          p: Piece = { a: spot(i / n), b: spot((i + 1) / n), at: from + (l * i) / n, kind },
          x = (p.a[0] + p.b[0]) / 2,
          y = (p.a[1] + p.b[1]) / 2;
        if (x < x0 - room || x >= x1 + room || y < y0 - room || y >= y1 + room || laid.has(p) || !divides(p)) continue;
        laid.put(p);
        fresh.push(p);
      }
    };
    for (const { rings } of all) for (const P of rings) eachEdge(P, wide, cut);
    for (const r of chained(fresh, kind, kind === 'counties' ? 0 : LEAST))
      out.push(...inside(r, (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1));
  }
  return out;
}
const lengthOf = (P: Point[]) =>
  P.reduce((sum, [x, y], i) => sum + (i ? Math.hypot(x - P[i - 1][0], y - P[i - 1][1]) : 0), 0);
const isSpot = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
// Pieces that follow each other, as one line. Without what is too short to be one.
function chained(pieces: Piece[], kind: Kind, least: number): Run[] {
  const out: Run[] = [];
  let last: Run | null = null;
  for (const { a, b, at } of pieces) {
    const end = last?.points.at(-1);
    if (last && end && isSpot(end, a)) last.points.push(b);
    else out.push((last = { kind, from: at, points: [a, b] }));
  }
  return out.filter(({ points }) => lengthOf(points) >= least);
}
// Only the pieces whose middle is in the box: the others belong to the box beside it.
function inside({ kind, from, points }: Run, has: (x: number, y: number) => boolean): Run[] {
  const out: Run[] = [];
  let at = from,
    last: Run | null = null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (!has((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) last = null;
    else if (last) last.points.push(b);
    else out.push((last = { kind, from: at, points: [a, b] }));
    at += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return out;
}
// Where no area of a kind is, it is outside the other one.
export const called = (k: Kind, a: Area | null, other: Area | null): string => {
  if (a && isZone(k)) return `${a.name} zone`;
  if (a) return k === 'zips' ? `Zip ${a.name}` : a.name;
  if (k === 'highs' || isZone(k)) return ''; // the district for all grades says it
  return other ? `outside ${called(k, other, null)}` : '';
};
// What lies on the two sides of a line, as words, one line for each kind: [there, here]. Each kind that is the same on both sides is left
// out. here: the spot of the two that counts as this side. line: the kind of the line they are for, which has to differ.
export function sides(
  areas: Areas,
  there: Point,
  here: Point,
  on: (k: Kind) => boolean,
  line?: Kind,
): [there: string, here: string] {
  const words: [string[], string[]] = [[], []];
  // A sliver can lie between two lines. Then the spots are both past it, and say nothing about this one.
  if (line && areaAt(areas[line], ...there) === areaAt(areas[line], ...here)) return ['', ''];
  for (const k of KINDS) {
    if (!on(k)) continue;
    const a = areaAt(areas[k], ...there),
      b = areaAt(areas[k], ...here);
    if (a === b) continue;
    words[0].push(called(k, a, b));
    words[1].push(called(k, b, a));
  }
  return [words[0].filter(Boolean).join('\n'), words[1].filter(Boolean).join('\n')];
}
