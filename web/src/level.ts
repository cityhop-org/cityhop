// Water lies flat. The ground heights under it do not: they come from surveys of different years, which hold the floor of the sea, bridges,
// ships and mistakes, up to 50 m high in the middle of a river. Here the ground of a square is made level where the water is.
//   the sea      0, for every corner of the ground within reach of it: what is between two corners slopes, and water must not
//   its shore    rises to what the survey says within REACH. Otherwise high ground would stand up like a spike beside the water
//   lakes        the height most of the lake has, when it has one. A river may run downhill, and stays as it is
// Two squares share the corners on their edge. So each also knows the sea in the squares around it, and looks for it in the same spots.
import type { Water } from './formats.ts';
// Metres from the water to where the ground is as the survey says. The first cell beside the water is level with it.
export const REACH = 80;
const SEA = 2,
  LAKE = 0,
  CELL = 16,
  N = 33, // corners of the ground along one side
  SIZE = (N - 1) * CELL,
  STEP = 4, // metres between the spots where we look for water
  PER = CELL / STEP,
  FAR = REACH / CELL - 1,
  LOW = 3, // metres: a quay is this high right beside the water
  OUT = REACH / STEP, // spots on each side of the square
  M = (N - 1) * PER + 1 + 2 * OUT,
  SHARE = 0.5, // of a lake that has to be at one height
  STILL = 0.5, // metres
  EDGE = 1;
const at = (i: number) => (i - OUT) * STEP;
// Marks the spots inside an odd number of the rings. What lies on a border counts for one side of it only, so pieces of one river that were
// cut apart join without a gap.
function fill(rings: number[][], wet: Uint8Array) {
  const cross: number[] = [];
  for (let j = 0; j < M; j++) {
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
      for (let i = Math.max(0, Math.ceil(cross[c] / STEP) + OUT); i < M && at(i) < cross[c + 1]; i++)
        wet[j * M + i] = 1;
  }
}
const spot = (i: number, j: number) => (j * PER + OUT) * M + i * PER + OUT;
// How many cells it is from a corner to the closest one on a cell with water in it, 0 for one of those. FAR when that is farther.
function distance(wet: Uint8Array, i: number, j: number) {
  const from = spot(i, j);
  if (wet[from]) return 0;
  let least = FAR * PER;
  for (let v = -OUT; v <= OUT; v++)
    for (let u = -OUT; u <= OUT; u++) {
      if (!wet[from + v * M + u]) continue;
      const d = Math.hypot(Math.max(0, Math.abs(u) - PER), Math.max(0, Math.abs(v) - PER));
      if (d < least) least = d;
    }
  return least / PER;
}
function corners(f: (n: number, i: number, j: number) => void) {
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) f(j * N + i, i, j);
}
const inner = (i: number) => i > 0 && i < N - 1;
function still(H: Float32Array, rings: number[][]) {
  const wet = new Uint8Array(M * M),
    own: number[] = [],
    edge: number[] = [];
  fill(rings, wet);
  corners((n, i, j) => {
    if (wet[spot(i, j)]) (inner(i) && inner(j) ? own : edge).push(n);
  });
  const all = [...own, ...edge].map((n) => H[n]).sort((a, b) => a - b),
    high = all[all.length >> 1];
  if (all.filter((h) => Math.abs(h - high) < STILL).length < SHARE * all.length) return;
  // Where the edge is off too, levelling the rest would leave a ridge there.
  if (edge.some((n) => Math.abs(H[n] - high) > EDGE)) return;
  for (const n of own) H[n] = high;
}
export const seaNear = (water: Water[] | undefined) => (water ?? []).filter(([kind]) => kind === SEA);
// Whether a shape is close enough to the square to matter for its shore.
export const reachesIn = ([, ...rings]: Water) =>
  [0, 1].every((axis) => {
    let low = Infinity,
      high = -Infinity;
    for (const r of rings)
      for (let i = axis; i < r.length; i += 2) {
        if (r[i] < low) low = r[i];
        if (r[i] > high) high = r[i];
      }
    return low < SIZE + REACH && high > -REACH;
  });
// The sea in the eight squares around one, in metres of that one. all: every square of the town or county.
export function besides(all: Record<string, Water[] | undefined>, k: string): Water[] {
  const [i, j] = k.split('_').map(Number),
    out: Water[] = [];
  for (let b = -1; b <= 1; b++)
    for (let a = -1; a <= 1; a++) {
      if (!a && !b) continue;
      for (const [kind, ...rings] of seaNear(all[`${i + a}_${j + b}`])) {
        const moved: Water = [kind, ...rings.map((r) => r.map((v, n) => v + (n % 2 ? b : a) * SIZE))];
        if (reachesIn(moved)) out.push(moved);
      }
    }
  return out;
}
export function level(H: Float32Array, water: Water[], beside: Water[] = []) {
  for (const [kind, ...rings] of water) if (kind === LAKE) still(H, rings);
  const sea = [...seaNear(water), ...beside];
  if (!sea.length) return;
  const wet = new Uint8Array(M * M);
  for (const [, ...rings] of sea) fill(rings, wet);
  corners((n, i, j) => {
    const d = distance(wet, i, j);
    if (!d) H[n] = 0;
    else if (d < FAR && H[n] > LOW) H[n] = Math.max(LOW, (H[n] * d) / FAR);
    else if (d < FAR && H[n] < 0) H[n] *= d / FAR; // the floor of water that is not marked as sea
  });
}
