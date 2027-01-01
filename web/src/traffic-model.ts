// Simulated traffic, without any drawing: how busy each hour is, the road network, and how cars drive on it.
// The daily pattern is made up to feel typical. It is NOT measured data, and the interface must say so.
// Units: metres, seconds, radians. x is east, y is north, headings are clockwise from north, cars keep right.

import type { Point, Rider, Tile } from './types.ts';

// The square a lane lies in, kept for who draws the cars.
export interface Land {
  i: number;
  j: number;
  H: Float32Array;
}
export interface Street {
  name: string;
  metres: number;
  cls: number;
  seen?: string;
}
// What the cars behind it need to know of a car.
export interface OnLane {
  s: number;
  v: number;
  len: number;
  paint: number;
  wait: number;
}
// Where pieces of road meet. phases: the big roads that take turns at its lights. lock: the car that may cross now.
interface Meeting<Way> {
  key: string;
  x: number;
  y: number;
  ins: Way[];
  outs: Way[];
  phases: string[] | null;
  junction: boolean;
  top: number;
  lock: OnLane | null;
  lockT: number;
  count: Map<string, number>;
  small: boolean;
}
// X, Y: its points. NX, NY: how far to step aside there for each metre to the right. C: metres from the start. V: the speed it allows.
// a0, a1: the heading at both ends. mx, my: its middle. back: the same piece the other way.
export interface Lane {
  road: Street;
  tile: Land | null;
  n: number;
  X: Float64Array;
  Y: Float64Array;
  NX: Float64Array;
  NY: Float64Array;
  C: Float64Array;
  V: Float64Array;
  cars: OnLane[];
  closed: boolean;
  dead: boolean;
  rev: boolean;
  from: Meeting<Lane>;
  to: Meeting<Lane>;
  back: Lane | null;
  len: number;
  a0: number;
  a1: number;
  mx: number;
  my: number;
}
export type Junction = Meeting<Lane>;
export interface Road extends Street {
  lanes: Lane[];
}
export interface Car extends OnLane {
  route: Lane[];
  prev: Lane | null;
  lat: number;
  brake: boolean;
  lock: Junction | null;
  lockD: number;
  kind: number;
  temper: number;
  x: number;
  y: number;
  a: number;
}
type Me = Pick<Rider, 'x' | 'y' | 'z' | 'a' | 'v'>;

// Share of the busiest moment, for each hour of a weekday.
const DAY = [
  0.05, 0.03, 0.02, 0.02, 0.05, 0.15, 0.42, 0.85, 1, 0.68, 0.45, 0.46, 0.52, 0.5, 0.52, 0.66, 0.88, 1, 0.92, 0.6, 0.4,
  0.28, 0.18, 0.1,
];
export function busyness(hour: number) {
  const h = ((hour % 24) + 24) % 24,
    i = Math.floor(h);
  return DAY[i] + (DAY[(i + 1) % 24] - DAY[i]) * (h - i);
}
export function level(h: number) {
  const b = busyness(h);
  if (b < 0.1) return 'almost none';
  if (b < 0.35) return 'light';
  return b < 0.8 ? 'moderate' : 'heavy';
}
// 0 in daylight, 1 in full dark. Same sun curve as sky.ts.
export const darkness = (h: number) => 1 - Math.min(1, Math.max(0, (Math.sin(((h - 6) / 12) * Math.PI) + 0.12) / 0.4));

// Road classes. perKm = cars per km in one direction at the busiest moment.
export const SIDE = 0,
  MAIN = 1,
  FAST = 2,
  CLASSES = [
    { perKm: 3, speed: 10.5 },
    { perKm: 27, speed: 16.5 },
    { perKm: 34, speed: 27 },
  ];
// Tiles do not carry the road class, so guess it from the name and how much of the road is loaded.
export function guessClass(name: string, metres: number) {
  if (/\b(bypass|interstate|expressway|freeway)\b/i.test(name)) return FAST;
  return /\b(road|highway|boulevard|parkway)( (north|south)?(east|west)?)?$/i.test(name) || metres > 1600 ? MAIN : SIDE;
}

export const RANGE = 500,
  GONE = 530,
  MAX = 200,
  LANE = 1.75;
const SEEN = 430,
  BEHIND = 110,
  ACC = 1.8,
  DEC = 2.5,
  GREEN = 26,
  SHORT = 9,
  ALLRED = 3;
const angle = (a: number, b: number) => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

// One direction of travel along one piece of road between two junctions.
function makeLane(P: Point[], road: Road, tile: Land | null, from: Junction, to: Junction, rev: boolean) {
  const n = P.length,
    L: Lane = {
      road,
      tile,
      n,
      X: new Float64Array(n),
      Y: new Float64Array(n),
      NX: new Float64Array(n),
      NY: new Float64Array(n),
      C: new Float64Array(n),
      V: new Float64Array(n),
      cars: [],
      closed: false,
      dead: false,
      rev,
      from,
      to,
      back: null,
      len: 0,
      a0: 0,
      a1: 0,
      mx: 0,
      my: 0,
    };
  for (let i = 0; i < n; i++) {
    L.X[i] = P[i][0];
    L.Y[i] = P[i][1];
    if (i) L.C[i] = L.C[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  }
  const H: number[] = [];
  for (let i = 0; i + 1 < n; i++) H.push(Math.atan2(L.X[i + 1] - L.X[i], L.Y[i + 1] - L.Y[i]));
  for (let i = 0; i < n; i++) {
    const a = H[Math.max(0, i - 1)],
      b = H[Math.min(n - 2, i)],
      t = angle(a, b),
      m = a + t / 2,
      k = 1 / Math.max(0.67, Math.cos(t / 2));
    L.NX[i] = Math.cos(m) * k;
    L.NY[i] = -Math.sin(m) * k;
    const seg = i && i < n - 1 ? (L.C[i + 1] - L.C[i - 1]) / 2 : 0;
    L.V[i] = seg ? Math.max(4, Math.sqrt((2.2 * seg) / Math.max(0.001, Math.abs(t)))) : 99;
  }
  for (let i = n - 2; i >= 0; i--)
    L.V[i] = Math.min(L.V[i], Math.sqrt(L.V[i + 1] ** 2 + 2 * ACC * (L.C[i + 1] - L.C[i]))); // slow down before a bend, not in it
  L.len = L.C[n - 1];
  L.a0 = H[0];
  L.a1 = H[n - 2];
  L.mx = (L.X[0] + L.X[n - 1]) / 2;
  L.my = (L.Y[0] + L.Y[n - 1]) / 2;
  return L;
}

// The road network for the loaded tiles. Points shared by several roads become junctions; tile borders just join up.
export class Network {
  declare tiles: Map<string, Lane[]>;
  declare nodes: Map<string, Junction>;
  declare roads: Map<string, Road>;
  declare lanes: Lane[];
  constructor() {
    this.nodes = new Map();
    this.roads = new Map();
    this.tiles = new Map();
    this.lanes = [];
  }
  // roads: [name, points in tile-local metres]; (ox,oy) is the tile corner; tag is kept on each lane for the caller.
  add(key: string, roads: NonNullable<Tile['roads']>, ox: number, oy: number, tag: Land | null = null) {
    if (this.tiles.has(key)) this.remove(key);
    const id = (p: Point) => `${Math.round((p[0] + ox) * 10)},${Math.round((p[1] + oy) * 10)}`,
      uses = new Map<string, number>(),
      lanes: Lane[] = [];
    for (const [, P] of roads)
      for (const p of P) {
        const k = id(p);
        uses.set(k, (uses.get(k) || 0) + 1);
      }
    for (const [full, P] of roads) {
      let run: Point[] = [];
      const name = full.replace(/ (north|south)(east|west)$/i, ''); // one road, even where the suffix comes and goes

      for (let i = 0; i < P.length; i++) {
        const p: Point = [P[i][0] + ox, P[i][1] + oy],
          q = run.at(-1);
        if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) run.push(p);
        if (run.length > 1 && (i === P.length - 1 || (uses.get(id(P[i])) ?? 0) > 1)) {
          this.#edge(name, run, lanes, tag);
          run = [p];
        }
      }
    }
    this.tiles.set(key, lanes);
    this.#refresh();
  }
  remove(key: string) {
    const lanes = this.tiles.get(key);
    if (!lanes) return;
    this.tiles.delete(key);
    for (const L of lanes) {
      L.dead = true;
      const r = this.roads.get(L.road.name);
      if (r && !L.rev) {
        r.metres -= L.len;
        r.lanes.splice(r.lanes.indexOf(L), 1);
        if (!r.lanes.length) this.roads.delete(r.name);
      }
      L.from.outs.splice(L.from.outs.indexOf(L), 1);
      L.to.ins.splice(L.to.ins.indexOf(L), 1);
      for (const n of [L.from, L.to]) if (!n.outs.length && !n.ins.length) this.nodes.delete(n.key);
    }
    this.#refresh();
  }
  #node(p: Point) {
    const k = `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
    let n = this.nodes.get(k);
    if (!n)
      this.nodes.set(
        k,
        (n = {
          key: k,
          x: p[0],
          y: p[1],
          ins: [],
          outs: [],
          phases: null,
          junction: false,
          top: 0,
          lock: null,
          lockT: 0,
          count: new Map(),
          small: false,
        }),
      );
    return n;
  }
  #edge(name: string, P: Point[], lanes: Lane[], tag: Land | null) {
    let r = this.roads.get(name);
    if (!r) this.roads.set(name, (r = { name, metres: 0, cls: SIDE, lanes: [] }));
    const from = this.#node(P[0]),
      to = this.#node(P[P.length - 1]),
      A = makeLane(P, r, tag, from, to, false),
      B = makeLane([...P].reverse(), r, tag, to, from, true);
    A.back = B;
    B.back = A;
    r.metres += A.len;
    r.lanes.push(A);
    for (const L of [A, B]) {
      L.from.outs.push(L);
      L.to.ins.push(L);
      lanes.push(L);
    }
  }
  #refresh() {
    for (const r of this.roads.values()) {
      const now = `${r.metres.toFixed(1)}/${r.lanes.length}`;
      if (r.seen === now) continue;
      r.seen = now;
      r.cls = guessClass(r.name, r.metres);
      for (const L of r.lanes) if (L.back) L.back.closed = r.cls === FAST || divided(L, r);
    }
    for (const n of this.nodes.values()) survey(n);
    this.lanes.length = 0;
    for (const l of this.tiles.values()) for (const L of l) this.lanes.push(L);
  }
}

// What kind of junction this is, from the lanes that meet there.
function survey(n: Junction) {
  n.top = 0;
  const count = new Map<string, number>();
  let e = 0;
  for (const L of n.outs) {
    n.top = Math.max(n.top, L.road.cls);
    count.set(L.road.name, (count.get(L.road.name) || 0) + 1);
    e++;
  }
  for (const L of n.ins) if (!L.back || !n.outs.includes(L.back)) e++;
  n.junction = e > 2;
  n.count = count;
  const big = n.junction ? [...new Set(n.outs.filter((L) => L.road.cls === MAIN).map((L) => L.road.name))].sort() : [];
  n.phases = big.length > 1 ? big : null;
  n.small = n.outs.some((L) => L.road.cls === SIDE);
}
// Is this half of a divided road? Then the same road runs the other way, close by on the left. Such halves are one-way.
function divided(L: Lane, road: Road) {
  let hits = 0;
  for (const u of [0.2, 0.5, 0.8]) {
    const d = L.len * u;
    let i = 0;
    while (i < L.n - 2 && L.C[i + 1] < d) i++;
    const k = (d - L.C[i]) / (L.C[i + 1] - L.C[i]),
      x = L.X[i] + (L.X[i + 1] - L.X[i]) * k,
      y = L.Y[i] + (L.Y[i + 1] - L.Y[i]) * k,
      h = Math.atan2(L.X[i + 1] - L.X[i], L.Y[i + 1] - L.Y[i]);
    const beside = road.lanes.some((M) => {
      if (M === L || Math.hypot(M.mx - x, M.my - y) > M.len + 40) return false;
      for (let j = 0; j + 1 < M.n; j++) {
        const dx = M.X[j + 1] - M.X[j],
          dy = M.Y[j + 1] - M.Y[j],
          l = Math.hypot(dx, dy),
          t = ((x - M.X[j]) * dx + (y - M.Y[j]) * dy) / (l * l);
        if (t < 0 || t > 1) continue;
        const px = M.X[j] + dx * t - x,
          py = M.Y[j] + dy * t - y,
          right = px * Math.cos(h) - py * Math.sin(h);
        if (right < -4 && right > -28 && (dx * Math.sin(h) + dy * Math.cos(h)) / l < -0.9) return true;
      }
      return false;
    });
    if (beside) hits++;
  }
  return hits >= 2;
}

const out = { x: 0, y: 0, a: 0 };
function along(L: Lane, d: number, lat: number) {
  let i = 0;
  while (i < L.n - 2 && L.C[i + 1] < d) i++;
  const k = (d - L.C[i]) / (L.C[i + 1] - L.C[i]),
    dx = L.X[i + 1] - L.X[i],
    dy = L.Y[i + 1] - L.Y[i];
  out.x = L.X[i] + dx * k + (L.NX[i] + (L.NX[i + 1] - L.NX[i]) * k) * lat;
  out.y = L.Y[i] + dy * k + (L.NY[i] + (L.NY[i + 1] - L.NY[i]) * k) * lat;
  out.a = Math.atan2(dx, dy);
  return out;
}
// Curve from one lane to the next, so cars turn corners instead of snapping. d runs from -R to R around the junction.
function corner(A: Lane, B: Lane, d: number, lat: number) {
  const R = Math.min(7, A.len / 2, B.len / 2);
  if (Math.abs(d) >= R) return d < 0 ? along(A, A.len + d, lat) : along(B, d, lat);
  along(A, A.len - R, lat);
  const x0 = out.x,
    y0 = out.y,
    a0 = out.a;
  along(B, R, lat);
  const x1 = out.x,
    y1 = out.y,
    a1 = out.a,
    k = R * (B === A.back ? 0.95 : 0.6),
    t = (d + R) / (2 * R),
    s = 1 - t,
    p = s * s * s,
    q = 3 * s * s * t,
    r = 3 * s * t * t,
    w = t * t * t;
  out.x = p * x0 + q * (x0 + Math.sin(a0) * k) + r * (x1 - Math.sin(a1) * k) + w * x1;
  out.y = p * y0 + q * (y0 + Math.cos(a0) * k) + r * (y1 - Math.cos(a1) * k) + w * y1;
  out.a = a0 + angle(a0, a1) * t;
  return out;
}
// Where a car's path is, d metres ahead of (or behind) its middle. The result is reused: copy what you need.
export function pathAt(c: Car, ahead: number) {
  let k = 0,
    L = c.route[0],
    d = ahead + c.s;
  if (d < 0 && !c.prev) d = 0;
  if (d < L.len / 2)
    return c.prev ? corner(c.prev, L, Math.max(d, -c.prev.len), c.lat) : along(L, Math.max(0, d), c.lat);
  while (d > L.len / 2 && k + 1 < c.route.length) {
    const N = c.route[k + 1];
    if (d - L.len < N.len / 2) return corner(L, N, d - L.len, c.lat);
    d -= L.len;
    L = N;
    k++;
  }
  return along(L, Math.min(d, L.len), c.lat);
}

// What a car has to mind while it drives: the speed it wants, and how far off and how fast the next thing ahead is. Reused for every car.
const mind = { want: 0, gap: 0, lead: 0 };
const nextIs = (gap: number, speed: number) => {
  if (gap >= mind.gap) return;
  mind.gap = gap;
  mind.lead = speed;
};
// Where along its path a car comes closest to the rider, -1 when that is behind it. Reused as well. side: how far to the right of the path
// the rider is there, face: 1 when they look the same way, -1 when they come towards it.
const pass = { near: 0, at: 0, side: 0, face: 0 };
function meet(c: Car, me: Me) {
  pass.near = 1e9;
  pass.at = 0;
  for (let q = 0; q <= 48; q += 2) {
    pathAt(c, q);
    const ex = me.x - out.x,
      ey = me.y - out.y,
      m = ex * ex + ey * ey;
    if (m >= pass.near) continue;
    pass.near = m;
    pass.at = q;
    pass.side = ex * Math.cos(out.a) - ey * Math.sin(out.a);
    pass.face = Math.cos(me.a - out.a);
    if (q === 0 && ex * Math.sin(out.a) + ey * Math.cos(out.a) < -c.len / 2) pass.at = -1;
  }
}
// The speed for a turn of t radians into lane B.
const turnSpeed = (t: number, B: Lane) => {
  if (t > 0.6) return 4.5;
  return t > 0.3 ? 8 : B.V[0];
};
function unlock(c: Car) {
  if (c.lock?.lock === c) c.lock.lock = null;
}

const blank = (): Car => ({
  route: [],
  prev: null,
  s: 0,
  v: 0,
  lat: LANE,
  brake: false,
  lock: null,
  lockD: 0,
  wait: 0,
  kind: 0,
  len: 0,
  paint: 0,
  temper: 1,
  x: 0,
  y: 0,
  a: 0,
});

export class Traffic {
  declare net: Network;
  declare cars: Car[];
  declare spare: Car[];
  declare rng: () => number;
  declare t: number;
  declare hour: number;
  declare busy: number;
  declare fillUntil: number;
  declare next: number;
  declare near: Lane[][];
  declare metres: number[];
  declare count: number[];
  declare lx: number;
  declare ly: number;
  constructor(rng = Math.random) {
    this.net = new Network();
    this.cars = [];
    this.spare = [];
    this.rng = rng;
    this.t = 0;
    this.hour = 13;
    this.busy = busyness(13);
    this.fillUntil = 0;
    this.next = 0;
    this.near = [[], [], []];
    this.metres = [0, 0, 0];
    this.count = [0, 0, 0];
    this.lx = NaN;
    this.ly = NaN;
  }
  // Moving the time slider refills the streets at once; cars are then allowed to appear in view.
  setHour(h: number) {
    if (h === this.hour) return;
    this.hour = h;
    this.busy = busyness(h);
    this.fillUntil = this.t + 0.6;
    this.next = 0;
  }
  #hidden(x: number, y: number, me: Me) {
    const dx = x - me.x,
      dy = y - me.y,
      d = Math.hypot(dx, dy);
    return d > SEEN || (d > BEHIND && (dx * Math.sin(me.a) + dy * Math.cos(me.a)) / d < 0.35);
  }
  #drop(i: number) {
    const c = this.cars[i],
      q = c.route[0].cars;
    q.splice(q.indexOf(c), 1);
    unlock(c);
    c.lock = null;
    c.prev = null;
    c.route.length = 0;
    this.cars[i] = this.cars[this.cars.length - 1];
    this.cars.pop();
    this.spare.push(c);
  }
  target(cls: number) {
    return (this.metres[cls] / 1000) * CLASSES[cls].perKm * this.busy;
  }
  // Counts the cars and the metres of road around the rider, for each class of road.
  #measure(me: Me) {
    const { near, metres, count } = this;
    for (let k = 0; k < 3; k++) {
      near[k].length = 0;
      metres[k] = 0;
      count[k] = 0;
    }
    for (const L of this.net.lanes)
      if (!L.closed && Math.hypot(L.mx - me.x, L.my - me.y) < RANGE) {
        near[L.road.cls].push(L);
        metres[L.road.cls] += L.len;
      }
    for (const c of this.cars) count[c.route[0].road.cls]++;
  }
  // Takes cars away where there are too many: out of sight, or anywhere but close by while the streets are refilled.
  #thin(me: Me, fit: number, fill: boolean) {
    const { count } = this;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i],
        k = c.route[0].road.cls;
      if (count[k] <= this.target(k) * fit * (fill ? 1 : 1.15) + 1) continue;
      if (fill ? Math.hypot(c.x - me.x, c.y - me.y) > 40 : this.#hidden(c.x, c.y, me)) {
        this.#drop(i);
        count[k]--;
      }
    }
  }
  #populate(me: Me) {
    this.#measure(me);
    const fill = this.t < this.fillUntil,
      total = this.target(0) + this.target(1) + this.target(2),
      fit = Math.min(1, MAX / (total || 1));
    this.#thin(me, fit, fill);
    for (let k = 0; k < 3; k++) {
      let need = Math.floor(this.target(k) * fit + 0.5) - this.count[k],
        tries = fill ? need * 8 : Math.min(30, need * 6);
      while (need > 0 && tries-- > 0 && this.cars.length < MAX) if (this.#spawn(k, me, fill)) need--;
    }
  }
  #spawn(k: number, me: Me, fill: boolean) {
    const A = this.near[k];
    if (!A.length) return false;
    let L: Lane | null = null,
      r = this.rng() * this.metres[k];
    for (const l of A)
      if ((r -= l.len) <= 0) {
        L = l;
        break;
      }
    if (!L || L.len < 8) return false;
    const s = 3 + this.rng() * (L.len - 6);
    along(L, s, LANE);
    const x = out.x,
      y = out.y,
      d = Math.hypot(x - me.x, y - me.y);
    if (d > RANGE || (fill ? d < 25 : !this.#hidden(x, y, me))) return false;
    for (const c of this.cars) if (Math.abs(c.x - x) < 11 && Math.abs(c.y - y) < 11) return false;
    this.place(L, s, CLASSES[k].speed * 0.7);
    return true;
  }
  place(L: Lane, s: number, v = 0) {
    const c = this.spare.pop() || blank(),
      r = this.rng;
    c.route.length = 0;
    c.route.push(L);
    c.prev = null;
    c.s = s;
    c.v = v;
    c.lat = LANE;
    c.brake = false;
    c.lock = null;
    c.lockD = 0;
    c.wait = 0;
    c.kind = r() < 0.55 ? 0 : 1;
    c.len = c.kind ? 4.8 : 4.6;
    c.paint = r();
    c.temper = 0.88 + r() * 0.24;
    along(L, s, LANE);
    c.x = out.x;
    c.y = out.y;
    c.a = out.a;
    L.cars.push(c);
    this.cars.push(c);
    return c;
  }

  // me = {x,y,a,v}: the rider
  step(dt: number, me: Me) {
    this.t += dt;
    if (!(Math.hypot(me.x - this.lx, me.y - this.ly) < 60)) this.fillUntil = this.t + 3; // start, or jumped to another street
    this.lx = me.x;
    this.ly = me.y;
    if (this.t >= this.next) {
      this.next = this.t + 0.3;
      this.#populate(me);
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (
        c.route[0].dead ||
        !this.#drive(c, dt, me) ||
        Math.hypot(c.x - me.x, c.y - me.y) > GONE ||
        (c.wait > 75 && this.#hidden(c.x, c.y, me))
      )
        this.#drop(i);
    }
  }
  #choose(L: Lane) {
    const o = L.to.outs;
    let sum = 0,
      pick: Lane | null = null;
    for (const N of o) {
      if (N === L.back || N.closed || N.dead) continue;
      const w = this.#weight(L, N);
      sum += w;
      if (this.rng() * sum < w) pick = N;
    }
    if (pick) return pick;
    if (L.back && !L.back.closed) return L.back;
    let best = 30;
    for (const N of this.net.lanes) {
      if (N.closed || N === L.back) continue;
      const dx = N.X[0] - L.to.x,
        dy = N.Y[0] - L.to.y,
        d = Math.hypot(dx, dy);
      if (d < best && Math.cos(angle(L.a1, N.a0)) > 0.7 && dx * Math.sin(L.a1) + dy * Math.cos(L.a1) >= 0) {
        best = d;
        pick = N;
      }
    } // small gap in the map
    return pick;
  }
  #weight(L: Lane, N: Lane) {
    const t = Math.abs(angle(L.a1, N.a0));
    return CLASSES[N.road.cls].perKm * (N.road === L.road ? 7 : 1) * (t > 2.3 ? 0.05 : 1);
  }
  // Must this car give way at the junction between L and N?
  #yields(L: Lane, N: Lane) {
    const n = L.to,
      t = angle(L.a1, N.a0);
    return L.road.cls < n.top || ((n.count.get(L.road.name) ?? 2) < 2 && !n.phases) || t < -0.6;
  }
  // Invisible traffic lights: each big road gets a turn, side streets share a short one.
  #green(n: Junction, phases: string[], L: Lane) {
    const m = phases.length,
      t = this.t % (m * GREEN + (n.small ? SHORT : 0)),
      j = phases.indexOf(L.road.name),
      on = t - (j < 0 ? m : j) * GREEN;
    return on >= 0 && on < (j < 0 ? SHORT : GREEN) - ALLRED;
  }
  #clear(c: Car, L: Lane) {
    if (c.wait > 12) return true;
    for (const M of L.to.ins) {
      if (M === L) continue;
      for (const o of M.cars) if (o !== c && o.v > 1.5 && M.len - o.s < Math.max(14, o.v * 3.2)) return false;
    }
    return true;
  }
  // Chooses the lanes for the next 65 m.
  #plan(R: Lane[], left: number) {
    for (let d = left; d < 65 && R.length < 7; d += R[R.length - 1].len) {
      const N = this.#choose(R[R.length - 1]);
      if (!N) break;
      R.push(N);
    }
  }
  // The car ahead, on this lane or the next ones along the route.
  #follow(c: Car) {
    const R = c.route;
    let d = -c.s;
    for (let k = 0; k < R.length && d < 65 && mind.gap > 1e8; d += R[k++].len)
      for (const o of R[k].cars) {
        if (o === c || (k === 0 && (o.s < c.s || (o.s === c.s && o.paint < c.paint)))) continue;
        nextIs(d + o.s - (o.len + c.len) / 2, o.v);
      }
  }
  // Is it not our go at the end of lane k, g metres ahead of the car? If it is, the car takes the junction. d: how far off the junction is.
  #mustStop(c: Car, k: number, d: number, g: number) {
    const A = c.route[k],
      B = c.route[k + 1],
      n = A.to;
    if (n.phases && A.len > 25 && !this.#green(n, n.phases, A)) return true;
    if (mind.gap < d + c.len / 2 + 2 && mind.lead < 1.5 && c.wait < 25) return true; // no room beyond: keep the junction free
    if (!this.#yields(A, B)) return !!n.lock && c.wait < 25;
    if (g >= 9 || n.lock || (k > 0 && c.lock) || !this.#clear(c, A)) return true;
    unlock(c);
    n.lock = c;
    n.lockT = this.t + 9;
    c.lock = n;
    c.lockD = d + 8;
    return false;
  }
  // Junctions ahead: slow for the turn, and stop at the line when it is not our go.
  #heed(c: Car, left: number) {
    const R = c.route;
    let d = left,
      held = false;
    for (let k = 0; k + 1 < R.length && d < 55; d += R[++k].len) {
      const A = R[k],
        B = R[k + 1],
        n = A.to,
        vt = turnSpeed(Math.abs(angle(A.a1, B.a0)), B);
      mind.want = Math.min(mind.want, Math.sqrt(vt * vt + 2 * ACC * Math.max(0, d - 5)));
      if (!n.junction || held || (k && A.len < 14)) continue; // tiny links count as part of the junction before them
      const g = d - 4.5 - c.len / 2;
      if (g < -0.5 || c.v * c.v > 9 * (g + 0.5)) continue; // over the line, or too late to stop gently
      if (n.lock && (this.t > n.lockT || n.lock.wait > 3)) n.lock = null;
      if (n.lock === c || !this.#mustStop(c, k, d, g)) continue;
      held = true;
      if (g >= mind.gap) continue;
      mind.gap = Math.max(0, g) + 2;
      mind.lead = 0;
    }
  }
  // The rider. Returns how far to the right the car wants to drive.
  #avoid(c: Car, me: Me) {
    const far = me.z > 4 ? 1e9 : Math.hypot(me.x - c.x, me.y - c.y); // flying over is not in the way
    if (far >= 55) return LANE;
    meet(c, me);
    if (pass.at < 0) return LANE;
    let lat = LANE;
    const mid = pass.side + c.lat,
      same = pass.face > 0;
    if (Math.abs(mid) < 2.4 && mid < 0.9 && (me.v < 1.2 || !same)) {
      lat = 2.9;
      mind.want = Math.min(mind.want, Math.max(4.5, far * 0.35));
    } // edge past a rider who stands on, or comes along, the centre line
    if (Math.abs(mid - lat) < 2 && pass.near < 64)
      nextIs(pass.at - c.len / 2 - (same ? 7 : 2), same ? Math.max(0, me.v * pass.face) : 0);
    return lat;
  }
  // Intelligent driver model: speed up towards the wanted speed, keep a time gap to what is ahead.
  #speed(c: Car, dt: number) {
    const { want, gap, lead } = mind,
      s = 2 + Math.max(0, c.v * 1.3 + (c.v * (c.v - lead)) / (2 * Math.sqrt(ACC * DEC)));
    let a = ACC * (1 - (c.v / Math.max(0.5, want)) ** 4 - (gap < 1e8 ? (s / Math.max(0.3, gap)) ** 2 : 0));
    a = Math.max(-8, Math.min(ACC, a));
    c.v = Math.max(0, c.v + a * dt);
    if (gap < 0.4) c.v = 0;
    c.brake = a < -0.7 || c.v < 0.3;
    c.wait = c.v < 0.5 ? c.wait + dt : 0;
  }
  // Moves the car along its route. False at the end of it.
  #move(c: Car, go: number) {
    const R = c.route;
    c.s += go;
    if (c.lock && (c.lockD -= go) < 0) {
      unlock(c);
      c.lock = null;
    }
    while (c.s >= R[0].len) {
      if (R.length < 2) return false;
      const A = R[0];
      R.shift();
      c.s -= A.len;
      c.prev = A;
      A.cars.splice(A.cars.indexOf(c), 1);
      R[0].cars.push(c);
    }
    return true;
  }
  #drive(c: Car, dt: number, me: Me) {
    const L = c.route[0],
      left = L.len - c.s;
    this.#plan(c.route, left);
    let i = 0;
    while (i < L.n - 2 && L.C[i + 1] < c.s) i++;
    mind.want = Math.min(
      CLASSES[L.road.cls].speed * c.temper * (1 - 0.3 * this.busy),
      Math.sqrt(L.V[i + 1] ** 2 + 2 * ACC * (L.C[i + 1] - c.s)),
    );
    mind.gap = 1e9;
    mind.lead = 0;
    this.#follow(c);
    this.#heed(c, left);
    const lat = this.#avoid(c, me);
    c.lat += Math.max(-1, Math.min(1, lat - c.lat)) * Math.min(1, dt * 1.6) * Math.min(1, c.v / 3);
    this.#speed(c, dt);
    if (!this.#move(c, c.v * dt)) return false;
    // place the car by its two axles, so it points along its path
    pathAt(c, 1.35);
    const fx = out.x,
      fy = out.y;
    pathAt(c, -1.35);
    c.x = (fx + out.x) / 2;
    c.y = (fy + out.y) / 2;
    if (Math.hypot(fx - out.x, fy - out.y) > 0.5) c.a = Math.atan2(fx - out.x, fy - out.y);
    return true;
  }
}
