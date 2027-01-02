// Draws one part of a building: walls that may begin above the ground, and the roof the map names. Numbers only, so it can run anywhere.
import type { Kit } from './kit.ts';
import type { Point, Vec3 } from '../types.ts';
import * as T from '../../vendor/three.module.min.js';
import { K } from '../materials.ts';
import { DOME, FLAT, HIPPED, MANSARD, ONION, PYRAMID, ROUND, SKILLION } from '../parts-file.ts';
import { officeBays } from './bays.ts';
import { box } from './footprint.ts';
// In metres, the line counterclockwise and the heights above the building's own ground.
export interface Part {
  P: Point[];
  low: number;
  high: number;
  top: number;
  shape: number;
  turn: number;
  wall: T.Color;
  roof: T.Color;
  windows: boolean;
  style: number; // of its windows, see finish.ts
  foot: number; // where its walls really begin: what stands on a slope goes down to the lowest ground
  seed: number;
  open?: boolean; // a piece of deck: it goes on before and after, and those two sides look like the street
}
type Edge = [a: Point, b: Point];
// The sides of an outline, without the cut that joins a courtyard to the outer wall.
export function sides(P: Point[]): Edge[] {
  const name = (a: Point, b: Point) => `${a.join()} ${b.join()}`,
    all = P.map((a, i): Edge => [a, P[(i + 1) % P.length]]),
    walked = new Set(all.map(([a, b]) => name(a, b)));
  return all.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.02 && !walked.has(name(b, a)));
}
const FLOOR = 3.8, // metres, as in block.ts
  RISING = new Set<number>([PYRAMID, DOME, ONION]);
// From outline to middle, the roof as shares of its width and height.
const POINTED: Point[] = [
    [1, 0],
    [0, 1],
  ],
  DOMED = Array.from({ length: 7 }, (_, i): Point => [Math.cos((i * Math.PI) / 12), Math.sin((i * Math.PI) / 12)]),
  BULB: Point[] = [
    [1, 0],
    [1.14, 0.12],
    [1.16, 0.26],
    [0.98, 0.42],
    [0.66, 0.56],
    [0.32, 0.7],
    [0.12, 0.84],
    [0, 1],
  ];
// Sheets over an outline, each between two lines across it: how far along the slope each line lies, from 0 to 1, and how high.
const GABLE: Point[] = [
    [0, 0],
    [0.5, 1],
    [1, 0],
  ],
  LEANING: Point[] = [
    [0, 1],
    [1, 0],
  ],
  BARREL = Array.from({ length: 9 }, (_, i): Point => [
    (1 - Math.cos((i * Math.PI) / 8)) / 2,
    Math.sin((i * Math.PI) / 8),
  ]);
// The piece of an outline where f is at least v, or at most v when `below`.
function cut(P: Point[], f: (p: Point) => number, v: number, below: boolean): Point[] {
  const sign = below ? -1 : 1,
    out: Point[] = [];
  P.forEach((a, i) => {
    const b = P[(i + 1) % P.length],
      p = (f(a) - v) * sign,
      q = (f(b) - v) * sign;
    if (p >= 0) out.push(a);
    if ((p > 0 && q < 0) || (p < 0 && q > 0)) {
      const s = p / (p - q);
      out.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]);
    }
  });
  return out;
}
function lid(k: Kit, P: Point[], h: (p: Point) => number, up = true) {
  if (P.length < 3) return;
  const pts = P.map(([x, y]) => new T.Vector2(x, y)),
    at = (p: Point): Vec3 => [p[0], p[1], h(p)];
  for (const t of T.ShapeUtils.triangulateShape(pts, [])) {
    const [a, b, c] = (up ? t : [...t].reverse()).map((i) => P[i]);
    k.tri(at(a), at(b), at(c), [...a, ...b, ...c]);
  }
}
// Two pieces of deck on a slope or a curve do not meet to the centimetre. What shows between them has to be the street, not a red line.
const wallOf = (q: Part, side: number) => (q.open && side % 2 ? q.roof : q.wall);
function walls(k: Kit, q: Part, edges: Edge[]) {
  const from = q.windows ? Math.max(q.low, 0) : q.foot,
    rows = Math.max(1, Math.round((q.high - from) / FLOOR));
  edges.forEach(([a, b], i) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]),
      cols = q.windows ? officeBays(l) : 0,
      wall = (h0: number, h1: number, u: number, v0: number, v1: number) => {
        if (h1 - h0 > 0.01) k.quad([...a, h0], [...b, h0], [...b, h1], [...a, h1], 0, v0, u, v1);
      };
    k.ink(wallOf(q, i), K.STUCCO);
    if (!cols) {
      wall(q.foot, q.high, l, q.foot, q.high);
      return;
    }
    wall(q.foot, from, l, q.foot, from);
    k.ink(q.wall, K.OFFICE, (q.seed + i * 53) & 255, 0, q.style);
    wall(from, q.high, cols, 0, rows);
  });
}
// A roof made of rings that get smaller towards the middle: pyramids, cones, domes and bulbs.
function ringed(k: Kit, q: Part, edges: Edge[], rings: Point[], [cx, cy]: Point) {
  const rise = q.top - q.high,
    at = ([x, y]: Point, [wide, up]: Point): Vec3 => [cx + (x - cx) * wide, cy + (y - cy) * wide, q.high + rise * up];
  for (const [a, b] of edges)
    for (let i = 0; i + 1 < rings.length; i++) {
      const [r, s] = [rings[i], rings[i + 1]];
      if (s[0] < 0.01) k.tri(at(a, r), at(b, r), at(a, s));
      else k.quad(at(a, r), at(b, r), at(b, s), at(a, s));
    }
}
// A roof of flat or curved sheets, with the walls below its open ends drawn up to it.
function sheeted(k: Kit, q: Part, edges: Edge[], lines: Point[], [dx, dy]: Point) {
  const f = ([x, y]: Point) => x * dx + y * dy,
    all = q.P.map(f),
    from = Math.min(...all),
    wide = Math.max(...all) - from || 1,
    share = (p: Point) => (f(p) - from) / wide,
    high = (p: Point) => {
      const s = share(p),
        next = lines.findIndex(([v]) => v >= s - 1e-6),
        i = next < 0 ? lines.length - 1 : Math.max(1, next),
        [u, a] = lines[i - 1],
        [v, b] = lines[i];
      return q.high + (q.top - q.high) * (a + ((b - a) * (s - u)) / (v - u));
    };
  k.ink(q.roof, K.STUCCO);
  for (let i = 0; i + 1 < lines.length; i++)
    lid(k, cut(cut(q.P, share, lines[i][0], false), share, lines[i + 1][0], true), high);
  edges.forEach(([a, b], side) => {
    k.ink(wallOf(q, side), K.STUCCO);
    const s = share(a),
      e = share(b),
      bends = lines.map(([v]) => (v - s) / (e - s)).filter((t) => t > 0.001 && t < 0.999),
      stops = [0, ...bends, 1].sort((m, n) => m - n),
      ends = stops.map((t): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    for (let i = 0; i + 1 < ends.length; i++) {
      const [m, n] = [ends[i], ends[i + 1]],
        [g, h] = [high(m), high(n)];
      // A side that runs out in a point has three corners: with the same one twice it would face nowhere, and be black.
      if (Math.max(g, h) - q.high < 0.02) continue;
      if (h - q.high < 0.02) k.tri([...m, q.high], [...n, q.high], [...m, g]);
      else if (g - q.high < 0.02) k.tri([...m, q.high], [...n, q.high], [...n, h]);
      else k.quad([...m, q.high], [...n, q.high], [...n, h], [...m, g]);
    }
  });
}
// A roof that rises from every side: to a ridge, or to a smaller flat roof. half: half of its length and of its depth.
function sloped(k: Kit, q: Part, edges: Edge[], [cx, cy]: Point, [dx, dy]: Point, half: Point) {
  const deep = Math.min(...half),
    ridge = Math.max(...half) - deep,
    flat = q.shape === MANSARD || q.P.length > 8,
    less = Math.max(0.3, 1 - Math.max(1.5, q.top - q.high) / deep),
    inner = ([x, y]: Point): Point => {
      if (flat) return [cx + (x - cx) * less, cy + (y - cy) * less];
      const s = Math.max(-ridge, Math.min(ridge, (x - cx) * dx + (y - cy) * dy));
      return [cx + dx * s, cy + dy * s];
    };
  for (const [a, b] of edges) {
    const c = inner(a),
      d = inner(b);
    if (Math.hypot(c[0] - d[0], c[1] - d[1]) < 0.02) k.tri([...a, q.high], [...b, q.high], [...c, q.top]);
    else k.quad([...a, q.high], [...b, q.high], [...d, q.top], [...c, q.top]);
  }
  if (flat) lid(k, q.P.map(inner), () => q.top);
}
// The middle of the smallest rectangle around an outline, and half of its two sides.
function centre(P: Point[]) {
  const b = box(P);
  if (!b) return null;
  const s = (b.x0 + b.x1) / 2,
    t = (b.y0 + b.y1) / 2,
    at: Point = [s * b.u[0] - t * b.u[1], s * b.u[1] + t * b.u[0]],
    half: Point = [(b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2];
  return { at, half };
}
const middle = (P: Point[]): Point => [
  P.reduce((t, p) => t + p[0], 0) / P.length,
  P.reduce((t, p) => t + p[1], 0) / P.length,
];
function roof(k: Kit, q: Part, edges: Edge[]) {
  // Something thinner than a metre has no rectangle worth the name.
  const { at, half } = centre(q.P) ?? { at: middle(q.P), half: [0.5, 0.5] satisfies Point },
    turn = (q.turn * Math.PI) / 180,
    ridge: Point = [Math.cos(turn), Math.sin(turn)];
  switch (q.shape) {
    case PYRAMID:
      ringed(k, q, edges, POINTED, at);
      break;
    case DOME:
      ringed(k, q, edges, DOMED, at);
      break;
    case ONION:
      ringed(k, q, edges, BULB, at);
      break;
    case HIPPED:
    case MANSARD:
      sloped(k, q, edges, at, ridge, half);
      break;
    case SKILLION:
      sheeted(k, q, edges, LEANING, [Math.sin(turn), Math.cos(turn)]);
      break;
    default:
      sheeted(k, q, edges, q.shape === ROUND ? BARREL : GABLE, [-ridge[1], ridge[0]]);
  }
}
export function drawPart(k: Kit, q: Part) {
  const edges = sides(q.P);
  walls(k, q, edges);
  if (q.low > 0.5) {
    k.ink(q.wall, K.STUCCO);
    k.shade(0.55);
    lid(k, q.P, () => q.low, false);
  }
  k.ink(q.roof, K.STUCCO);
  if (q.shape === FLAT || q.top - q.high < 0.05) lid(k, q.P, () => q.high);
  else roof(k, q, edges);
}
// What a rider can run into and land on: the walls, and a round or pointed roof as steps that get smaller.
export function solidOf(q: Part): { P: Point[]; low?: number; top: number }[] {
  const low = q.low > 0.5 ? q.low : undefined,
    rise = q.top - q.high;
  if (rise < 1.5 || !RISING.has(q.shape)) return [{ P: q.P, low, top: q.high + rise / 2 }];
  const [cx, cy] = centre(q.P)?.at ?? middle(q.P),
    steps: Point[] =
      q.shape === PYRAMID
        ? [
            [0.84, 0.16],
            [0.5, 0.5],
            [0.17, 0.83],
          ]
        : [
            [0.95, 0.3],
            [0.75, 0.66],
            [0.4, 0.92],
          ];
  return [
    { P: q.P, low, top: q.high },
    ...steps.map(([wide, up]) => ({
      P: q.P.map(([x, y]): Point => [cx + (x - cx) * wide, cy + (y - cy) * wide]),
      low,
      top: q.high + rise * up,
    })),
  ];
}
