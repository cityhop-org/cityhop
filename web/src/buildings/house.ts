// Detached houses. plan() decides everything once per house from a seed (massing, materials, door, garage, porch); draw() builds it, near or far.
// Local frame: x runs along the front, the street is towards -y, height 0 is the ground floor.
import type * as T from '../../vendor/three.module.min.js';
import type { Building } from '../formats.ts';
import type { Ground, Point, Rect, Site } from '../types.ts';
import { K } from '../materials.ts';
import { box, rects, area, footing, nearest } from './footprint.ts';
import type { Box, Nearest } from './footprint.ts';
import { here, wallsFrom, SANDY, TILES, isTile } from './region.ts';
import { rgb, rng, plane, wall, board, opening, roof } from './kit.ts';
import type { Kit, Opening, Paint, Plane, Roof } from './kit.ts';

const C = (a: string[]) => a.map(rgb),
  pick = <A>(r: () => number, a: A[]) => a[(r() * a.length) | 0];
const BRICK = C(['#8c5645', '#7f4d40', '#96665a', '#a07560', '#845a4b', '#8f6d5b']),
  PALE = C(['#d8d3c6', '#c9c1b1', '#b8ab98', '#dedbd2']);
const BOARD = C(['#d9d6cb', '#cfc7b4', '#b7b8ae', '#9fa9a6', '#8d9a9e', '#c2b59c', '#a8a590', '#e2dfd6', '#7f8a86']),
  STUCCO = C(['#d8cdb8', '#cfc0a6', '#ddd6c8', '#c4b8a3']),
  SAND = C(['#cdb795', '#d9c6a6', '#bda283', '#cbad8c', '#dfcfb5', '#c2ab90', '#b59a7e']),
  SAGE = C(['#6d7a4e', '#7d8660', '#5c6b41', '#8a8a63']);
const SHUTTER = C(['#23282b', '#26352c', '#2b3646', '#4a2b27', '#3b3a36']),
  DOORS = C(['#5b2420', '#2a2d30', '#4a3020', '#24384a', '#6b4a2c', '#33473a']);
const WHITE = rgb('#ebe8df'),
  CREAM = rgb('#ddd5c3'),
  GREY = rgb('#5b5852'),
  STONE = rgb('#a9a498'),
  SHRUB = C(['#3f5a2a', '#4c6531', '#35502b', '#5d6b34']),
  MULCH = rgb('#4b3427'),
  GRAVEL = rgb('#9c8a70'),
  BLOOM = C(['#a8476a', '#d9d3d8', '#b0524f']),
  BLACK = rgb('#1f2123');

// One rectangle of a house with its roof. bay: a front gable, standing a little proud of the wall.
interface Part extends Rect {
  h: number;
  bay?: boolean;
  along: 'x' | 'y';
  pitch: number;
  rise: number;
  ends: Roof['ends'];
  into?: Roof['into'];
}
// A stretch of outside wall of part r, on side i (see side()). from: where it starts, above the roof of a lower part.
interface Stretch {
  s0: number;
  s1: number;
  from: number;
  W: Plane;
  i: number;
  r: Part;
  ops: (Opening & { keep?: number })[];
}
interface Porch {
  type: 'stoop' | 'long' | 'portico';
  x0: number;
  x1: number;
  y: number;
  d: number;
  count: number;
  drop: number;
  x: number;
  rail: boolean;
  square: boolean;
  roofed: boolean;
}
export interface House {
  x: number;
  y: number;
  z: number;
  u: Point;
  R: Part[];
  F: Stretch[];
  base: number;
  ground: Ground;
  trim: T.Color;
  front: Paint;
  sides: Paint;
  peak: Paint;
  foot: Paint;
  roofC: T.Color;
  shut: T.Color | null;
  shrubs: [x: number, y: number, size: number, color: T.Color][];
  shed: boolean;
  reach: number;
  seed: number;
  yard?: Rect; // all of it as one box, where walls stand around the yards
  porch?: Porch;
  walk?: Point; // where the front path starts
  chimney?: { f: Stretch; s: number; top: number };
  mail?: Point | null;
}
interface Garage {
  f: Stretch;
  s: number;
  w: number;
  h: number;
  x: number;
  y: number;
}
interface Door {
  f: Stretch;
  s: number;
  x: number;
  y: number;
}
type HouseSite = Omit<Site, 'entries' | 'outlines'>;
// What the steps of plan() share while a house is decided.
interface Draft {
  S: House;
  r: () => number;
  n: number;
  tile: HouseSite;
  st: Nearest | null;
  world: (x: number, y: number) => Point;
  A: number;
  floors: number;
  FLOOR: number;
  main: Part;
  fronts: Stretch[];
  mainFront: Stretch | undefined;
  style: number;
}
interface Scan {
  rise: number;
  hip: boolean;
  ridge: number | null;
}

const unpacked = (code: number): Scan =>
  code === 1
    ? { rise: 0.12, hip: true, ridge: null }
    : { rise: (code >> 4) / 10, hip: !!(code & 8), ridge: ((code & 7) * Math.PI) / 8 };
// A roof from a laser scan as pipeline/laser.py writes it: how high it rises, whether it is hipped, and the way its ridge runs, in radians from east.
export const scanned = (code: unknown): Scan | null => (typeof code === 'number' && code ? unpacked(code) : null);

// Which outside stretches of each side are not covered by a neighbouring block. Side 0 = front, 1 = right, 2 = back, 3 = left.
function side(r: Rect, i: number) {
  if (i === 0) return plane(r.x0, r.y0, 1, 0);
  if (i === 1) return plane(r.x1, r.y0, 0, 1);
  return i === 2 ? plane(r.x1, r.y1, -1, 0) : plane(r.x0, r.y1, 0, -1);
}
function spans(R: Part[], r: Part, i: number): Stretch[] {
  const W = side(r, i),
    len = i % 2 ? r.y1 - r.y0 : r.x1 - r.x0,
    cover: [from: number, to: number, height: number][] = [];
  for (const q of R) {
    if (q === r) continue;
    const px = W.x + W.dy * 0.06,
      py = W.y - W.dx * 0.06;
    if (i % 2 ? !(q.x0 < px && q.x1 > px) : !(q.y0 < py && q.y1 > py)) continue;
    const a = i % 2 ? (q.y0 - W.y) * W.dy : (q.x0 - W.x) * W.dx,
      b = i % 2 ? (q.y1 - W.y) * W.dy : (q.x1 - W.x) * W.dx,
      s0 = Math.max(0, Math.min(a, b)),
      s1 = Math.min(len, Math.max(a, b));
    if (s1 - s0 > 0.05) cover.push([s0, s1, q.h]);
  }
  cover.sort((a, b) => a[0] - b[0]);
  const out: Pick<Stretch, 's0' | 's1' | 'from'>[] = [];
  let s = 0;
  for (const [a, b, h] of cover) {
    if (a > s + 0.05) out.push({ s0: s, s1: a, from: 0 });
    if (h < r.h - 0.05) out.push({ s0: Math.max(s, a), s1: b, from: h });
    s = Math.max(s, b);
  }
  if (len > s + 0.05) out.push({ s0: s, s1: len, from: 0 });
  return out.map((o) => ({ ...o, W, i, r, ops: [] }));
}

// Outside walls from the county's tax records (see pipeline/homes.py), as points on the same scale the seed uses.
const LOOK: Record<string, number | undefined> = { 1: 0.7, 2: 0.1, 3: 0.4, 4: 0.95, 5: 0.95, 6: 0.7, 7: 0.8 };
// Which way the front looks: to the nearest named street; on a tie, the long side wins.
function outlook(b: Box, st: Nearest | null, cx: number, cy: number) {
  const ways: Point[] = [
      [b.u[0], b.u[1]],
      [-b.u[1], b.u[0]],
      [-b.u[0], -b.u[1]],
      [b.u[1], -b.u[0]],
    ],
    wide = b.x1 - b.x0,
    deep = b.y1 - b.y0;
  let u = b.u,
    best = -9;
  for (let k = 0; k < 4; k++) {
    const v = ways[k],
      long = k % 2 ? deep > wide : wide > deep,
      s = (st ? (v[1] * (st.x - cx) - v[0] * (st.y - cy)) / (st.d || 1) : 0) + (long ? 0.18 : 0);
    if (s > best) {
      best = s;
      u = v;
    }
  }
  return u;
}
// Measured wall tops are above the middle of the slope. The ground floor sits near the uphill side; spare height becomes a raised foundation, never tall blank walls.
function levels(ht: number, lo: number, hi: number) {
  const top = (lo + hi) / 2 + ht / 10,
    low = Math.min(hi - Math.max(0, hi - lo - 2.2) + 0.18, top - 2.3),
    floors = Math.max(1, Math.round((top - low) / 2.9 - 0.08)),
    z = low + Math.min(1, Math.max(0, top - low - floors * 2.95));
  return { z, floors, H: top - z };
}
// The blocks of a house. along, pitch, rise and ends are decided later, with the roofs.
function blocks(boxes: Rect[], floors: number, H: number, r: () => number) {
  const size = (q: Rect) => (q.x1 - q.x0) * (q.y1 - q.y0),
    half = 0.5 * (boxes[0].x1 - boxes[0].x0) * (boxes[0].y1 - boxes[0].y0);
  return boxes.map((q, i): Part => ({
    ...q,
    h: i && floors > 1 && size(q) < half && r() < 0.4 ? H / floors + 0.1 : H,
    along: 'x',
    pitch: 0,
    rise: 0,
    ends: ['gable', 'gable'],
  }));
}
// The roof's own colour greyed, or clay tile where that is usual and no aerial photo tells.
function roofColour(roofRgb: number, n: number, cx: number, cy: number, photo: boolean | undefined) {
  const tiled = here?.tile && !photo && (n * 7919 + (cx | 0)) % 100 < here.tile * 100,
    tiles = here?.dry ? SANDY : TILES,
    c = tiled ? rgb(tiles[(n * 31 + (cy | 0)) % tiles.length]) : rgb(roofRgb),
    grey = (c.r + c.g + c.b) / 3;
  if (here?.dry) c.lerp(GREY, tiled ? 0.1 : 0.25);
  else if (here?.tile && isTile(c)) c.lerp(GREY, 0.22);
  else c.lerp(rgb('#4c4a48').setRGB(grey, grey, grey), 0.45).lerp(GREY, 0.38);
  return c;
}
// Brick fronts with boarded sides are the most common look here. built: the walls in the county's records, see LOOK.
function wallPaints(r: () => number, built: string) {
  const v = r(),
    look = LOOK[built] ?? (here ? wallsFrom(here, v) : v),
    pale = look > 0.78 && look < 0.88,
    brick: Paint = [pick(r, pale ? PALE : BRICK), K.BRICK],
    cloth: Paint =
      look > 0.88 ? [pick(r, here?.dry ? SAND : STUCCO), K.STUCCO] : [pick(r, BOARD), r() < 0.12 ? K.BATTEN : K.SIDING],
    front = look < 0.62 || pale ? brick : cloth;
  return {
    front,
    sides: look < 0.26 || pale ? brick : cloth,
    peak: r() < 0.6 ? cloth : front,
    foot: look > 0.88 ? cloth : brick,
  };
}
// style: of the windows.
function materials(r: () => number, built: string) {
  const paints = wallPaints(r, built),
    light = r() < 0.75 ? WHITE : CREAM;
  return {
    ...paints,
    trim: here?.dry ? paints.front[0].clone().lerp(CREAM, 0.45) : light,
    shut: r() < (here?.shutters ?? 0.62) ? pick(r, SHUTTER) : null,
    style: r() < 0.55 ? 1 : 0,
  };
}
// Front gables on plain boxes, standing a little proud of the wall.
function addGables(R: Part[], floors: number, H: number, r: () => number) {
  const main = R[0],
    W = main.x1 - main.x0,
    open = !R.some((q) => q !== main && q.y0 < main.y0 - 0.3);
  if (!open || W <= 8.5 || r() >= 0.72) return;
  const w = Math.min(W * 0.4, 3.7 + r() * 1.8),
    at = r() < 0.5 ? 0 : 1,
    two = W > 14 && r() < 0.4,
    h = floors > 1 && r() < 0.2 ? H / floors + 0.1 : H;
  for (const k of two ? [0, 1] : [at]) {
    const x = k ? main.x1 - w - 0.5 : main.x0 + 0.5;
    R.push({
      x0: x,
      x1: x + w,
      y0: main.y0 - 0.5,
      y1: main.y0,
      h,
      bay: true,
      along: 'x',
      pitch: 0,
      rise: 0,
      ends: ['gable', 'gable'],
    });
  }
}

// The roof of the main block as it was measured.
function scannedRoof(q: Part, seen: Scan, u: Point) {
  const w = q.x1 - q.x0,
    d = q.y1 - q.y0,
    wide = w > d ? 0 : Math.PI / 2,
    // the ridge runs along the front or away from it, whichever is nearer to what was measured
    turn = seen.ridge === null ? wide : seen.ridge - Math.atan2(u[1], u[0]);
  q.along = Math.cos(turn) ** 2 > 0.5 ? 'x' : 'y';
  q.ends = seen.hip ? ['hip', 'hip'] : ['gable', 'gable'];
  const half = (q.along === 'x' ? d : w) / 2;
  q.pitch = Math.max(0.03, Math.min(1.4, seen.rise / half));
  q.rise = half * q.pitch;
}
// A roof that stands by itself, its ridge along the longer side unless along says otherwise.
function ownRoof(q: Part, hip: boolean, pitch: number, along = q.x1 - q.x0 > q.y1 - q.y0) {
  q.along = along ? 'x' : 'y';
  q.pitch = pitch;
  q.ends = hip ? ['hip', 'hip'] : ['gable', 'gable'];
  q.rise = ((along ? q.y1 - q.y0 : q.x1 - q.x0) / 2) * pitch;
}
// The earlier block that part i shares its longest edge with, and on which side of part i that is, see side().
function hostOf(R: Part[], i: number) {
  const q = R[i];
  let host: Part | null = null,
    touch = 0.5,
    where = 0;
  for (const p of R.slice(0, i)) {
    const ox = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0),
      oy = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
    for (const [gap, shared, on] of [
      [p.y0 - q.y1, ox, 2],
      [p.y1 - q.y0, ox, 0],
      [p.x0 - q.x1, oy, 1],
      [p.x1 - q.x0, oy, 3],
    ])
      if (Math.abs(gap) < 0.05 && shared > touch) {
        touch = shared;
        host = p;
        where = on;
      }
  }
  return host && { host, where };
}
// A roof that runs into the one of its host.
function joinedRoof(q: Part, host: Part, where: number, hip: boolean, pitch: number, least: number, r: () => number) {
  const across = where % 2 === 1;
  q.along = across ? 'x' : 'y';
  const half = (across ? q.y1 - q.y0 : q.x1 - q.x0) / 2,
    max = q.h < host.h ? 2.4 : host.rise - 0.25;
  q.pitch = Math.max(least, Math.min(q.bay ? 0.95 : pitch * 1.05, max / half));
  q.rise = half * q.pitch;
  const far = where === 1 || where === 2,
    tail: Roof['ends'][0] = hip && !q.bay && r() < 0.5 ? 'hip' : 'gable',
    into = q.h < host.h ? 0 : Math.min(q.rise / host.pitch + 0.4, 12);
  q.ends = far ? [tail, 'into'] : ['into', tail];
  q.into = far ? [0, into] : [into, 0];
}
// Roofs: the main block first, then every other block runs into it.
function addRoofs(R: Part[], u: Point, scan: unknown, r: () => number) {
  const main = R[0],
    guess = r() < (here?.hip ?? 0.38),
    usual = here ? here.pitch[0] + r() * here.pitch[1] : 0.5 + r() * 0.2,
    seen = scanned(scan),
    hip = seen ? seen.hip : guess;
  if (seen) scannedRoof(main, seen, u);
  else {
    const square = Math.abs(main.x1 - main.x0 - (main.y1 - main.y0)) < 2;
    ownRoof(main, hip, usual, square ? r() < 0.6 : undefined);
  }
  for (let i = 1; i < R.length; i++) {
    const at = hostOf(R, i);
    if (at) joinedRoof(R[i], at.host, at.where, hip, main.pitch, seen ? 0.03 : 0.12, r);
    else ownRoof(R[i], false, main.pitch);
  }
}

const len = (f: Stretch) => f.s1 - f.s0,
  middle = (f: Stretch) => (f.s0 + f.s1) / 2,
  onFlank = (f: Stretch) => (f.i === 1 || f.i === 3) && !f.from;
// Where a garage door of w metres goes: a front of its own, else beside the front door, else a side of the house.
function garageSpot({ S, r, fronts, mainFront }: Draft, w: number) {
  const fit = (f: Stretch) => len(f) > w + 0.9,
    other = fronts
      .filter((f) => f !== mainFront && fit(f))
      .sort((a, b) => len(a) - len(b))
      .at(0);
  if (other) return { f: other, s: middle(other) };
  if (mainFront && len(mainFront) > w + 5.2 && r() < 0.7)
    return { f: mainFront, s: r() < 0.5 ? mainFront.s0 + w / 2 + 0.6 : mainFront.s1 - w / 2 - 0.6 };
  const flank = S.F.filter((f) => onFlank(f) && fit(f))
    .sort((a, b) => a.W.y - b.W.y || len(b) - len(a))
    .at(0);
  return flank && { f: flank, s: middle(flank) };
}
function addGarage(D: Draft): Garage | null {
  const { S, r, A } = D;
  if (S.shed || A <= 95 || A >= 700 || r() >= 0.86) return null;
  const twoCar = A > 150,
    w = twoCar ? 4.9 : 2.75,
    spot = garageSpot(D, w);
  if (!spot) return null;
  const { f, s } = spot,
    [gx, gy] = [f.W.x + f.W.dx * s + f.W.dy, f.W.y + f.W.dy * s - f.W.dx],
    g = Math.max(-1.1, Math.min(0, S.ground(gx, gy) + 0.06));
  f.ops.push({
    t: 'garage',
    s0: s - w / 2,
    s1: s + w / 2,
    h0: g,
    h1: g + Math.min(2.2, D.FLOOR - 0.1),
    style: twoCar ? 1 : 0,
    color: r() < 0.75 ? WHITE : CREAM,
    lit: (r() * 255) | 0,
    keep: 1,
  });
  return { f, s, w, h: g, x: gx - f.W.dy, y: gy + f.W.dx };
}

const STEP = [2.7, 4.2, 3, 4.2]; // metres of wall for each column of windows, on each side
const inBay = ({ main }: Draft, f: Stretch) => f.r !== main && f.i === 0;
const wideBay = (D: Draft, f: Stretch) => inBay(D, f) && len(f) > 3.2 && len(f) < 6.2;
function columns(D: Draft, f: Stretch) {
  if (D.S.shed) return f.i === 0 ? 1 : 0;
  if (inBay(D, f) && len(f) < 6.2) return 1;
  return Math.floor(len(f) / STEP[f.i]);
}
// The front door at s, with narrow windows beside it where a column is room metres wide.
function addDoor({ S, r, FLOOR }: Draft, f: Stretch, s: number, room: number) {
  f.ops.push({
    t: 'door',
    s0: s - 0.5,
    s1: s + 0.5,
    h0: 0,
    h1: Math.min(2.13, FLOOR - 0.2),
    color: pick(r, DOORS),
    style: r() < 0.4 ? 1 : 0,
    lit: (r() * 255) | 0,
  });
  if (room <= 2.5 || S.shed) return;
  for (const k of [-1, 1])
    f.ops.push({
      t: 'window',
      s0: s + k * 0.83 - 0.16,
      s1: s + k * 0.83 + 0.16,
      h0: 0.3,
      h1: Math.min(2.13, FLOOR - 0.2),
      lit: 90,
      style: 0,
    });
}
// A window at s on floor q, with shutters on the front where there is room. double: a wide one in a bay.
function addWindow(D: Draft, f: Stretch, s: number, q: number, room: number, double: boolean) {
  const { S, FLOOR } = D,
    front = f.i === 0,
    single = front ? 0.5 : 0.46,
    w = double ? 0.95 : single,
    y = q * FLOOR,
    h0 = y + (front && !q ? 0.55 : 0.75),
    h1 = y + Math.min(2.25, FLOOR - 0.4),
    [colour, kind] = front ? S.front : S.sides;
  f.ops.push({
    t: 'window',
    s0: s - w,
    s1: s + w,
    h0,
    h1,
    lit: (D.r() * 255) | 0,
    style: double ? 2 : D.style,
    lintel: kind === K.BRICK ? colour : null,
  });
  if (!S.shut || !front || room <= 2 * w + 1.05) return;
  for (const k of [-1, 1])
    f.ops.push({ t: 'panel', s0: s + k * (w + 0.3) - 0.2, s1: s + k * (w + 0.3) + 0.2, h0, h1, color: S.shut });
}
// Windows in even columns; the door takes one column of the main front. Returns the door, if it is in this stretch.
function fillWall(D: Draft, f: Stretch): Door | null {
  const l = len(f),
    cols = columns(D, f);
  if (f.from || l < 1.7 || !cols) return null;
  const { S, r } = D,
    double = wideBay(D, f),
    floors = Math.max(1, Math.round(f.r.h / D.FLOOR)),
    taken = f.ops.at(0),
    free = (s: number) => !taken || s < taken.s0 - 1.1 || s > taken.s1 + 1.1,
    xs = Array.from({ length: cols }, (_, i) => f.s0 + ((i + 0.5) * l) / cols),
    off = (s: number) => Math.abs(s - middle(f)),
    home = f === D.mainFront && xs.filter(free).sort((a, b) => off(a) - off(b))[0];
  let door: Door | null = null;
  for (let q = 0; q < floors; q++)
    for (const s of xs) {
      if (!q && !free(s)) continue;
      if (!q && s === home) {
        door = { f, s, x: f.W.x + s, y: f.W.y };
        addDoor(D, f, s, l / cols);
      } else if (!S.shed && (f.i === 0 || r() >= 0.16)) addWindow(D, f, s, q, l / cols, double);
    }
  return door;
}

// A long porch over the whole front, up to the garage.
function longPorch({ f, x }: Door, garage: Garage | null) {
  let x0 = f.s0 + f.W.x + 0.1,
    x1 = f.s1 + f.W.x - 0.1;
  if (garage?.f === f) {
    if (garage.x > x) x1 = Math.min(x1, garage.x - garage.w / 2 - 0.35);
    else x0 = Math.max(x0, garage.x + garage.w / 2 + 0.35);
  }
  return { type: 'long' as const, x0, x1, d: 1.9 };
}
// Porch: a small gabled portico, a long porch, or just steps.
function porchKind({ S, r }: Draft, door: Door, garage: Garage | null): Pick<Porch, 'type' | 'x0' | 'x1' | 'd'> {
  // A long porch with posts is an eastern thing: in the desert the door is under a small roof.
  const kind = (S.shed ? 0 : r()) * (here?.dry ? 0.45 : 1);
  if (kind > 0.62) {
    const long = longPorch(door, garage);
    if (long.x1 - long.x0 >= 3.4) return long;
  } else if (kind > 0.22) return { type: 'portico', x0: door.x - 1.25, x1: door.x + 1.25, d: 1.7 };
  return { type: 'stoop', x0: door.x - 1, x1: door.x + 1, d: 1.3 };
}
function addPorch(D: Draft, door: Door, garage: Garage | null) {
  const { S, r } = D,
    at = porchKind(D, door, garage),
    drop = Math.max(0.15, -S.ground(door.x, door.y - at.d - 0.6)),
    count = Math.min(14, Math.round(drop / 0.17));
  S.porch = {
    ...at,
    y: door.y,
    count,
    drop,
    x: door.x,
    rail: at.type === 'long' && r() < 0.5,
    square: r() < 0.5,
    roofed: at.type !== 'stoop',
  };
  if (!S.shed) S.walk = [door.x, door.y - at.d - count * 0.3 - 0.1];
}
// A chimney on an outside end wall.
function addChimney({ S, r, A, main }: Draft, garage: Garage | null) {
  if (S.shed || A <= 90 || r() >= (here?.dry ? 0.12 : 0.6)) return;
  const c = S.F.filter((f) => onFlank(f) && f.r === main && len(f) > 4 && f !== garage?.f).at(0);
  if (!c) return;
  const s = c.s0 + len(c) * (0.4 + r() * 0.2);
  S.chimney = { f: c, s, top: main.h + main.rise + 0.7 };
  c.ops = c.ops.filter((o) => o.s1 < s - 1 || o.s0 > s + 1);
}
// Planting along a front, clear of door, garage and porch.
function addShrubs({ S, r }: Draft, f: Stretch, door: Door | null, garage: Garage | null) {
  const no: [from: number, to: number][] = [];
  if (garage?.f === f) no.push([garage.s - garage.w / 2 - 0.3, garage.s + garage.w / 2 + 0.3]);
  if (door?.f === f && S.porch) no.push([S.porch.x0 - f.W.x - 0.2, S.porch.x1 - f.W.x + 0.2]);
  let s = f.s0 + 0.7;
  const c = pick(r, here?.dry ? SAGE : SHRUB),
    bloom = r() < 0.3 ? pick(r, BLOOM) : null,
    big = 0.5 + r() * 0.25;
  while (s < f.s1 - 0.5) {
    const w = big * (0.8 + r() * 0.5);
    if (!no.some(([a, b]) => s + w > a && s - w < b))
      S.shrubs.push([f.W.x + s, f.W.y - 0.95 - r() * 0.15, w, bloom && r() < 0.35 ? bloom : c]);
    s += here?.dry ? w * 3 + 1.2 + r() * 2 : w * 1.7 + 0.15;
  }
}
// The drive leaves the garage straight, then bends to the street. The front path joins it.
function addDrive({ S, n, tile, world, main }: Draft, garage: Garage, st: Nearest) {
  const ahead = garage.f.i === 0,
    dx = garage.f.W.dy,
    dy = -garage.f.W.dx,
    out = ahead ? Math.max(3, Math.min(6, st.d * 0.4)) : 6,
    turn = garage.x + dx * 6, // where the drive of a garage at the side turns to the street
    path = [world(garage.x, garage.y), world(garage.x + dx * out, garage.y + dy * out)];
  if (!ahead) path.push(world(turn, main.y0 - 2));
  const to = nearest(
      tile.streets.concat(tile.lanes),
      ...(ahead ? world(garage.x, garage.y - Math.max(8, st.d - 8)) : world(turn, main.y0 - Math.max(6, st.d - 12))),
      40,
    ),
    w = Math.min(garage.w + 0.3, 4.9);
  if (to) {
    const e = path[path.length - 1],
      l = Math.hypot(to.x - e[0], to.y - e[1]),
      k = Math.max(0, l - to.w / 2 + 0.2) / (l || 1),
      z1: Point = [e[0] + (to.x - e[0]) * k, e[1] + (to.y - e[1]) * k];
    if (l > 0.5 && l < 60 && !tile.blocked(e, z1, n)) {
      path.push(z1);
      S.mail = besideRoad(tile, z1, [(to.x - e[0]) / l, (to.y - e[1]) / l], w);
    }
  }
  tile.drives.push([path, w]);
  if (S.walk) {
    const p = world(...S.walk),
      q = world(S.walk[0], S.walk[1] - 1.6),
      e = world(ahead ? garage.x : turn, S.walk[1] - 1.6);
    tile.drives.push([[p, q, e], 1.15]);
  }
}
// A path from the front door to a street close by.
function addPath({ n, tile, world }: Draft, walk: Point) {
  const p = world(...walk),
    q = nearest(tile.streets, ...p, 30);
  if (q && !tile.blocked(p, [q.x, q.y], n)) tile.drives.push([[p, [q.x, q.y]], 1.15]);
}
// What goes in the walls and stands around the house.
function furnish(D: Draft) {
  const { S, st } = D,
    garage = addGarage(D);
  let door: Door | null = null;
  for (const f of S.F) door = fillWall(D, f) ?? door;
  if (door) addPorch(D, door, garage);
  addChimney(D, garage);
  if (!S.shed) for (const f of D.fronts) addShrubs(D, f, door, garage);
  if (garage && st) addDrive(D, garage, st);
  else if (S.walk && st && st.d < 30) addPath(D, S.walk);
}

export function plan(P: Point[], [ht, , roofRgb]: Building, n: number, tile: HouseSite): House | null {
  const b0 = box(P);
  if (!b0) return null;
  const cx = P.reduce((s, q) => s + q[0], 0) / P.length,
    cy = P.reduce((s, q) => s + q[1], 0) / P.length,
    st = nearest(tile.streets, cx, cy, 140) || nearest(tile.lanes, cx, cy, 80),
    u = outlook(b0, st, cx, cy);
  const boxes = rects(
    P.map((q): Point => [(q[0] - cx) * u[0] + (q[1] - cy) * u[1], -(q[0] - cx) * u[1] + (q[1] - cy) * u[0]]),
  );
  if (!boxes) return null;
  const world = (x: number, y: number): Point => [cx + x * u[0] - y * u[1], cy + x * u[1] + y * u[0]],
    r = rng(Math.round(cx * 7 + cy * 131) + n * 977),
    A = Math.abs(area(P)),
    { lo, hi } = footing(P, tile.ground),
    { z, floors, H } = levels(ht, lo, hi),
    shed = A < 50,
    R = blocks(boxes, floors, H, r),
    main = R[0],
    { style, ...paints } = materials(r, tile.walls?.[n] ?? ''),
    seed = (r() * 1e6) | 0;
  if (!shed) addGables(R, floors, H, r);
  addRoofs(R, u, tile.roofs?.[n], r);

  // Walls, then what goes in them.
  const F = R.flatMap((q) => [0, 1, 2, 3].flatMap((i) => spans(R, q, i))),
    fronts = F.filter((f) => !f.i && !f.from),
    mainFront =
      fronts
        .filter((f) => f.r === main)
        .sort((a, b) => len(b) - len(a))
        .at(0) ?? fronts.sort((a, b) => len(b) - len(a)).at(0);
  const S: House = {
    x: cx,
    y: cy,
    z,
    u,
    R,
    F,
    base: lo - z - 0.5,
    ground: (x, y) => tile.ground(...world(x, y)) - z,
    ...paints,
    roofC: roofColour(roofRgb, n, cx, cy, tile.photo),
    shrubs: [],
    shed,
    reach: Math.hypot(b0.x1 - b0.x0, b0.y1 - b0.y0) / 2,
    seed,
  };
  if (here?.dry && !shed)
    S.yard = {
      x0: Math.min(...R.map((q) => q.x0)),
      x1: Math.max(...R.map((q) => q.x1)),
      y0: Math.min(...R.map((q) => q.y0)),
      y1: Math.max(...R.map((q) => q.y1)),
    };
  furnish({ S, r, n, tile, st, world, A, floors, FLOOR: H / floors, main, fronts, mainFront, style });
  return S;
}

const paint =
  ([c, kind]: Paint) =>
  (q: Kit) =>
    q.ink(c, kind);
function drawStretch(k: Kit, S: House, f: Stretch, near: boolean) {
  const top = f.r.h,
    skin = f.i === 0 ? S.front : S.sides;
  if (!f.from && S.base < -0.02) {
    wall(k, f.W, f.s0, f.s1, S.base, 0, f.ops, paint(S.foot));
    if (near) {
      k.ink(S.trim);
      board(k, f.W, f.s0, f.s1, -0.04, 0.06, 0.03);
    }
  }
  wall(k, f.W, f.s0, f.s1, f.from, top, f.ops, paint(f.from ? S.peak : skin), true);
  for (const o of f.ops) opening(k, f.W, o.trim ? o : { ...o, trim: S.trim }, near);
  if (near && !f.from && skin[1] !== K.BRICK && len(f) > 1) {
    k.ink(S.trim);
    board(k, f.W, f.s0 - 0.02, f.s0 + 0.11, 0.06, top - 0.1, 0.03);
    board(k, f.W, f.s1 - 0.11, f.s1 + 0.02, 0.06, top - 0.1, 0.03);
  }
}
function drawDownspouts(k: Kit, S: House) {
  for (const f of S.F)
    if (f.i === 0 && !f.from && !f.r.bay && len(f) > 3) {
      k.ink(S.trim);
      board(k, f.W, f.s1 - 0.3, f.s1 - 0.2, S.base, f.r.h - 0.1, 0.1);
    }
}
function drawChimney(k: Kit, S: House, { f, s, top }: NonNullable<House['chimney']>, near: boolean) {
  k.ink(S.foot[1] === K.BRICK ? S.foot[0] : BRICK[1], K.BRICK);
  board(k, f.W, s - 0.75, s + 0.75, S.base, f.r.h * 0.62, 0.55);
  board(k, f.W, s - 0.5, s + 0.5, f.r.h * 0.62, top, 0.5, -0.35);
  if (!near) return;
  const x = f.W.x + f.W.dx * s,
    y = f.W.y + f.W.dy * s,
    o = f.W.dy * 0.08;
  k.ink(STONE, K.STONE);
  k.box(x + o - 0.5, x + o + 0.5, y - 0.58, y + 0.58, top, top + 0.1, true);
  k.ink(rgb('#8a5b48'));
  k.box(x + o - 0.16, x + o + 0.16, y - 0.16, y + 0.16, top + 0.1, top + 0.42);
}
// A round shrub in its bed. Beds follow the ground.
function drawShrub(k: Kit, S: House, [x, y, w, c]: House['shrubs'][0]) {
  const g = S.ground(x, y);
  if (g < S.base) return;
  k.ink(here?.dry ? GRAVEL : MULCH, K.MULCH);
  const a = x - w * 1.1,
    b = x + w * 1.1,
    f = y - 0.75,
    d = y + 1;
  k.quad(
    [a, f, S.ground(a, f) + 0.05],
    [b, f, S.ground(b, f) + 0.05],
    [b, d, S.ground(b, d) + 0.05],
    [a, d, S.ground(a, d) + 0.05],
    a,
    f,
    b,
    d,
  );
  k.ink(c, K.LEAF);
  k.ball(x, y, g + w * 0.4, w, w * 0.85, w * 0.95);
}
export function draw(k: Kit, S: House, near: boolean) {
  k.frame(S.x, S.y, S.z, ...S.u);
  for (const f of S.F) drawStretch(k, S, f, near);
  for (const r of S.R)
    roof(k, r, r.along, {
      h: r.h,
      pitch: r.pitch,
      ends: r.ends,
      into: r.into,
      roof: S.roofC,
      gable: paint(S.peak),
      trim: S.trim,
      near,
    });
  if (near) drawDownspouts(k, S);
  if (S.chimney) drawChimney(k, S, S.chimney, near);
  if (S.porch) porch(k, S, S.porch, near);
  if (!near) return;
  for (const q of S.shrubs) drawShrub(k, S, q);
  if (S.mail) mailbox(k, S, S.mail);
}

const HEADROOM = 2.5; // metres under the beams of a porch
// The posts of a porch, with a rail between them that leaves the steps free.
function drawPosts(k: Kit, S: House, p: Porch, near: boolean) {
  const h = HEADROOM,
    posts = p.type === 'long' ? Math.max(2, Math.round((p.x1 - p.x0) / 2.6) + 1) : 2,
    t = p.square ? 0.13 : 0.1,
    y = p.y - p.d + 0.2,
    at = (i: number) => p.x0 + 0.18 + ((p.x1 - p.x0 - 0.36) * i) / (posts - 1);
  k.ink(S.trim);
  for (let i = 0; i < posts; i++) {
    const x = at(i);
    k.box(x - t, x + t, y - t, y + t, 0, h);
    if (!near) continue;
    k.box(x - t - 0.05, x + t + 0.05, y - t - 0.05, y + t + 0.05, 0, 0.2);
    k.box(x - t - 0.05, x + t + 0.05, y - t - 0.05, y + t + 0.05, h - 0.14, h);
    if (!p.rail || !i) continue;
    const a = at(i - 1);
    if (p.x > a && p.x < x) continue;
    k.box(a + t, x - t, y - 0.03, y + 0.03, 0.82, 0.89, true);
    k.box(a + t, x - t, y - 0.025, y + 0.025, 0.12, 0.17, true);
    for (let s = a + 0.2; s < x - 0.12; s += 0.14) k.box(s - 0.015, s + 0.015, y - 0.015, y + 0.015, 0.17, 0.82);
  }
}
function drawLeanTo(k: Kit, S: House, p: Porch) {
  const a = p.x0 - 0.25,
    b = p.x1 + 0.25,
    f = p.y - p.d - 0.3,
    lo = HEADROOM + 0.24,
    hi = lo + (p.d + 0.3) * 0.3,
    L = p.d + 0.4;
  k.ink(S.roofC, K.SHINGLE);
  k.quad([a, f, lo], [b, f, lo], [b, p.y, hi], [a, p.y, hi], a, 0, b, L);
  k.ink(S.trim);
  k.quad([a, f, lo - 0.18], [b, f, lo - 0.18], [b, f, lo], [a, f, lo]);
  k.tri([a, f, lo], [a, p.y, hi], [a, p.y, lo - 0.1]);
  k.tri([b, f, lo], [b, p.y, hi], [b, p.y, lo - 0.1]);
}
function porch(k: Kit, S: House, p: Porch, near: boolean) {
  const y0 = p.y - p.d,
    slab: Paint = [STONE, K.STONE];
  k.ink(...slab);
  k.box(p.x0, p.x1, y0, p.y, S.base, -0.02);
  const w = p.type === 'long' ? 1 : (p.x1 - p.x0) / 2 - 0.1,
    rise = p.drop / Math.max(1, p.count);
  for (let i = 1; i < p.count; i++) {
    k.ink(...slab);
    k.box(p.x - w, p.x + w, y0 - i * 0.3, y0 - (i - 1) * 0.3, near ? -(i + 1) * rise - 0.5 : -p.drop, -i * rise - 0.02);
  }
  if (!p.roofed) return;
  const h = HEADROOM;
  drawPosts(k, S, p, near);
  k.box(p.x0, p.x1, y0 + 0.06, y0 + 0.32, h, h + 0.26, true);
  k.box(p.x0, p.x0 + 0.24, y0 + 0.06, p.y, h, h + 0.26, true);
  k.box(p.x1 - 0.24, p.x1, y0 + 0.06, p.y, h, h + 0.26, true);
  k.shade(0.62);
  k.quad([p.x0, y0, h + 0.2], [p.x1, y0, h + 0.2], [p.x1, p.y, h + 0.2], [p.x0, p.y, h + 0.2]);
  k.shade(1);
  if (p.type !== 'portico') {
    drawLeanTo(k, S, p);
    return;
  }
  roof(k, { x0: p.x0 + 0.1, x1: p.x1 - 0.1, y0: y0 + 0.1, y1: p.y }, 'y', {
    h: h + 0.26,
    pitch: 0.62,
    ends: ['gable', 'wall'],
    roof: S.roofC,
    gable: (q) => q.ink(S.trim),
    trim: S.trim,
    near: false,
  });
}

// A spot for the mailbox next to the end of the drive: on either side of it, off every road nearby, or nowhere at all.
function besideRoad(
  tile: Pick<Site, 'streets' | 'lanes' | 'solid'>,
  [mx, my]: Point,
  [dx, dy]: Point,
  w: number,
): Point | null {
  const roads = [...tile.streets, ...tile.lanes];
  for (const side of [1, -1]) {
    let X = mx - dx * 0.9 + dy * side * (w / 2 + 0.6),
      Y = my - dy * 0.9 - dx * side * (w / 2 + 0.6),
      clear = false;
    for (let i = 0; i < 4 && !clear; i++) {
      const r = nearest(roads, X, Y, 15),
        need = r ? r.w / 2 + (r.walk ?? 0) + (r.walk ? 0.3 : 0.75) : 0;
      if (!r || r.d >= need) clear = true;
      else if (r.d < 0.05) break;
      else {
        const push = (need + 0.05 - r.d) / r.d;
        X += (X - r.x) * push;
        Y += (Y - r.y) * push;
      }
    }
    if (clear && Math.hypot(X - mx, Y - my) < w / 2 + 5 && !tile.solid(X, Y)) return [X, Y];
  }
  return null;
}

function mailbox(k: Kit, S: House, [X, Y]: Point) {
  const a = X - S.x,
    b = Y - S.y,
    x = a * S.u[0] + b * S.u[1],
    y = -a * S.u[1] + b * S.u[0],
    g = S.ground(x, y);
  k.ink(WHITE);
  k.box(x - 0.05, x + 0.05, y - 0.05, y + 0.05, g - 0.1, g + 1.05);
  k.ink(BLACK);
  k.box(x - 0.1, x + 0.1, y - 0.26, y + 0.24, g + 1.05, g + 1.28, true);
  k.ink(rgb('#b03027'));
  k.box(x + 0.1, x + 0.12, y - 0.05, y, g + 1.15, g + 1.4);
}
