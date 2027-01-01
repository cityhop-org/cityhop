// The shapes of cars, and the one people drive themselves. The traffic around it is in traffic.ts, which comes after the first picture.
import * as T from '../vendor/three.module.min.js';
import type { Point, Vec3 } from './types.ts';
export const WHITE: Vec3 = [1, 1, 1],
  LAMP: Vec3 = [1, 0.97, 0.86],
  RED: Vec3 = [1, 0.08, 0.05];
const GLASS: Vec3 = [0.09, 0.12, 0.15],
  TYRE: Vec3 = [0.06, 0.06, 0.065],
  HUB: Vec3 = [0.5, 0.5, 0.52],
  DARK: Vec3 = [0.05, 0.05, 0.055];
export const PAINT = [
  '#e9eaea',
  '#e9eaea',
  '#17191c',
  '#17191c',
  '#9ba1a6',
  '#9ba1a6',
  '#5b6167',
  '#5b6167',
  '#26406b',
  '#8f1f22',
  '#6f7f73',
  '#b5a68b',
].map((c) => new T.Color(c));
// f = forward, x = right, y = up, in metres from the middle of the car at road level
export class Shape {
  declare p: number[];
  declare c: number[];
  declare u: number[];
  constructor() {
    this.p = [];
    this.c = [];
    this.u = [];
  }
  quad(c: Vec3, ...q: [Vec3, Vec3, Vec3, Vec3]) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const [x, y, f] = q[i];
      this.p.push(x, y, -f);
      this.c.push(...c);
      this.u.push(i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0);
    }
    return this;
  }
  // a side view [f,y] stretched across the car
  slab(c: Vec3, P: Point[], w: number) {
    P.forEach((a, i) => {
      const b = P[(i + 1) % P.length];
      this.quad(c, [-w, a[1], a[0]], [w, a[1], a[0]], [w, b[1], b[0]], [-w, b[1], b[0]]);
      if (i && i + 1 < P.length)
        for (const s of [-w, w]) this.quad(c, [s, P[0][1], P[0][0]], [s, a[1], a[0]], [s, b[1], b[0]], [s, b[1], b[0]]);
    });
    return this;
  }
  // a box whose top is smaller than its bottom
  cap(c: Vec3, y0: number, b0: number, f0: number, w0: number, y1: number, b1: number, f1: number, w1: number) {
    const A: Vec3[] = [
        [-w0, y0, b0],
        [w0, y0, b0],
        [w0, y0, f0],
        [-w0, y0, f0],
      ],
      B: [Vec3, Vec3, Vec3, Vec3] = [
        [-w1, y1, b1],
        [w1, y1, b1],
        [w1, y1, f1],
        [-w1, y1, f1],
      ];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(c, A[i], A[j], B[j], B[i]);
    }
    return this.quad(c, ...B);
  }
  wheel(x: number, f: number, r: number) {
    const n = 10,
      o = x + Math.sign(x) * 0.11,
      i = x - Math.sign(x) * 0.11,
      at = (q: number, k: number, R: number): Vec3 => [
        q,
        r + Math.sin((k / n) * 2 * Math.PI) * R,
        f + Math.cos((k / n) * 2 * Math.PI) * R,
      ];
    for (let k = 0; k < n; k++) {
      this.quad(TYRE, at(i, k, r), at(o, k, r), at(o, k + 1, r), at(i, k + 1, r));
      this.quad(TYRE, [o, r, f], at(o, k, r), at(o, k + 1, r), [o, r, f]);
      const h = o + Math.sign(x) * 0.012;
      this.quad(HUB, [h, r, f], at(h, k, r * 0.58), at(h, k + 1, r * 0.58), [h, r, f]);
    }
    return this;
  }
  geo() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2));
    g.computeVertexNormals();
    return g;
  }
}
export function sedan() {
  const s = new Shape().slab(
    WHITE,
    [
      [-2.22, 0.3],
      [2.26, 0.28],
      [2.36, 0.5],
      [2.3, 0.7],
      [1.05, 0.9],
      [-1.55, 0.95],
      [-2.26, 0.92],
      [-2.36, 0.64],
    ],
    0.89,
  );
  s.cap(GLASS, 0.9, -1.75, 1.1, 0.8, 1.4, -0.95, 0.2, 0.6).cap(WHITE, 1.385, -1, 0.26, 0.63, 1.44, -0.9, 0.12, 0.55);
  for (const x of [-1, 1])
    s.quad(WHITE, [x * 0.815, 0.9, -0.42], [x * 0.815, 0.9, -0.28], [x * 0.625, 1.4, -0.3], [x * 0.625, 1.4, -0.42]);
  return finish(s, 0.33, 1.38, 0.6);
}
export function suv() {
  const s = new Shape().slab(
    WHITE,
    [
      [-2.3, 0.36],
      [2.28, 0.34],
      [2.36, 0.6],
      [2.3, 0.9],
      [1.15, 1.06],
      [-2.28, 1.08],
      [-2.36, 0.7],
    ],
    0.93,
  );
  s.cap(GLASS, 1.05, -2.25, 1.2, 0.86, 1.66, -1.95, 0.35, 0.7).cap(
    WHITE,
    1.645,
    -2.02,
    0.42,
    0.73,
    1.72,
    -1.9,
    0.25,
    0.65,
  );
  for (const x of [-1, 1])
    for (const f of [-1.35, -0.25])
      s.quad(
        WHITE,
        [x * 0.875, 1.05, f - 0.08],
        [x * 0.875, 1.05, f + 0.08],
        [x * 0.725, 1.66, f + 0.06],
        [x * 0.725, 1.66, f - 0.06],
      );
  return finish(s, 0.38, 1.45, 0.62);
}
function finish(s: Shape, r: number, axle: number, y: number) {
  for (const x of [-0.81, 0.81]) for (const f of [-axle, axle]) s.wheel(x, f, r);
  s.quad(DARK, [-0.55, y - 0.12, 2.37], [0.55, y - 0.12, 2.37], [0.55, y + 0.02, 2.37], [-0.55, y + 0.02, 2.37]); // grille
  return s.geo();
}
export const lamps = (c: Vec3, f: number, y: number, w: number) => {
  const s = new Shape();
  for (const x of [-0.68, 0.68]) s.quad(c, [x - w, y, f], [x + w, y, f], [x + w, y + 0.14, f], [x - w, y + 0.14, f]);
  return s.geo();
};
// The rider's own car: same shape as the traffic, in a colour the traffic never uses. brake(on) lights the tail lamps.
export function ownCar() {
  const g = new T.Group(),
    lit = () => new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
    tail = lit();
  g.add(
    new T.Mesh(sedan(), new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, color: '#e8731a' })),
    new T.Mesh(lamps(LAMP, 2.375, 0.49, 0.2), lit()),
    new T.Mesh(lamps(RED, -2.375, 0.66, 0.17), tail),
  );
  return { g, brake: (on: boolean) => tail.color.setScalar(on ? 1 : 0.35) };
}
