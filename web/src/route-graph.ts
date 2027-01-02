// The streets of one or more counties as one network, and the quickest way through it. No page, no three.js and no waiting: route-worker.ts
// runs it beside the game. The times are without traffic, and the speeds below are estimates: see issue 21.
import { USE } from './ways-file.ts';
import type { RoadsPart, WaysPart } from './ways-file.ts';
import type { Point } from './types.ts';

export type By = 'walk' | 'bike' | 'drive';
// seconds, metres, and the line [x, y, x, y, ...] in metres from the origin of the first file.
export interface Way {
  seconds: number;
  metres: number;
  line: number[];
}
// Which pieces run through each square of CELL metres, row by row from the south-west, so that a spot finds its street quickly.
interface Cells {
  west: number;
  south: number;
  wide: number;
  high: number;
  first: Int32Array; // where the list of a square begins in `piece`
  piece: Int32Array;
}
const CELL = 250;
export interface Graph {
  origin: Point;
  x: Float64Array;
  y: Float64Array;
  a: Int32Array; // the first end of each piece of street
  b: Int32Array;
  metres: Float64Array;
  kind: string[]; // of each road, so kind[road[piece]]
  limit: number[];
  road: Uint16Array;
  use: Uint8Array;
  past: Uint16Array; // 0 in a square. On a main road one more than the crossings it passes, see RoadsPart
  first: Int32Array; // where the list of a crossing begins in `next`
  next: Int32Array; // pieces that meet at a crossing, twice their number, and one more when the crossing is their second end
  cells: Cells;
}

const EARTH = 6378137,
  RAD = Math.PI / 180,
  flat = ([lat, lon]: Point) => ({
    k: Math.cos(lat * RAD),
    x: EARTH * lon * RAD,
    y: EARTH * Math.asinh(Math.tan(lat * RAD)),
  });
// [lat, lon] to metres from the origin. The same sums as in geo.ts, which needs the whole game.
export const metresFrom = (origin: Point, spot: Point): Point => {
  const o = flat(origin),
    s = flat(spot);
  return [(s.x - o.x) * o.k, (s.y - o.y) * o.k];
};

export type Part = WaysPart | RoadsPart;
const isMain = (f: Part): f is RoadsPart => 'past' in f;
// What a crossing at the side of a square is known by in every other square that has it.
function signsOf(f: Part) {
  const signs = f.edge.map(([node, lat, lon]): [node: number, sign: string] => [node, `${lat},${lon}`]);
  if (isMain(f)) return signs;
  const county = f.origin.join(),
    [nodes, numbers] = f.seam;
  let node = 0,
    number = 0;
  for (let i = 0; i < nodes.length; i++) {
    node += nodes[i];
    number += numbers[i];
    signs.push([node, `${county}:${number}`]);
  }
  return signs;
}
// The crossings of the main roads are also in the squares, at the very same metre. So a trip gets from one to the other.
class Spots {
  declare all: Map<string, Map<string, number>>;
  constructor() {
    this.all = new Map();
  }
  // nodes: what each crossing of this part is called so far, from 1 on, 0 for not yet. first: the number of its first one.
  meet(f: Part, nodes: Int32Array, first: number) {
    const county = f.origin.join(),
      known = this.all.get(county) ?? new Map<string, number>(),
      apart = new Set<number>();
    if (isMain(f)) {
      let n = 0;
      for (const step of f.apart) apart.add((n += step));
      this.all.set(county, known);
    } else if (!known.size) return;
    let x = 0,
      y = 0;
    for (let n = 0; n < nodes.length; n++) {
      x += f.x[n];
      y += f.y[n];
      const spot = `${x},${y}`;
      if (!isMain(f)) nodes[n] ||= (known.get(spot) ?? -1) + 1;
      else if (!apart.has(n)) known.set(spot, nodes[n] ? nodes[n] - 1 : first + n);
    }
  }
}
// One network of these squares, which may be of several counties. A crossing that is in two squares of a county has the same number in both. A
// street that goes on in the next county has its two ends in the files of both, at the same spot. origin: what the metres count from.
export function graphOf(all: Part[], origin: Point = all[0].origin): Graph {
  const files = [...all.filter(isMain), ...all.filter((f) => !isMain(f))], // the squares look for the main roads
    spots = new Spots();
  const nodes = files.reduce((n, f) => n + f.x.length, 0),
    pieces = files.reduce((n, f) => n + f.from.length, 0),
    g: Graph = {
      origin,
      x: new Float64Array(nodes),
      y: new Float64Array(nodes),
      a: new Int32Array(pieces),
      b: new Int32Array(pieces),
      metres: new Float64Array(pieces),
      kind: [],
      limit: [],
      road: new Uint16Array(pieces),
      use: new Uint8Array(pieces),
      past: new Uint16Array(pieces),
      first: new Int32Array(nodes + 1),
      next: new Int32Array(2 * pieces),
      cells: { west: 0, south: 0, wide: 0, high: 0, first: new Int32Array(1), piece: new Int32Array(0) },
    },
    border = new Map<string, number>(), // crossings by their sign
    known = new Map<string, number>(), // where the roads of a county begin in `kind`
    o = flat(origin);
  let n = 0,
    p = 0;
  for (const f of files) {
    const mine = flat(f.origin),
      zoom = o.k / mine.k,
      dx = (mine.x - o.x) * o.k,
      dy = (mine.y - o.y) * o.k,
      name = new Int32Array(f.x.length), // its number in the whole network
      county = (isMain(f) ? 'main ' : '') + f.origin.join(),
      roads = known.get(county) ?? g.kind.length;
    const signs = signsOf(f);
    for (const [node, sign] of signs) {
      const there = border.get(sign);
      if (there !== undefined) name[node] = there + 1;
    }
    spots.meet(f, name, n);
    for (const [node, sign] of signs) border.set(sign, name[node] ? name[node] - 1 : n + node);
    let x = 0,
      y = 0,
      at = 0;
    for (let i = 0; i < f.x.length; i++) {
      x += f.x[i];
      y += f.y[i];
      g.x[n + i] = x * zoom + dx;
      g.y[n + i] = y * zoom + dy;
      name[i] = name[i] ? name[i] - 1 : n + i;
    }
    for (let i = 0; i < f.from.length; i++, p++) {
      at += f.from[i];
      const to = at + f.to[i];
      g.a[p] = name[at];
      g.b[p] = name[to];
      g.metres[p] = Math.hypot(g.x[n + at] - g.x[n + to], g.y[n + at] - g.y[n + to]) / zoom + f.more[i];
      g.road[p] = roads + f.road[i];
      g.use[p] = f.use[i];
      if (isMain(f)) g.past[p] = f.past[i] + 1;
    }
    if (!known.has(county))
      for (const [kind, limit] of f.roads) {
        g.kind.push(f.kinds[kind]);
        g.limit.push(limit);
      }
    known.set(county, roads);
    n += f.x.length;
  }
  link(g);
  g.cells = cellsOf(g);
  return g;
}
function link({ a, b, first, next }: Graph) {
  for (const ends of [a, b]) for (const n of ends) first[n + 1]++;
  for (let n = 1; n < first.length; n++) first[n] += first[n - 1];
  const at = first.slice();
  for (let p = 0; p < a.length; p++) {
    next[at[a[p]]++] = 2 * p;
    next[at[b[p]]++] = 2 * p + 1;
  }
}
function cellsOf({ x, y, a, b, past }: Graph): Cells {
  const west = x.reduce((least, v) => Math.min(least, v), 0),
    south = y.reduce((least, v) => Math.min(least, v), 0),
    wide = Math.floor((x.reduce((most, v) => Math.max(most, v), 0) - west) / CELL) + 1,
    high = Math.floor((y.reduce((most, v) => Math.max(most, v), 0) - south) / CELL) + 1,
    first = new Int32Array(wide * high + 1);
  const each = (f: (cell: number, piece: number) => void) => {
    for (let p = 0; p < a.length; p++) {
      if (past[p]) continue; // those are drawn as straight lines, so nobody finds their own street by them
      const ax = Math.floor((x[a[p]] - west) / CELL),
        bx = Math.floor((x[b[p]] - west) / CELL),
        ay = Math.floor((y[a[p]] - south) / CELL),
        by = Math.floor((y[b[p]] - south) / CELL);
      for (let j = Math.min(ay, by); j <= Math.max(ay, by); j++)
        for (let i = Math.min(ax, bx); i <= Math.max(ax, bx); i++) f(j * wide + i, p);
    }
  };
  each((cell) => first[cell + 1]++);
  for (let c = 1; c < first.length; c++) first[c] += first[c - 1];
  const at = first.slice(),
    piece = new Int32Array(first[wide * high]);
  each((cell, p) => (piece[at[cell]++] = p));
  return { west, south, wide, high, first, piece };
}

// Kilometres an hour where the map gives no limit, and the part of a limit that people really drive, lights and bends included.
const CAR: Partial<Record<string, number>> = {
    motorway: 90,
    motorway_link: 45,
    trunk: 85,
    trunk_link: 40,
    primary: 65,
    primary_link: 30,
    secondary: 55,
    secondary_link: 25,
    tertiary: 40,
    tertiary_link: 20,
    unclassified: 25,
    residential: 25,
    living_street: 10,
    service: 15,
  },
  OF_LIMIT = 0.8,
  WALK = 80 / 60, // metres a second, as in nearby.ts
  STAIRS = 0.6,
  BIKE = 4.4,
  PUSHED = WALK, // on a footway
  WAIT = { walk: 2, bike: 1, drive: 0.5 }, // seconds lost at each crossing
  FASTEST = { walk: WALK, bike: BIKE, drive: 40 }; // never faster than this, in metres a second
const kmh = (n: number) => n / 3.6;
function speed(by: By, kind: string, limit: number): number {
  if (by !== 'drive' && kind === 'steps') return STAIRS;
  if (by === 'walk') return WALK;
  if (by === 'bike') return kind === 'footway' || kind === 'pedestrian' ? PUSHED : BIKE;
  return Math.min(FASTEST.drive, kmh(limit ? limit * OF_LIMIT : (CAR[kind] ?? 15)));
}
// Which bits of `use` allow a piece of street forward, backward, and only for those who have to be there.
const MAY: Record<By, [ahead: number, back: number, own: number]> = {
  walk: [USE.foot, USE.foot, USE.footPrivate],
  bike: [USE.bike, USE.bikeBack, USE.footPrivate],
  drive: [USE.car, USE.carBack, USE.carPrivate],
};

// A spot on a piece of street. part: how far along it, 0 to 1. gap: metres from where someone stands to the street.
interface On {
  piece: number;
  part: number;
  gap: number;
}
const FAR = 1000, // metres. Further from any street than this there is no way
  BESIDE = { beside: 25, count: 6 }, // metres. Streets this much further than the closest count too, such as the other side of a divided road
  // When those lead nowhere, as in a car park with its exits missing from the map. An airport or a campus can be large, and there one parks
  // and walks the rest.
  AROUND = { walk: { beside: 50, count: 40 }, bike: { beside: 50, count: 40 }, drive: { beside: 500, count: 400 } };
// The pieces in the squares that lie `ring` squares away from the one of this spot.
function* around({ west, south, wide, high, first, piece }: Cells, [x, y]: Point, ring: number) {
  const ci = Math.floor((x - west) / CELL),
    cj = Math.floor((y - south) / CELL);
  for (let j = Math.max(0, cj - ring); j <= Math.min(high - 1, cj + ring); j++) {
    const step = Math.abs(j - cj) === ring || !ring ? 1 : 2 * ring;
    for (let i = ci - ring; i <= ci + ring; i += step)
      if (i >= 0 && i < wide) yield* piece.subarray(first[j * wide + i], first[j * wide + i + 1]);
  }
}
// The streets next to a spot that this way of travel may use.
function near(g: Graph, by: By, at: Point, { beside, count } = BESIDE): On[] {
  const [ahead, back] = MAY[by],
    [x, y] = at,
    found = new Map<number, On>();
  let close = FAR;
  for (let ring = 0; (ring - 1) * CELL <= close + beside; ring++)
    for (const p of around(g.cells, at, ring)) {
      if (!(g.use[p] & (ahead | back))) continue;
      const ax = g.x[g.a[p]],
        ay = g.y[g.a[p]],
        dx = g.x[g.b[p]] - ax,
        dy = g.y[g.b[p]] - ay,
        part = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))),
        gap = Math.hypot(ax + dx * part - x, ay + dy * part - y);
      if (gap > close + beside) continue;
      if (gap <= FAR) close = Math.min(close, gap);
      found.set(p, { piece: p, part, gap });
    }
  return [...found.values()]
    .filter((o) => o.gap <= Math.min(FAR, close + beside))
    .sort((a, b) => a.gap - b.gap || a.piece - b.piece)
    .slice(0, count);
}

// The closest first. A crossing can be in it twice: the second time it is done already.
class Queue {
  declare cost: number[];
  declare node: number[];
  constructor() {
    this.cost = [];
    this.node = [];
  }
  push(cost: number, node: number) {
    let i = this.cost.length;
    while (i) {
      const up = (i - 1) >> 1;
      if (this.cost[up] <= cost) break;
      this.cost[i] = this.cost[up];
      this.node[i] = this.node[up];
      i = up;
    }
    this.cost[i] = cost;
    this.node[i] = node;
  }
  // Takes the closest out and returns it. Ask only while there is one.
  pop(): number {
    const top = this.node[0],
      cost = this.cost.pop() ?? 0,
      node = this.node.pop() ?? 0,
      n = this.cost.length;
    if (!n) return top;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c + 1 < n && this.cost[c + 1] < this.cost[c]) c++;
      if (c >= n || this.cost[c] >= cost) break;
      this.cost[i] = this.cost[c];
      this.node[i] = this.node[c];
      i = c;
    }
    this.cost[i] = cost;
    this.node[i] = node;
    return top;
  }
}

// Private streets someone may use because the trip starts or ends there: those that hang together with one of these spots.
function ownStreets(g: Graph, by: By, spots: On[]): Set<number> {
  const own = MAY[by][2],
    mine = new Set<number>(),
    todo = spots.map((s) => s.piece).filter((p) => g.use[p] & own);
  for (let p = todo.pop(); p !== undefined; p = todo.pop()) {
    if (mine.has(p)) continue;
    mine.add(p);
    for (const n of [g.a[p], g.b[p]]) {
      const here = [...g.next.subarray(g.first[n], g.first[n + 1])].map((e) => e >> 1);
      if (here.every((q) => g.use[q] & own)) todo.push(...here); // where a public street begins, it ends
    }
  }
  return mine;
}

// A street next to a goal, and the quickest way to it so far. n: the crossing it comes from. s: when it never left the street it began on,
// the place of that one in the list.
interface End {
  on: On;
  seconds: number;
  n: number;
  s: number;
}
const quickest = (ends: End[]) => ends.reduce((least, e) => Math.min(least, e.seconds), Infinity);
// Seconds for a whole piece in one direction, Infinity when it may not be used that way. entry: as in `next`. mine: the private streets that
// may be used, null for all.
// turned: for a way that is looked for from its end.
function costs(g: Graph, by: By, mine: Set<number> | null, turned = false) {
  const [there, here, own] = MAY[by],
    [ahead, back] = turned ? [here, there] : [there, here],
    pace = g.kind.map((kind, r) => speed(by, kind, g.limit[r]));
  return (entry: number) => {
    const p = entry >> 1,
      use = g.use[p];
    if (!(use & (entry & 1 ? back : ahead)) || (use & own && mine && !mine.has(p))) return Infinity;
    return g.metres[p] / pace[g.road[p]] + Math.max(0, g.past[p] - 1) * WAIT[by];
  };
}
const share = (cost: number, part: number) => (part ? cost * part : 0); // not NaN for none of a street that is closed
// The ends, and for each crossing those that are next to it and the seconds still to go from there.
function arrivals(g: Graph, cost: (entry: number) => number, begin: On[], goals: On[][]) {
  const at = new Map<number, [end: End, seconds: number][]>(),
    note = (n: number, end: End, seconds: number) => {
      const here = at.get(n);
      if (here) here.push([end, seconds]);
      else at.set(n, [[end, seconds]]);
    };
  const ends = goals.map((spots) =>
    spots.map((on): End => {
      const end: End = { on, seconds: Infinity, n: -1, s: -1 },
        { piece, part, gap } = on;
      note(g.a[piece], end, share(cost(2 * piece), part) + gap / WALK);
      note(g.b[piece], end, share(cost(2 * piece + 1), 1 - part) + gap / WALK);
      begin.forEach((s, i) => {
        if (s.piece !== piece) return;
        const back = part < s.part ? 1 : 0,
          seconds = share(cost(2 * piece + back), Math.abs(part - s.part)) + (s.gap + gap) / WALK;
        if (seconds < end.seconds) {
          end.seconds = seconds;
          end.s = i;
        }
      });
      return end;
    }),
  );
  return { ends, at };
}

// The quickest way from one spot to each of these, null where there is none or it takes longer than `most` seconds. Spots are metres from
// the origin of the network. Private streets count only near both ends. When no street leads on at all, as on some school grounds, it is
// looked for again over the private ones and from streets a bit further away. Not for what is only too far: that could jump over a river.
// back: the other way round, from each of these to the spot, with one question for all of them.
export function ways(g: Graph, by: By, from: Point, to: Point[], most = Infinity, back = false): (Way | null)[] {
  const { found, everywhere } = search(g, by, from, to, most, false, back),
    rest = to.filter((_, i) => !found[i]);
  if (!rest.length || !everywhere) return found;
  const more = search(g, by, from, rest, most, true, back).found[Symbol.iterator]();
  return found.map((w) => w ?? more.next().value ?? null);
}
// everywhere: whether it looked at every street that can be reached, so that what was not found cannot be.
function search(
  g: Graph,
  by: By,
  from: Point,
  to: Point[],
  most: number,
  all: boolean,
  back: boolean,
): { found: (Way | null)[]; everywhere: boolean } {
  const reachOut = all ? AROUND[by] : BESIDE,
    begin = near(g, by, from, reachOut),
    goals = to.map((t) => near(g, by, t, reachOut)),
    cost = costs(g, by, all ? null : ownStreets(g, by, [...begin, ...goals.flat()]), back),
    { ends, at } = arrivals(g, cost, begin, goals),
    time = new Float64Array(g.x.length).fill(Infinity),
    came = new Int32Array(g.x.length), // the entry of `next` that led here, or -1 - its place in `begin`
    done = new Uint8Array(g.x.length),
    line = new Queue(),
    only = to.length === 1 ? to[0] : null;
  // At least this long to go. With one goal, streets that lead away from it wait their turn. 0.97: metres of two counties differ a little.
  const left = (n: number) => (only ? (Math.hypot(g.x[n] - only[0], g.y[n] - only[1]) / FASTEST[by]) * 0.97 : 0);
  const reach = (n: number, seconds: number, how: number) => {
    if (seconds >= time[n]) return;
    time[n] = seconds;
    came[n] = how;
    line.push(seconds + left(n), n);
  };
  const leave = (n: number) => {
    const first = g.first[n],
      end = g.first[n + 1],
      seconds = time[n] + (end - first > 2 ? WAIT[by] : 0);
    for (let k = first; k < end; k++) {
      const entry = g.next[k],
        m = entry & 1 ? g.a[entry >> 1] : g.b[entry >> 1];
      if (!done[m]) reach(m, seconds + cost(entry), entry);
    }
  };
  const arrive = (n: number, here: [end: End, seconds: number][]) => {
    for (const [end, seconds] of here)
      if (time[n] + seconds < end.seconds) {
        end.seconds = time[n] + seconds;
        end.n = n;
      }
  };
  begin.forEach(({ piece, part, gap }, i) => {
    reach(g.b[piece], gap / WALK + share(cost(2 * piece), 1 - part), -1 - i);
    reach(g.a[piece], gap / WALK + share(cost(2 * piece + 1), part), -1 - i);
  });
  // Nothing further away than the last goal can still matter.
  const last = () => Math.min(most, Math.max(...ends.map(quickest)));
  let limit = last();
  while (line.cost.length && line.cost[0] < limit) {
    const n = line.pop();
    if (done[n]) continue;
    done[n] = 1;
    const here = at.get(n);
    if (here) {
      arrive(n, here);
      limit = last();
    }
    leave(n);
  }
  const found = ends.map((spots) => {
    const seconds = quickest(spots),
      end = spots.find((e) => e.seconds === seconds);
    return end && seconds < Infinity && seconds <= most ? { seconds, ...drawn(g, begin, came, end) } : null;
  });
  return { found, everywhere: !line.cost.length };
}
// The line of a way that was found, and its length.
function drawn(g: Graph, begin: On[], came: Int32Array, { on, n: last, s }: End) {
  const spot = ({ piece: p, part }: On): Point => [
      g.x[g.a[p]] + (g.x[g.b[p]] - g.x[g.a[p]]) * part,
      g.y[g.a[p]] + (g.y[g.b[p]] - g.y[g.a[p]]) * part,
    ],
    rest = (o: On, n: number) => g.metres[o.piece] * (n === g.a[o.piece] ? o.part : 1 - o.part) + o.gap;
  if (last < 0) {
    const from = begin[s];
    return {
      metres: g.metres[on.piece] * Math.abs(from.part - on.part) + from.gap + on.gap,
      line: [...spot(from), ...spot(on)],
    };
  }
  const points = [spot(on)];
  let n = last,
    metres = rest(on, n);
  for (; came[n] >= 0; n = came[n] & 1 ? g.b[came[n] >> 1] : g.a[came[n] >> 1]) {
    points.push([g.x[n], g.y[n]]);
    metres += g.metres[came[n] >> 1];
  }
  const from = begin[-1 - came[n]];
  points.push([g.x[n], g.y[n]], spot(from));
  return { metres: metres + rest(from, n), line: points.reverse().flat() };
}
