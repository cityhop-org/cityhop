// Draws a landmark of landmark-list.ts from its few numbers: a pyramid, a ball, a tower of iron, a mast with a pod, or a wheel. Numbers only,
// so it can run anywhere. Everything is in metres around its middle, with the ground at 0. landmarks.ts puts it in its place.
import type * as T from '../../vendor/three.module.min.js';
import type { Ball, Landmark, Lattice, Mast, Profile, Pyramid, Wheel } from '../landmark-list.ts';
import type { Point, Vec3 } from '../types.ts';
import { K } from '../materials.ts';
import type { Kit } from './kit.ts';
import { rgb } from './kit.ts';
// How a surface that shines moves: the first number of the paint of `show`, see landmarks.ts.
export const FLOW = 0, // colours that drift over a ball
  RUN = 1, // colours that run along a line
  PULSE = 2, // light that climbs
  SPARK = 3; // points that flash
// What stops a rider: an outline, from a height to another.
export interface Block {
  P: Point[];
  low?: number;
  top: number;
}
export interface Drawn {
  solid: Block[];
  beam?: { from: number; to: number; r: number };
}
interface Pens {
  k: Kit; // what is there by day too
  show: Kit; // what moves and shines
  paint: T.Color[];
  light: T.Color[];
  deep: number; // how far walls go below the ground, where it slopes
}
const pick = <A>(l: A[], i: number) => l[Math.min(i, l.length - 1)];
const TAU = Math.PI * 2,
  BAY = 3.9, // metres, one window of a tower
  FLOOR = 3.8;
const ring = (n: number, r: number, from = 0): Point[] =>
  Array.from({ length: n }, (_, i) => [Math.cos(((i + from) / n) * TAU) * r, Math.sin(((i + from) / n) * TAU) * r]);
const square = (h: number, x = 0, y = 0): Point[] => [
  [x - h, y - h],
  [x + h, y - h],
  [x + h, y + h],
  [x - h, y + h],
];
// Half the width, or the radius, at a height.
export function wideAt(p: Profile, h: number) {
  const i = Math.max(
      1,
      p.findIndex(([a]) => a >= h),
    ),
    [a, r] = p[i - 1],
    [b, s] = p[i];
  return h >= p[p.length - 1][0] ? p[p.length - 1][1] : r + ((s - r) * (h - a)) / (b - a || 1);
}
// A straight bar from a to b: two flat strips across each other, or a square tube when it is thick.
function bar(k: Kit, a: Vec3, b: Vec3, wide: number, tube = false) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    l = Math.hypot(...d) || 1,
    flat = Math.hypot(d[0], d[1]),
    w = wide / 2,
    // One way across it lies level, the other is square to both.
    s: Vec3 = flat > 0.01 ? [(-d[1] / flat) * w, (d[0] / flat) * w, 0] : [w, 0, 0],
    t: Vec3 = [(d[1] * s[2] - d[2] * s[1]) / l, (d[2] * s[0] - d[0] * s[2]) / l, (d[0] * s[1] - d[1] * s[0]) / l],
    at = (p: Vec3, u: number, v: number): Vec3 => [
      p[0] + s[0] * u + t[0] * v,
      p[1] + s[1] * u + t[1] * v,
      p[2] + s[2] * u + t[2] * v,
    ];
  if (!tube) {
    k.quad(at(a, -1, 0), at(b, -1, 0), at(b, 1, 0), at(a, 1, 0), 0, 0, l, wide);
    k.quad(at(a, 0, -1), at(b, 0, -1), at(b, 0, 1), at(a, 0, 1), 0, 0, l, wide);
    return;
  }
  const C: Point[] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  C.forEach(([u, v], i) => {
    const [x, y] = C[(i + 1) % 4];
    k.quad(at(a, u, v), at(b, u, v), at(b, x, y), at(a, x, y), 0, 0, l, wide);
  });
}
// A surface around the middle, through a list of heights and radii. ink: the paint of each piece. round: lit as a curve, not as a prism.
function turned(
  k: Kit,
  p: Profile,
  n: number,
  ink: (i: number) => void,
  windows: (i: number) => boolean = () => false,
) {
  for (let i = 0; i + 1 < p.length; i++) {
    const [h0, r0] = p[i],
      [h1, r1] = p[i + 1],
      lean = Math.atan2(r0 - r1, h1 - h0),
      glass = windows(i),
      bays = Math.max(1, Math.round((TAU * Math.max(r0, r1)) / n / BAY)),
      rows = Math.max(1, Math.round(Math.hypot(h1 - h0, r1 - r0) / FLOOR));
    ink(i);
    for (let j = 0; j < n; j++) {
      const from = k.n,
        [a, b] = [(j / n) * TAU, ((j + 1) / n) * TAU],
        spot = (t: number, r: number, h: number): Vec3 => [Math.cos(t) * r, Math.sin(t) * r, h];
      if (glass) k.quad(spot(a, r0, h0), spot(b, r0, h0), spot(b, r1, h1), spot(a, r1, h1), 0, 0, bays, rows);
      else k.quad(spot(a, r0, h0), spot(b, r0, h0), spot(b, r1, h1), spot(a, r1, h1), a * r0, h0, b * r0, h1);
      [a, b, b, a].forEach((t, c) => {
        bend(k, from + c, [Math.cos(t) * Math.cos(lean), Math.sin(t) * Math.cos(lean), Math.sin(lean)]);
      });
    }
  }
}
// Gives a corner the way it faces, in the frame of the landmark.
function bend(k: Kit, n: number, [x, y, h]: Vec3) {
  k.nor[n * 4] = (x * k.ux - y * k.uy) * 127;
  k.nor[n * 4 + 1] = h * 127;
  k.nor[n * 4 + 2] = -(x * k.uy + y * k.ux) * 127;
}
function lid(k: Kit, n: number, r: number, h: number) {
  const P = ring(n, r);
  P.forEach((a, i) => {
    k.tri([0, 0, h], [...a, h], [...P[(i + 1) % n], h], [0, 0, ...a, ...P[(i + 1) % n]]);
  });
}
function pyramid(s: Pyramid, { k, show, paint, light, deep }: Pens): Drawn {
  const { half, high } = s,
    P = square(half),
    top: Vec3 = [0, 0, high],
    // Small windows: from outside it is one dark sheet of glass.
    rows = Math.round(Math.hypot(half, high) / 3.2),
    bays = (half * 2) / 2.6;
  P.forEach((a, i) => {
    const b = P[(i + 1) % 4];
    k.ink(paint[0], K.OFFICE, (i % 3) * 100, 0, 2); // of these numbers the lit windows are the dimmest
    k.tri([...a, 0], [...b, 0], top, [-bays / 2, 0, bays / 2, 0, 0, rows]);
    k.ink(pick(paint, 1), K.STUCCO);
    k.quad([...a, -deep], [...b, -deep], [...b, 0], [...a, 0], 0, -deep, half * 2, 0);
    // A seam of light up each edge.
    const from = (v: number): Vec3 => [a[0] * (1 - v) * 1.003, a[1] * (1 - v) * 1.003, high * v + 0.25];
    show.ink(light[0], PULSE, i * 11);
    bar(show, from(0), from(1), 0.9);
  });
  // Its point is a lamp.
  const tip = 0.06;
  k.ink(pick(paint, 1), K.GLOW, 255, 120);
  square(half * tip * 1.06).forEach((a, i, all) => {
    k.tri([...a, high * (1 - tip)], [...all[(i + 1) % 4], high * (1 - tip)], [0, 0, high + 0.5]);
  });
  const steps = 14;
  return {
    solid: Array.from({ length: steps }, (_, i) => ({
      P: square(half * (1 - (i + 0.35) / steps)),
      top: (high * (i + 1)) / steps - high / steps / 2,
    })),
    beam: s.beam ? { from: high, to: high + s.beam, r: 2.6 } : undefined,
  };
}
function ball({ r, middle, foot }: Ball, { k, show, paint, deep }: Pens): Drawn {
  const AROUND = 64,
    UP = 26,
    low = Math.asin(Math.max(-1, -middle / r)),
    lines = (size: number): Profile =>
      Array.from({ length: UP + 1 }, (_, i) => {
        const e = low + ((Math.PI / 2 - low) * i) / UP;
        return [middle + Math.sin(e) * size, Math.cos(e) * size];
      });
  turned(k, lines(r - 0.6), AROUND, () => k.ink(paint[0]));
  turned(show, lines(r), AROUND, () => show.ink(rgb('#ffffff'), FLOW));
  // Its place on the ball, for the colours: how far around, and how high from -1 to 1.
  for (let n = 0; n < show.n; n++) {
    const i = Math.floor(n / 4) % AROUND,
      c = n % 4;
    show.uv[n * 2] = (i + (c === 1 || c === 2 ? 1 : 0)) / AROUND;
    show.uv[n * 2 + 1] = (show.pos[n * 3 + 1] - show.oz - middle) / r;
  }
  const solid: Block[] = [];
  if (foot) {
    const [wide, high] = foot;
    turned(
      k,
      [
        [-deep, wide],
        [high, wide],
      ],
      48,
      () => k.ink(pick(paint, 1), K.STUCCO),
    );
    k.ink(pick(paint, 1), K.STUCCO);
    lid(k, 48, wide, high);
    solid.push({ P: ring(24, wide), top: high });
  }
  const STEP = 7;
  for (let h = 0; h < middle + r - 1; h += STEP) {
    const mid = Math.min(middle + r - 1, h + STEP / 2) - middle;
    solid.push({
      P: ring(24, Math.sqrt(Math.max(1, r * r - mid * mid))),
      low: h || undefined,
      top: Math.min(middle + r, h + STEP),
    });
  }
  return { solid };
}
// One piece of iron between two heights: four posts, and bars across each side.
interface Cage {
  low: [x: number, y: number, half: number];
  high: [x: number, y: number, half: number];
  h0: number;
  h1: number;
  thick: number;
}
function cage(k: Kit, { low, high, h0, h1, thick }: Cage) {
  const A = square(low[2], low[0], low[1]),
    B = square(high[2], high[0], high[1]),
    n = Math.max(1, Math.round((h1 - h0) / Math.max(2.5, low[2] + high[2])));
  const at = (c: number, v: number): Vec3 => [
    A[c % 4][0] + (B[c % 4][0] - A[c % 4][0]) * v,
    A[c % 4][1] + (B[c % 4][1] - A[c % 4][1]) * v,
    h0 + (h1 - h0) * v,
  ];
  for (let c = 0; c < 4; c++) {
    bar(k, at(c, 0), at(c, 1), thick * 1.6, true);
    for (let i = 0; i < n; i++) {
      const [v, w] = [i / n, (i + 1) / n];
      bar(k, at(c, v), at(c + 1, w), thick);
      bar(k, at(c + 1, v), at(c, w), thick);
      bar(k, at(c, w), at(c + 1, w), thick);
    }
  }
}
const LEG = 0.37; // how wide a leg is, as a share of half the tower
function lattice({ sides, legs, decks }: Lattice, { k, show, paint, light, deep }: Pens): Drawn {
  const solid: Block[] = [],
    warm = paint[0].clone().lerp(light[0], 0.45);
  for (let i = 0; i + 1 < sides.length; i++) {
    const [h0, a] = sides[i],
      [h1, b] = sides[i + 1];
    k.ink(warm, K.GLOW, 190, Math.round((h0 / sides[sides.length - 1][0]) * 90));
    if (h1 > legs) {
      cage(k, { low: [0, 0, a], high: [0, 0, b], h0, h1, thick: Math.max(0.22, a * 0.055) });
      solid.push({ P: square((a + b) / 2), low: h0, top: h1 });
      continue;
    }
    for (const [x, y] of square(1)) {
      const [s, t] = [a * LEG * 0.5, b * LEG * 0.5],
        from = i ? h0 : -deep;
      cage(k, { low: [x * (a - s), y * (a - s), s], high: [x * (b - t), y * (b - t), t], h0: from, h1, thick: 0.38 });
      solid.push({
        P: square((s + t) / 2, (x * (a - s + b - t)) / 2, (y * (a - s + b - t)) / 2),
        low: h0 || undefined,
        top: h1,
      });
    }
  }
  const first = decks.at(0);
  if (first) arches(k, sides, first[0]);
  for (const [low, high, half] of decks) {
    k.ink(pick(paint, 1), K.STUCCO);
    k.box(-half, half, -half, half, low, high, true);
    k.ink(light[0], K.NEON, 200);
    square(half + 0.15).forEach((a, i, all) => {
      const b = all[(i + 1) % 4];
      k.quad([...a, high - 0.7], [...b, high - 0.7], [...b, high - 0.1], [...a, high - 0.1]);
    });
    solid.push({ P: square(half), low, top: high });
  }
  sparks(show, sides, pick(light, 1));
  return { solid };
}
// A round arch between two legs, below the first floor.
function arches(k: Kit, sides: Profile, top: number) {
  const n = 10,
    foot = top * 0.42,
    wide = wideAt(sides, foot) * (1 - LEG),
    at = (i: number, more: number): Point => {
      const t = Math.PI * (i / n);
      return [Math.cos(t) * (wide + more), foot + Math.sin(t) * (top - foot - 1.6 + more)];
    };
  for (let side = 0; side < 4; side++) {
    const spot = ([u, h]: Point): Vec3 => {
      const v = wideAt(sides, h) - 0.3;
      if (side === 0) return [u, -v, h];
      if (side === 1) return [v, u, h];
      return side === 2 ? [-u, v, h] : [-v, -u, h];
    };
    for (let i = 0; i < n; i++) {
      bar(k, spot(at(i, 0)), spot(at(i + 1, 0)), 0.5);
      bar(k, spot(at(i, 1.5)), spot(at(i + 1, 1.5)), 0.5);
      bar(k, spot(at(i, 0)), spot(at(i, 1.5)), 0.3);
      bar(k, spot(at(i, 0)), spot(at(i + 1, 1.5)), 0.25);
    }
  }
}
// Small lamps all over it, each with its own moment.
function sparks(show: Kit, sides: Profile, c: T.Color) {
  const top = sides[sides.length - 1][0],
    N = 130;
  for (let i = 0; i < N; i++) {
    const h = 3 + ((i * 0.618034) % 1) ** 1.25 * (top - 6),
      half = wideAt(sides, h) + 0.25,
      u = (((i * 0.7548) % 1) * 2 - 1) * half,
      side = i % 4,
      out = Math.abs(u) < half * 0.63 && h < 58 ? half * 0.8 * (u < 0 ? -1 : 1) : u,
      [x, y] = [
        [out, -half],
        [half, out],
        [out, half],
        [-half, out],
      ][side],
      s = 0.42;
    show.ink(c, SPARK, (i * 97) % 256);
    show.quad([x - s, y - s, h - s], [x + s, y + s, h - s], [x + s, y + s, h + s], [x - s, y - s, h + s]);
    show.quad([x - s, y + s, h - s], [x + s, y - s, h - s], [x + s, y - s, h + s], [x - s, y + s, h + s]);
  }
}
function mast({ shaft, legs, pod, needle }: Mast, { k, show, paint, light, deep }: Pens): Drawn {
  const solid: Block[] = [],
    dark = pick(paint, 2),
    stone = () => k.ink(paint[0], K.STUCCO),
    down: Profile = [[-deep, shaft[0][1]], ...shaft];
  turned(k, down, 20, stone);
  for (const turn of legs.turns) {
    const a = (turn * Math.PI) / 180,
      [c, s] = [Math.cos(a), Math.sin(a)],
      w = legs.wide / 2,
      spot = (out: number, side: number, h: number): Vec3 => [c * out - s * side, s * out + c * side, h];
    for (let i = 0; i + 1 < legs.line.length; i++) {
      const [h0, r0] = legs.line[i],
        [h1, r1] = legs.line[i + 1],
        from = i ? h0 : -deep,
        // A fin from the shaft out to the line of the leg, thicker at its edge.
        [in0, in1] = [Math.max(0, r0 - 5), Math.max(0, r1 - 5)];
      stone();
      k.quad(spot(r0, -w, from), spot(r0, w, from), spot(r1, w, h1), spot(r1, -w, h1), 0, from, legs.wide, h1);
      k.quad(spot(in0, -w, from), spot(r0, -w, from), spot(r1, -w, h1), spot(in1, -w, h1), 0, from, 5, h1);
      k.quad(spot(r0, w, from), spot(in0, w, from), spot(in1, w, h1), spot(r1, w, h1), 0, from, 5, h1);
      k.quad(spot(in0, w, from), spot(in0, -w, from), spot(in1, -w, h1), spot(in1, w, h1), 0, from, legs.wide, h1);
      show.ink(light[0], RUN, turn & 127);
      show.quad(
        spot(r0 + 0.2, -0.5, h0),
        spot(r0 + 0.2, 0.5, h0),
        spot(r1 + 0.2, 0.5, h1),
        spot(r1 + 0.2, -0.5, h1),
        h0,
        0,
        h0,
        1,
      );
      for (let n = show.n - 2; n < show.n; n++) show.uv[n * 2] = h1;
      solid.push({
        P: [spot(r0, -w, 0), spot(r0, w, 0), spot(in1, w, 0), spot(in1, -w, 0)].map(([x, y]): Point => [x, y]),
        low: h0 || undefined,
        top: h1,
      });
    }
  }
  solid.push({ P: ring(12, shaft[0][1]), top: pod[0][0] });
  // Steep pieces of the pod are windows, flat ones are roofs.
  const steep = (i: number) => {
    const [[h0, r0], [h1, r1]] = [pod[i], pod[i + 1]];
    return h1 - h0 > 2.5 && r0 > 8 && r1 <= r0 && h1 - h0 > (r0 - r1) * 0.7;
  };
  turned(
    k,
    pod,
    32,
    (i) => (steep(i) ? k.ink(dark, K.OFFICE, 30 + i * 20, 0, 1) : k.ink(i < 2 ? pick(paint, 1) : paint[0], K.STUCCO)),
    steep,
  );
  for (let i = 0; i + 1 < pod.length; i++)
    solid.push({ P: ring(16, Math.max(pod[i][1], pod[i + 1][1])), low: pod[i][0], top: pod[i + 1][0] });
  // Rings of light where it is widest.
  const most = Math.max(...pod.map(([, r]) => r));
  for (const [h, r] of pod.filter(([, r]) => r > most * 0.75)) hoop(show, r + 0.25, h, light[0]);
  k.ink(paint[0], K.PLAIN);
  turned(k, needle, 8, () => k.ink(pick(paint, 1)));
  const end = needle[needle.length - 1][0];
  k.ink(rgb('#ff3a2a'), K.NEON, 255, 60);
  for (const h of [needle[0][0] + 1, (needle[0][0] + end) / 2, end - 1]) k.box(-1.1, 1.1, -1.1, 1.1, h, h + 1.2, true);
  solid.push({ P: ring(8, needle[0][1]), low: needle[0][0], top: end });
  return { solid };
}
// A ring of light around a pod.
function hoop(s: Kit, r: number, h: number, c: T.Color) {
  s.ink(c, RUN, 0);
  const P = ring(32, r);
  P.forEach((a, i) => {
    const b = P[(i + 1) % 32];
    s.quad([...a, h - 0.5], [...b, h - 0.5], [...b, h + 0.5], [...a, h + 0.5], i * 8, 0, i * 8 + 8, 1);
  });
}
function orb(k: Kit, [x, y, h]: Vec3, r: number, glass: T.Color, lit: T.Color) {
  const N = 10,
    UP = [-1.45, -0.75, -0.25, 0.25, 0.8, 1.45];
  for (let j = 0; j + 1 < UP.length; j++) {
    // Glass all around its middle, where people stand, with the light on.
    if (j > 0 && j < 4) k.ink(glass.clone().lerp(lit, 0.15), K.GLOW, 150);
    else k.ink(glass.clone().multiplyScalar(0.55));
    for (let i = 0; i < N; i++) {
      const from = k.n,
        way = (u: number, v: number): Vec3 => [
          Math.cos((u / N) * TAU) * Math.cos(UP[v]),
          Math.sin((u / N) * TAU) * Math.cos(UP[v]),
          Math.sin(UP[v]),
        ],
        C = [way(i, j), way(i + 1, j), way(i + 1, j + 1), way(i, j + 1)],
        [a, b, c, d] = C.map((w): Vec3 => [x + w[0] * r, y + w[1] * r, h + w[2] * r]);
      k.quad(a, b, c, d);
      C.forEach((w, n) => {
        bend(k, from + n, w);
      });
    }
  }
}
function wheel({ hub, rim, cabins, axle, feet, brace }: Wheel, { k, show, paint, light, deep }: Pens): Drawn {
  const solid: Block[] = [],
    N = 84,
    HALF = 1.5, // of the rim, along the axle
    on = (t: number, r: number, x = 0): Vec3 => [x, Math.cos(t) * r, hub + Math.sin(t) * r],
    steel = () => k.ink(paint[0], K.PLAIN);
  steel();
  for (let i = 0; i < N; i++) {
    const [a, b] = [(i / N) * TAU, ((i + 1) / N) * TAU];
    for (const x of [-HALF, HALF]) bar(k, on(a, rim, x), on(b, rim, x), 0.9, true);
    bar(k, on(a, rim + 1.6), on(b, rim + 1.6), 0.7, true);
    bar(k, on(a, rim, i % 2 ? HALF : -HALF), on(b, rim, i % 2 ? -HALF : HALF), 0.35);
    bar(k, on(a, rim, -HALF), on(a, rim + 1.6), 0.3);
    bar(k, on(a, rim, HALF), on(a, rim + 1.6), 0.3);
    // Light on both sides of it.
    show.ink(light[0], RUN, 0);
    for (const x of [-HALF - 0.55, HALF + 0.55])
      show.quad(
        on(a, rim - 0.7, x),
        on(b, rim - 0.7, x),
        on(b, rim + 0.9, x),
        on(a, rim + 0.9, x),
        i * 4,
        0,
        i * 4 + 4,
        1,
      );
  }
  // Cables from the rim to both ends of the hub.
  k.ink(pick(paint, 1));
  const CABLES = cabins.count * 2;
  for (let i = 0; i < CABLES; i++) {
    const t = (i / CABLES) * TAU;
    bar(k, on(t, rim, 0), on(t, 3, i % 2 ? 5 : -5), 0.16);
  }
  for (let i = 0; i < cabins.count; i++) {
    const t = (cabins.first * Math.PI) / 180 + (i / cabins.count) * TAU;
    orb(k, on(t, cabins.at), cabins.r, pick(paint, 1), rgb('#fff1cf'));
    const [, y, h] = on(t, cabins.at);
    solid.push({ P: square(cabins.r * 0.8, 0, y), low: h - cabins.r, top: h + cabins.r });
  }
  const PIECES = 28;
  for (let i = 0; i < PIECES; i++) {
    const [, y0, h0] = on((i / PIECES) * TAU, rim),
      [, y1, h1] = on(((i + 1) / PIECES) * TAU, rim),
      [a, b] = [Math.min(y0, y1) - 0.5, Math.max(y0, y1) + 0.5];
    solid.push({
      P: [
        [-2, a],
        [2, a],
        [2, b],
        [-2, b],
      ],
      low: Math.min(h0, h1) - 0.5,
      top: Math.max(h0, h1) + 1.6,
    });
  }
  steel();
  bar(k, [-axle - 1, 0, hub], [axle + 1, 0, hub], 3.4, true);
  bar(k, [-6, 0, hub], [6, 0, hub], 6, true);
  for (const x of [-1, 1])
    for (const y of [-1, 1]) leg(k, [x * feet[0], y * feet[1], -deep], [x * axle, y * 0.8, hub], solid);
  if (brace) leg(k, [brace, 0, -deep], [axle, 0, hub - 1], solid);
  return { solid };
}
// A round leg that leans, and steps of wall along it.
function leg(k: Kit, a: Vec3, b: Vec3, solid: Block[]) {
  bar(k, a, b, 2.6, true);
  const n = 12,
    at = (v: number): Vec3 => [
      a[0] + (b[0] - a[0]) * v,
      a[1] + (b[1] - a[1]) * v,
      Math.max(0, a[2] + (b[2] - a[2]) * v),
    ];
  for (let i = 0; i < n; i++) {
    const [p, q] = [at(i / n), at((i + 1) / n)],
      x = [Math.min(p[0], q[0]) - 1, Math.max(p[0], q[0]) + 1],
      y = [Math.min(p[1], q[1]) - 1, Math.max(p[1], q[1]) + 1];
    solid.push({
      P: [
        [x[0], y[0]],
        [x[1], y[0]],
        [x[1], y[1]],
        [x[0], y[1]],
      ],
      low: p[2] || undefined,
      top: q[2],
    });
  }
}
// Draws it with its middle at x, y and its ground at z, and says what of it is solid, around its own middle.
export function drawLandmark(l: Landmark, k: Kit, show: Kit, [x, y, z]: Vec3, deep = 2): Drawn {
  const turn = (l.turn * Math.PI) / 180,
    pens: Pens = { k, show, paint: l.colors.map(rgb), light: l.light.map(rgb), deep },
    s = l.shape;
  for (const q of [k, show]) q.frame(x, y, z, Math.cos(turn), Math.sin(turn));
  switch (s.is) {
    case 'pyramid':
      return pyramid(s, pens);
    case 'ball':
      return ball(s, pens);
    case 'lattice':
      return lattice(s, pens);
    case 'mast':
      return mast(s, pens);
    case 'wheel':
      return wheel(s, pens);
  }
}
