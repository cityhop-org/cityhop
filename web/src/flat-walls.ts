// Where on the walls of its building a flat that sold lights up. The line of a flat (flat-rules.ts) gets a place on an outer wall, from
// window to window, and keeps it: the same on every floor, on every visit, and when sales of other lines come in. No public record says
// where a line is, so the place is a guess, and the card says so. Only numbers here; sold.ts makes the mesh.
import type { Building } from './formats.ts';
import type { Hull, Point } from './types.ts';
import { area, counterclockwise, inside } from './buildings/footprint.ts';
import { baysOf, loops } from './buildings/bays.ts';
import type { Wall } from './buildings/bays.ts';
import { indexOf, sideOf } from './flat-rules.ts';
import type { Side } from './flat-rules.ts';

const FLAT = 90, // square metres of a floor for each flat, with its share of stairs and halls. In New York's buildings whose sales show six lines or more, 99 in the middle
  TOUCH = 0.8, // metres: closer than this, a neighbour stands against the wall
  LOW = 1 / 3, // a neighbour lower than this share of the building does not take the wall from it
  WIDEST = 5, // windows
  FEWEST = 2;
// A stretch of wall with one window, or none where the wall is too short for one. up: how high a neighbour covers it, in metres above the sea.
interface Bay {
  a: Point;
  b: Point;
  window: boolean;
  up: number;
}
// A stretch where windows follow each other, also round a corner. at: which of its bays have a window.
interface Run {
  bays: Bay[];
  at: number[];
}
// The part of a run that belongs to one flat of each floor, and to the lines that share it when there are more than expected.
interface Arc {
  run: number;
  from: number;
  count: number;
}
export interface Place {
  arc: number;
  from: number; // the first window in its run
}
export interface Plan {
  runs: Run[];
  arcs: Arc[];
  perFloor: number; // from the size of the floor
  ring: Point[][]; // the outer walls
  centre: Point;
  street?: Point; // the way to it from the middle
}

// The highest neighbour that stands against the wall at (x, y), a little outside of it.
function against(near: Hull[], x: number, y: number, low: number) {
  let up = -Infinity;
  for (const q of near)
    if (q.top > Math.max(low, up) && x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1 && inside(q.P, x, y)) up = q.top;
  return up;
}
function baysAlong([a, b]: Wall, count: (l: number) => number, near: Hull[], low: number): Bay[] {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l = Math.hypot(dx, dy),
    n = count(l),
    parts = Math.max(1, n),
    on = (i: number): Point => (i === parts ? b : [a[0] + (dx * i) / parts, a[1] + (dy * i) / parts]);
  if (l < 0.05) return [];
  return Array.from({ length: parts }, (_, i) => {
    const u = (i + 0.5) / parts;
    return {
      a: on(i),
      b: on(i + 1),
      window: n > 0,
      up: near.length
        ? against(near, a[0] + dx * u + (dy / l) * TOUCH, a[1] + dy * u - (dx / l) * TOUCH, low)
        : -Infinity,
    };
  });
}
// The runs of a loop of walls. A wall that a neighbour takes ends one. In a loop without such a wall the run goes all the way round.
function runsOf(bays: Bay[], taken: number): Run[] {
  const free = (b: Bay) => b.up <= taken,
    stop = bays.findIndex((b) => !free(b)),
    line = stop < 0 ? bays : [...bays.slice(stop), ...bays.slice(0, stop)],
    runs: Run[] = [];
  let now: Run | null = null;
  for (const b of line) {
    if (!free(b)) {
      now = null;
      continue;
    }
    if (!now) runs.push((now = { bays: [], at: [] }));
    if (b.window) now.at.push(now.bays.length);
    now.bays.push(b);
  }
  return runs;
}
// Shares the flats of a floor out over the runs, longer ones first, so that no flat is half on the front and half on the back.
function arcsOf(runs: Run[], flats: number): Arc[] {
  const windows = runs.map((r) => r.at.length),
    shares = windows.map(() => 0),
    room = (i: number) => (shares[i] ? windows[i] / (shares[i] + 1) : windows[i] * 1e3);
  for (let n = 0; n < flats; n++) {
    let best = 0;
    for (let i = 1; i < runs.length; i++) if (room(i) > room(best)) best = i;
    shares[best]++;
  }
  return shares.flatMap((n, run) =>
    Array.from({ length: n }, (_, i): Arc => {
      const from = Math.round((i * windows[run]) / n);
      return { run, from, count: Math.round(((i + 1) * windows[run]) / n) - from };
    }),
  );
}
const WAY: Record<Exclude<Side, 'front' | 'rear'>, Point> = {
  north: [0, 1],
  south: [0, -1],
  east: [1, 0],
  west: [-1, 0],
};
function wayOf(side: Side, [x, y]: Point): Point {
  if (side === 'front') return [x, y];
  return side === 'rear' ? [-x, -y] : WAY[side];
}
const middle = ({ a, b }: Bay): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
// The arc that lies furthest to a side, for the few lines that are named after one.
function towards(p: Plan, side: Side) {
  const [x, y] = wayOf(side, p.street ?? [0, -1]),
    far = p.arcs.map(({ run, from, count }) => {
      const r = p.runs[run],
        m = middle(r.bays[r.at[from + (count >> 1)]]);
      return (m[0] - p.centre[0]) * x + (m[1] - p.centre[1]) * y;
    });
  return far.indexOf(Math.max(...far));
}
// own: the building, near: every building around it.
export function planOf(own: Hull, entry: Building, around: (Hull | null)[], street?: Point): Plan {
  const P = counterclockwise(own.P),
    near = around.filter(
      (q): q is Hull =>
        !!q &&
        q !== own &&
        q.x0 < own.x1 + TOUCH &&
        q.x1 > own.x0 - TOUCH &&
        q.y0 < own.y1 + TOUCH &&
        q.y1 > own.y0 - TOUCH,
    ),
    count = baysOf(entry),
    outer = loops(P).filter((l) => !l.yard),
    walls = outer.map((l) => l.walls.flatMap((w) => baysAlong(w, count, near, own.z))),
    clear = (taken: number, least: number) =>
      walls.flatMap((w) => runsOf(w, taken)).filter((r) => r.at.length >= least),
    open = clear(own.z + (own.top - own.z) * LOW, FEWEST),
    all = open.length ? open : clear(Infinity, 1),
    windows = all.reduce((n, r) => n + r.at.length, 0),
    perFloor = Math.max(1, Math.min(Math.round(area(P) / FLAT), Math.floor(windows / FEWEST)));
  const plan: Plan = {
    runs: all,
    arcs: windows ? arcsOf(all, perFloor) : [],
    perFloor,
    ring: outer.map((l) => l.walls.map(([a]) => a)),
    centre: [(own.x0 + own.x1) / 2, (own.y0 + own.y1) / 2],
    street,
  };
  // The first line looks at the street, where most people see it, and the others follow around the building.
  const first = towards(plan, 'front');
  return first > 0 ? { ...plan, arcs: [...plan.arcs.slice(first), ...plan.arcs.slice(0, first)] } : plan;
}
// The order in which the lines of one arc get their first window: 0, the middle, a quarter, three quarters. Whoever comes later
// takes the far part of someone's place and moves nobody.
function starts(count: number) {
  const out: number[] = [];
  for (let n = 0; out.length < count; n++) {
    let u = 0;
    for (let k = n, half = 0.5; k; k >>= 1, half /= 2) if (k & 1) u += half;
    const s = Math.floor(u * count);
    if (!out.includes(s)) out.push(s);
  }
  return out;
}
// The place of a line, or null when the building has no room for it. It depends on the building and the name alone.
export function placeOf(p: Plan, line: string): Place | null {
  const n = indexOf(line);
  if (n < 0 || !p.arcs.length) return null;
  const side = p.arcs.length > 1 ? sideOf(line, p.perFloor) : undefined,
    arc = side ? towards(p, side) : n % p.arcs.length,
    { from, count } = p.arcs[arc],
    turn = side ? 0 : Math.floor(n / p.arcs.length);
  return turn < count ? { arc, from: from + starts(count)[turn] } : null;
}

// Lit windows `from` up to `to` of a run.
export interface Span {
  run: number;
  from: number;
  to: number;
}
export interface Lines {
  plan: Plan;
  perFloor: number; // the best guess
  seen: boolean; // whether that is from the letters and not from the size of the floor
  spans: (lines: string[]) => Span[] | null;
}
// How wide the lines of a building are: up to the next line that had a sale, and no wider than a flat in a building with so many.
export function linesOf(plan: Plan, all: Iterable<string>): Lines {
  const places = new Map<string, Place>();
  let most = 0;
  for (const line of all) {
    const at = placeOf(plan, line);
    if (!at) continue;
    places.set(line, at);
    if (!sideOf(line, plan.perFloor)) most = Math.max(most, indexOf(line) + 1);
  }
  const perFloor = Math.max(plan.perFloor, most),
    windows = plan.runs.reduce((n, r) => n + r.at.length, 0),
    wide = Math.max(1, Math.min(WIDEST, Math.ceil(windows / perFloor))),
    from = [...places.values()],
    endOf = ({ arc, from: start }: Place) => {
      let end = plan.arcs[arc].from + plan.arcs[arc].count;
      for (const o of from) if (o.arc === arc && o.from > start) end = Math.min(end, o.from);
      return end;
    };
  return {
    plan,
    perFloor,
    seen: most > plan.perFloor,
    spans(lines) {
      const out: (Span & { end: number })[] = [];
      for (const line of lines) {
        const at = places.get(line);
        if (!at) return null;
        const end = endOf(at);
        out.push({ run: plan.arcs[at.arc].run, from: at.from, to: Math.min(end, at.from + wide), end });
      }
      out.sort((a, b) => a.run - b.run || a.from - b.from);
      // Joined flats that lie side by side are lit as one.
      return out.reduce<(Span & { end: number })[]>((all, s) => {
        const last = all.at(-1);
        if (last?.run === s.run && last.end >= s.from) Object.assign(last, { to: Math.max(last.to, s.to), end: s.end });
        else all.push(s);
        return all;
      }, []);
    },
  };
}
export const overlap = (a: Span, b: Span) => a.run === b.run && a.from < b.to && b.from < a.to;

// A lit piece of wall: open from end to end, or closed around the floor.
export interface Path {
  points: Point[];
  closed: boolean;
}
const SAME = 0.02, // metres
  GAP = 0.2;
// The corners of a path, without the spots in the middle of a straight wall.
function corners(points: Point[], closed: boolean): Point[] {
  const apart = points.filter((p, i) => {
      const q = i || closed ? points.at(i - 1) : null;
      return !q || Math.hypot(p[0] - q[0], p[1] - q[1]) > SAME;
    }),
    n = apart.length;
  return apart.filter((p, i) => {
    if (!closed && (!i || i === n - 1)) return true;
    const a = apart[(i + n - 1) % n],
      b = apart[(i + 1) % n],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l > SAME;
  });
}
// Both ends of a path a little shorter, so that two flats side by side are two pieces.
function shorter(points: Point[]): Point[] {
  const cut = ([x, y]: Point, [u, v]: Point): Point => {
      const l = Math.hypot(u - x, v - y) || 1,
        k = Math.min(GAP, l / 3) / l;
      return [x + (u - x) * k, y + (v - y) * k];
    },
    n = points.length;
  return n < 2 ? points : [cut(points[0], points[1]), ...points.slice(1, -1), cut(points[n - 1], points[n - 2])];
}
// The walls of a span, or null when a neighbour stands in front of most of it at this height.
export function pathOf({ runs }: Plan, { run, from, to }: Span, height: number): Path | null {
  const { bays, at } = runs[run],
    lit = at.slice(from, to),
    part = bays.slice(lit[0], lit[lit.length - 1] + 1);
  if (lit.filter((i) => bays[i].up > height).length * 2 > lit.length) return null;
  return { points: shorter(corners([part[0].a, ...part.map((b) => b.b)], false)), closed: false };
}
export const around = (plan: Plan): Path[] =>
  plan.ring.map((points) => ({ points: corners(points, true), closed: true })).filter((p) => p.points.length > 2);
// The same path `out` metres in front of the wall. Corners are mitred, so the piece bends with the wall, and its ends stay where they are.
export function before({ points, closed }: Path, out: number): Point[] {
  const n = points.length,
    normal = (i: number): Point | null => {
      if (!closed && (i < 0 || i >= n - 1)) return null;
      const a = points[(i + n) % n],
        b = points[(i + 1 + n) % n],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
    };
  return points.map(([x, y], i): Point => {
    const u = normal(i - 1) ?? normal(i) ?? [0, 0],
      v = normal(i) ?? u,
      k = out / Math.max(0.35, 1 + u[0] * v[0] + u[1] * v[1]);
    return [x + (u[0] + v[0]) * k, y + (u[1] + v[1]) * k];
  });
}
// The spot of a path to point at for someone at (x, y): its middle if that wall looks their way, else the nearest wall that does. Null from behind.
export function seenFrom({ points, closed }: Path, x: number, y: number): Point | null {
  const walls = points.slice(0, closed ? undefined : -1).map((a, i): Wall => [a, points[(i + 1) % points.length]]),
    size = ([a, b]: Wall) => Math.hypot(b[0] - a[0], b[1] - a[1]),
    faces = ([a, b]: Wall) => (x - a[0]) * (b[1] - a[1]) - (y - a[1]) * (b[0] - a[0]) > 0;
  let left = walls.reduce((s, w) => s + size(w), 0) / 2,
    best: Point | null = null,
    far = Infinity;
  for (const w of walls) {
    const [a, b] = w,
      l = size(w),
      here = left >= 0 && left <= l;
    left -= l;
    if (!faces(w)) continue;
    if (here) {
      const u = (left + l) / (l || 1);
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    }
    const m: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      d = Math.hypot(m[0] - x, m[1] - y);
    if (d < far) {
      far = d;
      best = m;
    }
  }
  return best;
}
// How far (x, y) is from a path.
export function awayFrom({ points, closed }: Path, x: number, y: number) {
  let best = Infinity;
  points.forEach(([a, b], i) => {
    if (!closed && i === points.length - 1) return;
    const [c, d] = points[(i + 1) % points.length],
      dx = c - a,
      dy = d - b,
      u = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a + dx * u - x, b + dy * u - y));
  });
  return best;
}
