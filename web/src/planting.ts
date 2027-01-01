// Where planting and small things stand that no map has: hedges, flowering trees, pines, car park islands, lamp posts,
// parked cars, street lights and stop signs.
// They are estimated. Rules place them, always in the same spot, and keep them off roads, driveways, paths and doors. Worked out with the
// rest of a square, in a worker. garden.ts draws what is close by.
import type { Opening, Plane } from './buildings/kit.ts';
import type { Planned } from './tile-shape.ts';
import type { Point, Segment, Site } from './types.ts';
import { at } from './buildings/kit.ts';
import { nearest, inside } from './buildings/footprint.ts';
import { here } from './buildings/region.ts';
import { paved } from './materials.ts';
// In the order they travel in.
export const PLANTS = [
  'bed',
  'hedge',
  'shrub',
  'island',
  'lamp',
  'sedan',
  'suv',
  'bloom',
  'pine',
  'streetlight',
  'stopsign',
] as const;
export type Plant = (typeof PLANTS)[number];
// Six numbers for each thing: x, y, ground, turn, size and tint.
export type Planted = Partial<Record<Plant, Float32Array>>;
// One thing in tile metres.
type Spot = [x: number, y: number, turn: number, size: number, tint: number];
type Plan = Record<Plant, Spot[]>;
// A wall where plants may stand, and the stretches that stay free, such as a door.
export interface Bed {
  W: Plane;
  l: number;
  front: boolean;
  no: [from: number, to: number][];
}
// What planting asks of a building's plan. Each kind of building has only some of it. F is a number for a row of townhouses only.
export interface Grounds {
  u?: Point;
  P?: Point[];
  F?: unknown;
  H?: number;
  N?: { ux: number; uy: number; L: number; D: number };
  homes?: unknown[];
  shop?: boolean;
  edges?: { W: Plane; l: number; front?: boolean; ops: Opening[] }[];
  beds?: Bed[];
}
type Around = Pick<Site, 'solid' | 'streets' | 'lanes' | 'aisles' | 'drives' | 'stalls'> & {
  paths: Segment[];
  roads?: Line[];
};
// A way as its points and its width in metres.
type Line = [path: Point[], width: number];
type Free = (x: number, y: number, r: number, me?: number) => boolean;
const SIZE = 512,
  UNIT = 1.2;
const dice = (x: number, y: number, n = 0) => {
  const v = Math.sin(Math.round(x * 2) * 12.9898 + Math.round(y * 2) * 78.233 + n * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

// Townhouses are kept as rows and not outlines, so their footprint comes from the row.
export const row = ({ homes, F, x: sx, y: sy, u, reach }: Planned) =>
  homes && typeof F === 'number' && F && u && sx !== undefined && sy !== undefined
    ? [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([a, b]): Point => {
        const x = a * reach,
          y = b * F;
        return [sx + x * u[0] - y * u[1], sy + x * u[1] + y * u[0]];
      })
    : null;
// What stands where in one tile: {kind: [[x, y, turn, size, tint], ...]} in tile metres. c is what tile-mesh.ts knows about the tile.
export function plan(c: Around, specs: Planned[], { south = true, city = false } = {}) {
  const out: Plan = {
      bed: [],
      hedge: [],
      shrub: [],
      island: [],
      lamp: [],
      sedan: [],
      suv: [],
      bloom: [],
      pine: [],
      streetlight: [],
      stopsign: [],
    },
    drives = pieces(c.drives);
  const rows = specs.map(row).filter((P) => P !== null),
    solid = (x: number, y: number, me?: number) => c.solid(x, y, me) || rows.some((P) => inside(P, x, y));
  const ways = [...c.streets, ...c.lanes, ...drives, ...c.paths],
    off = (x: number, y: number, r: number) =>
      !ways.some((s) => {
        const f = Math.max(0, Math.min(1, ((x - s.x) * s.dx + (y - s.y) * s.dy) / s.l2)),
          a = x - s.x - s.dx * f,
          b = y - s.y - s.dy * f;
        return a * a + b * b < (s.w / 2 + r) ** 2;
      });
  // Free ground: inside the tile, r metres from every way and building, and off the car parks.
  const free: Free = (x, y, r, me) =>
    x > 1 &&
    y > 1 &&
    x < SIZE - 1 &&
    y < SIZE - 1 &&
    !solid(x, y, me) &&
    (r < 1 || ![0, 1, 2, 3].some((i) => solid(x + [r, 0, -r, 0][i], y + [0, r, 0, -r][i], me))) &&
    off(x, y, r) &&
    !(c.aisles.length && nearest(c.aisles, x, y, 8.7 + r));
  const stalls = (c.stalls || []).filter(([x, y, ox, oy]) =>
      [-1.7, 0, 1.7].every((d) => off(x + ox * d, y + oy * d, 0.7)),
    ),
    tree = (kind: Plant, x: number, y: number, r: number) => {
      if (!free(x, y, r) || out[kind].some((q) => Math.hypot(q[0] - x, q[1] - y) < 4)) return false;
      out[kind].push([x, y, dice(x, y, 3) * 6.28, dice(x, y, 4), dice(x, y, 5)]);
      return true;
    };
  if (!city)
    for (const s of specs) {
      const cx = s.cx ?? s.x,
        cy = s.cy ?? s.y;
      if (cx === undefined || cy === undefined) continue;
      const beds: Bed[] =
        s.beds ||
        (s.edges && !s.shop && s.P && s.H !== undefined && s.H < 16
          ? s.edges
              .filter((e) => e.front && e.l > 6)
              .map((e) => ({
                W: e.W,
                l: e.l,
                front: true,
                no: e.ops.filter((o) => o.t !== 'window').map((o): [number, number] => [o.s0 - 1, o.s1 + 1]),
              }))
          : []);
      for (const { W, l, front, no } of beds) {
        const n = Math.floor((l - 0.6) / UNIT),
          turn = Math.atan2(W.dy, W.dx);
        for (let i = 0; i < n; i++) {
          const a = (l - n * UNIT) / 2 + (i + 0.5) * UNIT,
            [x, y] = at(W, a, 0, 0.75);
          if (no.some(([p, q]) => a > p - 0.6 && a < q + 0.6) || !free(x, y, 0.6)) continue;
          // Long runs of hedge with round shrubs between them. The back gets less.
          const run = dice(W.x + Math.floor(i / 5) * 7, W.y, 1);
          if (!front && run < 0.45) continue;
          out.bed.push([x, y, turn, 1, 0]);
          if (run < 0.78) out.hedge.push([x, y, turn, 0.85 + 0.2 * dice(W.x, W.y), dice(W.x, W.y, 2)]);
          else out.shrub.push([x, y, dice(x, y) * 6, 0.8 + 0.4 * dice(x, y, 1), dice(x, y, 2)]);
        }
        if (front && s.beds)
          for (const a of [1, l - 1, ...(l > 30 ? [l / 2] : [])]) {
            const [x, y] = at(W, a, 0, 6.6);
            if (dice(x, y, 7) < 0.75) tree('bloom', x, y, 1);
          }
      }
      // A house: sometimes a flowering tree in front and, in the South, tall pines behind it. Rows of townhouses stand too close for those.
      const home = s.reach ? s.u : undefined,
        fx = home ? home[1] : 0,
        fy = home ? -home[0] : 0,
        d = s.homes && typeof s.F === 'number' ? s.F : s.reach; // townhouses know how deep they are, and both look towards -y
      if (home && dice(cx, cy, 8) < 0.3) tree('bloom', cx + fx * (d + 3) - fy * 4, cy + fy * (d + 3) + fx * 4, 1.2);
      if (south && !s.homes && (home || s.beds)) {
        const N = s.N,
          back = home
            ? { x: -fx, y: -fy, deep: d, wide: s.reach }
            : N && { x: -N.uy, y: N.ux, deep: N.D / 2, wide: N.L / 2 },
          n = back ? Math.round(dice(cx, cy, 9) * (s.beds ? 6 : 3)) : 0;
        for (let i = 0; back && i < n; i++) {
          const o = (dice(cx, cy, 10 + i) * 2 - 1) * back.wide,
            q = back.deep + 3 + dice(cx, cy, 20 + i) * 7;
          tree('pine', cx + back.x * q - back.y * o, cy + back.y * q + back.x * o, 1.5);
        }
      }
      // Lamp posts along the lanes beside small offices.
      if (s.beds)
        for (const e of c.lanes) {
          const l = Math.sqrt(e.l2);
          for (let a = 12; a < l; a += 26) {
            const x = e.x + (e.dx * a) / l - (e.dy / l) * (e.w / 2 + 0.9),
              y = e.y + (e.dy * a) / l + (e.dx / l) * (e.w / 2 + 0.9);
            if (
              Math.hypot(x - cx, y - cy) < s.reach + 30 &&
              free(x, y, 0.35) &&
              !out.lamp.some((q) => Math.hypot(q[0] - x, q[1] - y) < 18)
            )
              out.lamp.push([x, y, 0, 1, 0]);
          }
        }
    }
  if (!city) streets(c.roads || [], free, out);
  // Car parks: a planted island at the end of a row, cars in about four stalls of ten.
  const taken: Point[] = [],
    room = (x: number, y: number, ox: number, oy: number) =>
      !taken.some((q) => {
        const a = x - q[0],
          b = y - q[1],
          d = Math.hypot(a, b);
        return d < 2.5 || (d < 4.9 && Math.abs(a * ox + b * oy) > Math.abs(a * oy - b * ox));
      });
  for (const [x, y, ox, oy, end] of stalls)
    if (end && !city && room(x, y, ox, oy)) {
      taken.push([x, y]);
      out.island.push([x, y, Math.atan2(oy, ox), 1, 0]);
      const k = dice(x, y, 1);
      if (k < 0.3) out.lamp.push([x, y, 0, 1.25, 0]);
      else if (k < 0.75) out.bloom.push([x, y, k * 9, 0.1 + k * 0.5, dice(x, y, 5)]);
      else out.shrub.push([x, y, 0, 1.2, k]);
    }
  for (const [x, y, ox, oy, end] of stalls)
    if ((!end || city) && dice(x, y, 6) < 0.42 && room(x, y, ox, oy)) {
      taken.push([x, y]);
      const k = dice(x, y, 2),
        back = dice(x, y, 3) < 0.2 ? Math.PI : 0;
      out[k < 0.5 ? 'sedan' : 'suv'].push([x, y, Math.atan2(oy, ox) + back, 1, dice(x, y, 4)]);
    }
  return out;
}

// Street lights along streets, and stop signs where a small street meets a wider one. Both stand on the verge, right of the traffic they
// face. garden.ts leaves out those near a real one. roads: [line, width] of streets with a name or wider than a lane.
const LIGHTS = 55,
  BIG = 11;
function streets(roads: Line[], free: Free, out: Plan) {
  const beside = (kind: Plant, x: number, y: number, ux: number, uy: number, w: number, apart: number) => {
    for (const o of [1.3, 2.2, 3.2]) {
      const a = x + uy * (w / 2 + o),
        b = y - ux * (w / 2 + o);
      if (free(a, b, 0.5) && !out[kind].some((q) => Math.hypot(q[0] - a, q[1] - b) < apart)) {
        out[kind].push([a, b, -Math.atan2(ux, uy), 1, 0]);
        return;
      }
    }
  };
  for (const [P, w] of roads) {
    let left = LIGHTS / 2;
    for (let i = 0; i + 1 < P.length; i++) {
      const [x, y] = P[i],
        l = Math.hypot(P[i + 1][0] - x, P[i + 1][1] - y),
        ux = (P[i + 1][0] - x) / l,
        uy = (P[i + 1][1] - y) / l;
      if (l < 0.1) continue;
      for (; left < l; left += LIGHTS) beside('streetlight', x + ux * left, y + uy * left, ux, uy, w, LIGHTS * 0.6);
      left -= l;
    }
    if (w >= BIG) continue;
    P.forEach(([x, y], i) => {
      const main = roads.reduce((m, [Q, v]) => (v > w && v > m && nearest(pieces([[Q, v]]), x, y, 1.5) ? v : m), 0);
      if (!main) return;
      for (const q of [i ? P[i - 1] : null, i + 1 < P.length ? P[i + 1] : null]) {
        if (!q) continue;
        const l = Math.hypot(x - q[0], y - q[1]),
          back = main / 2 + 2.5;
        if (l < back + 1) continue;
        const ux = (x - q[0]) / l,
          uy = (y - q[1]) / l;
        beside('stopsign', x - ux * back, y - uy * back, ux, uy, w, 6);
      }
    });
  }
}

// The same as rows of six numbers for each kind, x, y, ground, turn, size and tint, which pass between threads without a copy.
const pieces = (list: Line[]): Segment[] =>
  list
    .flatMap(([P, w]) =>
      P.slice(1).map((q, i) => ({
        x: P[i][0],
        y: P[i][1],
        dx: q[0] - P[i][0],
        dy: q[1] - P[i][1],
        l2: (q[0] - P[i][0]) ** 2 + (q[1] - P[i][1]) ** 2,
        w,
      })),
    )
    .filter((s) => s.l2 > 0.01);
export function planted(ctx: Site, specs: Planned[], paths: Line[], roads: Line[] = []) {
  const all = plan({ ...ctx, paths: pieces(paths), roads }, specs, { south: here === null, city: !!paved.value }),
    out: Planted = {};
  for (const kind of PLANTS) {
    const list = all[kind];
    if (list.length)
      out[kind] = Float32Array.from(list.flatMap(([x, y, a, size, tint]) => [x, y, ctx.ground(x, y), a, size, tint]));
  }
  return out;
}
