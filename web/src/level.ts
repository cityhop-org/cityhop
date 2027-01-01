// Water lies flat. The ground heights under it do not: they come from surveys of different years, which hold the floor of the sea, bridges,
// ships and mistakes, up to 50 m high in the middle of a river. Here the ground of a square is made level where the water is.
//   the sea      0, for every corner of the ground within reach of it: what is between two corners slopes, and water must not
//   lakes        the height most of the lake has, when it has one. A river may run downhill, and stays as it is
// Two squares share the corners on their edge. Each only knows its own water, so there only what lies on the edge itself counts.
import type { Water } from './formats.ts';
const SEA = 2,
  LAKE = 0,
  CELL = 16,
  N = 33, // corners of the ground along one side
  SIZE = (N - 1) * CELL,
  STEP = 4, // metres between the spots where we look for water
  M = SIZE / STEP + 1,
  PER = CELL / STEP,
  SHARE = 0.5, // of a lake that has to be at one height
  STILL = 0.5, // metres
  EDGE = 1;
// Where a spot is, in metres. Those on the edge of the square count as just inside it.
const at = (i: number) => Math.min(511.5, Math.max(0.5, i * STEP));
// Marks the spots inside an odd number of the rings.
function fill(rings: number[][], wet: Uint8Array) {
  const cross: number[] = [];
  for (let j = 1; j < M - 1; j++) {
    const y = at(j);
    cross.length = 0;
    for (const r of rings)
      for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
        const b = r[i + 1],
          d = r[k + 1];
        if (b > y !== d > y) cross.push(((r[k] - r[i]) * (y - b)) / (d - b) + r[i]);
      }
    cross.sort((a, b) => a - b);
    for (let c = 0; c + 1 < cross.length; c += 2)
      for (let i = Math.max(1, Math.ceil(cross[c] / STEP)); i < M - 1 && at(i) < cross[c + 1]; i++) wet[j * M + i] = 1;
  }
  // The pipeline cuts water at the edge of a square, so there a ring runs along the edge, from and to the same metre on both sides of it.
  for (const line of [0, SIZE])
    for (const axis of [0, 1]) {
      const from = line ? M - 1 : 0;
      for (let i = 0; i < M; i++) if (along(rings, axis, line, at(i))) wet[axis ? from * M + i : i * M + from] = 1;
    }
}
// Whether an edge of the square is in the water at v. axis: 0 for the edges where x is the same all along, 1 for y.
function along(rings: number[][], axis: number, line: number, v: number) {
  let yes = false;
  for (const r of rings)
    for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
      if (r[i + axis] !== line || r[k + axis] !== line) continue;
      if (r[i + 1 - axis] > v !== r[k + 1 - axis] > v) yes = !yes;
    }
  return yes;
}
const inner = (i: number) => i > 0 && i < N - 1;
// Whether there is water on one of the four cells around a corner.
function near(wet: Uint8Array, i: number, j: number) {
  const a = inner(i) ? PER : 0,
    b = inner(j) ? PER : 0;
  for (let v = j * PER - b; v <= j * PER + b; v++)
    for (let u = i * PER - a; u <= i * PER + a; u++) if (wet[v * M + u]) return true;
  return false;
}
function corners(f: (n: number, i: number, j: number) => void) {
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) f(j * N + i, i, j);
}
function still(H: Float32Array, rings: number[][]) {
  const wet = new Uint8Array(M * M),
    own: number[] = [],
    edge: number[] = [];
  fill(rings, wet);
  corners((n, i, j) => {
    if (wet[j * PER * M + i * PER]) (inner(i) && inner(j) ? own : edge).push(n);
  });
  const all = [...own, ...edge].map((n) => H[n]).sort((a, b) => a - b),
    high = all[all.length >> 1];
  if (all.filter((h) => Math.abs(h - high) < STILL).length < SHARE * all.length) return;
  // Where the edge is off too, levelling the rest would leave a ridge there.
  if (edge.some((n) => Math.abs(H[n] - high) > EDGE)) return;
  for (const n of own) H[n] = high;
}
export function level(H: Float32Array, water: Water[]) {
  const sea = water.flatMap(([kind, ...rings]) => (kind === SEA ? [rings] : []));
  for (const [kind, ...rings] of water) if (kind === LAKE) still(H, rings);
  if (!sea.length) return;
  const wet = new Uint8Array(M * M);
  for (const rings of sea) fill(rings, wet);
  corners((n, i, j) => {
    if (near(wet, i, j)) H[n] = 0;
  });
}
