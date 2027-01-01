// Buildings that stand in one another. The map has many: a tower on a wider base, a part and the whole. That is right as long as each can
// be seen, but two walls in one place flicker. So before anything is drawn:
//   buried   a building inside another that is at least as tall cannot be seen. It is not drawn, and its signs go to the one around it
//   set back where two walls lie in one plane the lower one stays, and the taller building stands a little behind it, as a tower does
// Everybody keeps their place in the list: sales, records and roofs go by it. No drawing here.
import type { Building, Sign } from '../formats.ts';
import type { Ground, Point, Rect } from '../types.ts';
import { area, counterclockwise, footing, inside } from './footprint.ts';
export const BACK = 0.4, // metres between two walls, more than any band or rib on a wall sticks out
  SAME = 0.25, // walls closer than this count as one
  RIM = 0.3, // metres: how much lower a roof lies than the top of its walls
  LEAST = 0.3; // metres two walls must have in common
const HOUSE = 1,
  PLACE = 4,
  // Places that fill their outline up to the top, as offices and shops do, and those whose walls are not on it.
  FULL = new Set(['tower', 'flats', 'hotel', 'market', 'bank']),
  OWN = new Set(['canopy', 'roof', 'church', 'worship']);
const full = (b: Building) => b[1] === 0 || b[1] === 3 || (b[1] === PLACE && FULL.has(b[4])),
  walled = (b: Building) => (b[1] === PLACE ? !OWN.has(b[4]) : b[1] !== HOUSE);
interface Block extends Rect {
  n: number;
  P: Point[];
  top: number;
  full: boolean; // hides what is inside it
  walled: boolean; // has walls on its outline
  back: number[]; // for each side, how far it stands behind its outline
}
export interface Overlap {
  buried: Set<number>;
  // New outlines for those that are set back, counterclockwise.
  outline: Map<number, Point[]>;
  // Signs of buried buildings, by the building around them.
  signs: Map<number, Sign[]>;
}
const signsOf = (b: Building): Sign[] => (b[1] === PLACE ? b[6] : b[4]) ?? [];
// The same building with more signs. One of them that is there already is not hung twice.
export function withSigns(b: Building, more: Sign[]): Building {
  const own = signsOf(b),
    all = [...own, ...more.filter((s) => !own.some((o) => o[2] === s[2]))];
  return b[1] === PLACE ? [b[0], b[1], b[2], b[3], b[4], b[5], all, b[7]] : [b[0], b[1], b[2], b[3], all];
}
function blockOf(b: Building, P: Point[], n: number, ground: Ground): Block {
  const Q = counterclockwise(P),
    { lo, hi } = footing(Q, ground),
    q: Block = {
      n,
      P: Q,
      top: (lo + hi) / 2 + b[0] / 10,
      full: full(b),
      walled: walled(b),
      back: [],
      x0: 1e9,
      x1: -1e9,
      y0: 1e9,
      y1: -1e9,
    };
  for (const [x, y] of Q) {
    q.x0 = Math.min(q.x0, x);
    q.x1 = Math.max(q.x1, x);
    q.y0 = Math.min(q.y0, y);
    q.y1 = Math.max(q.y1, y);
  }
  return q;
}
// Whether x, y is inside an outline or this close to it.
function within(P: Point[], x: number, y: number, slack: number) {
  return inside(P, x, y) || P.some((a, i) => beside(a, P[(i + 1) % P.length], x, y) < slack);
}
function beside([ax, ay]: Point, [bx, by]: Point, x: number, y: number) {
  const dx = bx - ax,
    dy = by - ay,
    f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + dx * f - x, ay + dy * f - y);
}
// Whether a is inside b all the way round, courtyards and corners of b included.
function covered(a: Block, b: Block) {
  if (a.x0 < b.x0 - SAME || a.x1 > b.x1 + SAME || a.y0 < b.y0 - SAME || a.y1 > b.y1 + SAME) return false;
  const out = a.P.some(([x, y], i) => {
    const [u, v] = a.P[(i + 1) % a.P.length],
      n = Math.max(1, Math.ceil(Math.hypot(u - x, v - y) / 4));
    for (let k = 0; k < n; k++) if (!within(b.P, x + ((u - x) * k) / n, y + ((v - y) * k) / n, SAME)) return true;
    return false;
  });
  // A corner of b deep inside a: there b has a bay or a courtyard, where a can be seen.
  return (
    !out &&
    !b.P.some(([x, y]) => inside(a.P, x, y) && !a.P.some((p, i) => beside(p, a.P[(i + 1) % a.P.length], x, y) < SAME))
  );
}
const touch = (a: Block, b: Block) =>
  a.x0 < b.x1 + SAME && b.x0 < a.x1 + SAME && a.y0 < b.y1 + SAME && b.y0 < a.y1 + SAME;
// How far the side p-q has to stand back so that it is BACK behind the side r-s, which looks the same way. 0 when they are not in one plane.
// own and back: how far each of them stands back already.
// This runs for every two sides of buildings that touch, so it stops as early as it can.
function behind(p: Point, q: Point, r: Point, s: Point, own: number, back: number) {
  const dx = s[0] - r[0],
    dy = s[1] - r[1];
  if (dx * (q[0] - p[0]) + dy * (q[1] - p[1]) <= 0) return 0;
  const l = Math.hypot(dx, dy),
    room = SAME * l,
    moved = (back - own) * l,
    // How far p and q stick out in front of r-s, times l.
    f = (p[0] - r[0]) * dy - (p[1] - r[1]) * dx + moved,
    g = (q[0] - r[0]) * dy - (q[1] - r[1]) * dx + moved;
  if ((f > room && g > room) || (f < -room && g < -room)) return 0;
  const a = ((p[0] - r[0]) * dx + (p[1] - r[1]) * dy) / l, // where they are along it
    b = ((q[0] - r[0]) * dx + (q[1] - r[1]) * dy) / l,
    from = Math.max(a, 0),
    to = Math.min(b, l);
  if (to - from < LEAST) return 0;
  const slope = (g - f) / (b - a),
    first = (f + slope * (from - a)) / l,
    last = (f + slope * (to - a)) / l;
  return Math.abs(first) < SAME && Math.abs(last) < SAME ? own + BACK + Math.max(first, last) : 0;
}
// An outline with some of its sides moved inwards. Corners between sides that stay are left exactly where they are.
export function setBack(P: Point[], back: number[]): Point[] {
  const round = (v: number) => Math.round(v * 1e3) / 1e3,
    side = (i: number) => {
      const a = P[i],
        b = P[(i + 1) % P.length],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        dx = (b[0] - a[0]) / l,
        dy = (b[1] - a[1]) / l,
        d = back[i] ?? 0,
        move = ([x, y]: Point): Point => [x - dy * d, y + dx * d];
      return { dx, dy, d, a: move(a), b: move(b) };
    };
  return P.flatMap((q, i): Point[] => {
    const u = side((i + P.length - 1) % P.length),
      v = side(i);
    if (!u.d && !v.d) return [q];
    const turn = u.dx * v.dy - u.dy * v.dx;
    if (Math.abs(turn) < 0.2) return [u.b, v.a].map(([x, y]): Point => [round(x), round(y)]);
    const f = ((v.a[0] - u.a[0]) * v.dy - (v.a[1] - u.a[1]) * v.dx) / turn;
    return [[round(u.a[0] + u.dx * f), round(u.a[1] + u.dy * f)]];
  });
}
// Pairs of blocks whose boxes touch, each once.
function pairs(blocks: Block[], f: (a: Block, b: Block) => void) {
  const list = [...blocks].sort((a, b) => a.x0 - b.x0);
  list.forEach((a, i) => {
    for (let j = i + 1; j < list.length && list[j].x0 < a.x1 + SAME; j++) if (touch(a, list[j])) f(a, list[j]);
  });
}
// Lower ones first. Of two that are as high the larger one, and then the one that comes first in the list.
const order = (a: Block, b: Block) => a.top - b.top || Math.abs(area(b.P)) - Math.abs(area(a.P)) || a.n - b.n;
// Which of two cannot be seen because of the other. A roof lies lower than the edge around it, so a hand's breadth more in height is not seen.
function hidden(low: Block, high: Block): [what: Block, by: Block] | null {
  if (low.full && high.top - low.top < RIM && covered(high, low)) return [high, low];
  return high.full && covered(low, high) ? [low, high] : null;
}
// Moves the sides of the higher block that lie in one plane with a side of the lower one.
function stepBack(high: Block, low: Block) {
  high.P.forEach((p, i) => {
    const q = high.P[(i + 1) % high.P.length];
    low.P.forEach((r, k) => {
      const d = behind(p, q, r, low.P[(k + 1) % low.P.length], high.back[i] ?? 0, low.back[k] ?? 0);
      if (d > (high.back[i] ?? 0)) high.back[i] = d;
    });
  });
}
export function overlap(b: Building[], outlines: (Point[] | null)[], ground: Ground): Overlap {
  const blocks = outlines.flatMap((P, n) => (P && P.length > 2 ? [blockOf(b[n], P, n, ground)] : [])),
    by = new Map<number, number>(), // the building around each buried one
    lower = new Map<Block, Block[]>(); // those beside or in each block that are not as high
  pairs(blocks, (p, q) => {
    if (by.has(p.n) || by.has(q.n)) return;
    const [low, high] = order(p, q) < 0 ? [p, q] : [q, p],
      gone = hidden(low, high);
    if (gone) by.set(gone[0].n, gone[1].n);
    else if (low.walled && high.walled) {
      const list = lower.get(high);
      if (list) list.push(low);
      else lower.set(high, [low]);
    }
  });
  const outline = new Map<number, Point[]>(),
    signs = new Map<number, Sign[]>();
  // From low to high, so that each stands behind where the lower ones have come to stand.
  for (const high of [...lower.keys()].sort(order)) {
    if (by.has(high.n)) continue;
    // Twice: standing back from one may bring it into the plane of another.
    for (let n = 0; n < 2; n++) for (const low of lower.get(high) ?? []) if (!by.has(low.n)) stepBack(high, low);
    if (high.back.length) outline.set(high.n, setBack(high.P, high.back));
  }
  for (const [n, first] of by) {
    let to = first;
    for (let up = by.get(to); up !== undefined; up = by.get(to)) to = up;
    const more = signsOf(b[n]);
    if (more.length) signs.set(to, [...(signs.get(to) ?? []), ...more]);
  }
  return { buried: new Set(by.keys()), outline, signs };
}
