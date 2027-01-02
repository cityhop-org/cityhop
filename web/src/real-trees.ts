// Where the trees of a laser scan stand, from pipeline/trees.py. A scan sees crowns from above, so place, height and width are measured. What
// kind of tree it is, and where its trunk meets the ground under the crown, are not. Worked out with the rest of a square, in a worker.
import type { Scan } from './formats.ts';
import type { Point, Segment, Stall } from './types.ts';
import { inside } from './buildings/footprint.ts';
// Whether the scan has looked at a spot. Then a tree it did not find is not there.
export const looked = (scan: Scan | undefined, x: number, y: number) =>
  !!scan?.boxes.some(([x0, y0, x1, y1]) => x >= x0 && y >= y0 && x < x1 && y < y1);
// What a trunk may not stand on. wet says for each of 256 x 256 spots whether it is water.
interface Taken {
  ways: Segment[];
  shapes: Point[][];
  bays: Stall[];
  wet: Uint8Array | null;
}
const S = 512,
  CELL = 16,
  ACROSS = S / CELL,
  R = 0.6; // metres from the middle of a trunk to the edge of a way or to a wall
type Box = [x0: number, y0: number, x1: number, y1: number];
// Things by the cells of 16 m they reach into. There are a thousand trees, and most things are nowhere near one.
function sorted<V>(things: V[], boxOf: (v: V) => Box) {
  const cells = new Map<number, V[]>(),
    cell = (v: number) => Math.max(0, Math.min(ACROSS - 1, Math.floor(v / CELL)));
  for (const v of things) {
    const [x0, y0, x1, y1] = boxOf(v);
    for (let i = cell(x0); i <= cell(x1); i++)
      for (let j = cell(y0); j <= cell(y1); j++) {
        const l = cells.get(j * ACROSS + i);
        if (l) l.push(v);
        else cells.set(j * ACROSS + i, [v]);
      }
  }
  return (x: number, y: number) => cells.get(cell(y) * ACROSS + cell(x)) ?? [];
}
const around = (P: Point[], r = R): Box => {
  const box: Box = [1e9, 1e9, -1e9, -1e9];
  for (const [x, y] of P) {
    box[0] = Math.min(box[0], x - r);
    box[1] = Math.min(box[1], y - r);
    box[2] = Math.max(box[2], x + r);
    box[3] = Math.max(box[3], y + r);
  }
  return box;
};
const onWay = (s: Segment, x: number, y: number, r: number) => {
  const f = Math.max(0, Math.min(1, ((x - s.x) * s.dx + (y - s.y) * s.dy) / s.l2)),
    a = x - s.x - s.dx * f,
    b = y - s.y - s.dy * f;
  return a * a + b * b < (s.w / 2 + r) ** 2;
};
const inBay = ([a, b, ox, oy]: Stall, x: number, y: number) =>
  Math.abs((x - a) * ox + (y - b) * oy) < 2.8 && Math.abs((x - a) * oy - (y - b) * ox) < 1.6;
const touches = (P: Point[], x: number, y: number, r: number) =>
  inside(P, x - r, y) || inside(P, x + r, y) || inside(P, x, y - r) || inside(P, x, y + r);
// Whether a spot is inside one of many outlines.
export function insideAny(shapes: Point[][]) {
  const at = sorted(shapes, (P) => around(P, 0));
  return (x: number, y: number) => at(x, y).some((P) => inside(P, x, y));
}
// r: how far from the edge of a way and from a wall.
export function freeFor({ ways, shapes, bays, wet }: Taken, r = R) {
  const waysAt = sorted(ways, (s) => {
      const far = s.w / 2 + r;
      return [
        Math.min(s.x, s.x + s.dx) - far,
        Math.min(s.y, s.y + s.dy) - far,
        Math.max(s.x, s.x + s.dx) + far,
        Math.max(s.y, s.y + s.dy) + far,
      ];
    }),
    shapesAt = sorted(shapes, (P) => around(P, r)),
    baysAt = sorted(bays, ([x, y]) => [x - 3, y - 3, x + 3, y + 3]);
  return (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < S &&
    y < S &&
    wet?.[(y >> 1) * (S / 2) + (x >> 1)] !== 1 &&
    !waysAt(x, y).some((s) => onWay(s, x, y, r)) &&
    !shapesAt(x, y).some((P) => touches(P, x, y, r)) &&
    !baysAt(x, y).some((b) => inBay(b, x, y));
}
// A crown may hang over a street or a roof, its trunk may not stand there. It moves to the closest free spot below the crown, and a metre or two
// past a small one. Without such a spot there is no tree: it cannot be right.
const STEP = 0.7,
  MORE = 2,
  TURNS = 12;
export function trunk(x: number, y: number, width: number, free: (x: number, y: number) => boolean) {
  if (free(x, y)) return { x, y };
  for (let d = STEP; d <= width / 2 + MORE; d += STEP)
    for (let n = 0; n < TURNS; n++) {
      const a = (n / TURNS) * 2 * Math.PI,
        u = x + Math.cos(a) * d,
        v = y + Math.sin(a) * d;
      if (free(u, v)) return { x: u, y: v };
    }
  return null;
}
// All of them as x, y, height and width. The file has whole metres, in which rows would show, so each stands somewhere in its own square metre.
// no: where what looks like a tree is none, such as under the roof over a street.
export function stood(
  { trees }: Scan,
  free: (x: number, y: number) => boolean,
  no?: (x: number, y: number) => boolean,
) {
  const out: number[] = [],
    off = (v: number) => (Math.abs(Math.sin(v) * 43758.5453) % 1) * 0.9 - 0.45;
  for (let i = 0; i + 3 < trees.length; i += 4) {
    const [x, y, h, w] = trees.slice(i, i + 4);
    if (no?.(x, y)) continue;
    const at = trunk(x + off(x * 12.9898 + y * 78.233), y + off(x * 39.346 + y * 11.135), w, free);
    if (at) out.push(at.x, at.y, h, w);
  }
  return out;
}
