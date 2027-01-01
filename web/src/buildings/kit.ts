// The drawing kit every building uses: quads, boxes, balls, walls with real openings, pitched roofs.
// One Kit becomes one mesh with one material (mBuild). What a surface looks like up close is its "kind", see materials.ts.
import * as T from '../../vendor/three.module.min.js';
import { K, mBuild } from '../materials.ts';
import type { Point, Rect, Vec3 } from '../types.ts';

export const rgb = (hex: string | number) => new T.Color(hex);
export const rng = (seed: number) => {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const TRIM = rgb('#ebe8df'),
  BRASS = rgb('#b89a5a');

export class Kit {
  declare n: number;
  declare m: number;
  declare ox: number;
  declare oy: number;
  declare oz: number;
  declare ux: number;
  declare uy: number;
  declare pos: Float32Array;
  declare nor: Int8Array;
  declare col: Uint8Array;
  declare uv: Float32Array;
  declare srf: Uint8Array;
  declare idx: Uint32Array;
  declare color: T.Color;
  declare kind: number;
  declare a: number;
  declare b: number;
  declare c: number;
  declare r: number;
  declare g: number;
  declare bl: number;
  constructor(size = 2048) {
    this.n = this.m = 0;
    this.ox = this.oy = this.oz = 0;
    this.ux = 1;
    this.uy = 0;
    this.pos = new Float32Array(size * 3);
    this.nor = new Int8Array(size * 4);
    this.col = new Uint8Array(size * 4);
    this.uv = new Float32Array(size * 2);
    this.srf = new Uint8Array(size * 4);
    this.idx = new Uint32Array(size * 2);
    this.ink(TRIM);
  }
  // Local frame: x runs along (ux,uy), y to its left, h up from oz.
  frame(ox: number, oy: number, oz: number, ux: number, uy: number) {
    this.ox = ox;
    this.oy = oy;
    this.oz = oz;
    this.ux = ux;
    this.uy = uy;
  }
  // Current paint. a, b, c are extra numbers 0..255 for the shader.
  ink(color: T.Color, kind = K.PLAIN, a = 0, b = 0, c = 0) {
    this.color = color;
    this.kind = kind;
    this.a = a;
    this.b = b;
    this.c = c;
    this.shade(1);
    return this;
  }
  shade(k: number) {
    const q = (v: number) => Math.min(255, Math.sqrt(v * k) * 255);
    this.r = q(this.color.r);
    this.g = q(this.color.g);
    this.bl = q(this.color.b);
  }
  grow() {
    const into = <A extends T.TypedArray>(b: A, a: A) => {
      b.set(a);
      return b;
    };
    if (this.n + 64 > this.pos.length / 3) {
      this.pos = into(new Float32Array(this.pos.length * 2), this.pos);
      this.nor = into(new Int8Array(this.nor.length * 2), this.nor);
      this.col = into(new Uint8Array(this.col.length * 2), this.col);
      this.uv = into(new Float32Array(this.uv.length * 2), this.uv);
      this.srf = into(new Uint8Array(this.srf.length * 2), this.srf);
    }
    if (this.m + 256 > this.idx.length) this.idx = into(new Uint32Array(this.idx.length * 2), this.idx);
  }
  vert(x: number, y: number, h: number, u: number, v: number) {
    const n = this.n++,
      w = n * 4;
    this.pos[n * 3] = this.ox + x * this.ux - y * this.uy;
    this.pos[n * 3 + 1] = this.oz + h;
    this.pos[n * 3 + 2] = -(this.oy + x * this.uy + y * this.ux);
    this.uv[n * 2] = u;
    this.uv[n * 2 + 1] = v;
    this.col[w] = this.r;
    this.col[w + 1] = this.g;
    this.col[w + 2] = this.bl;
    this.col[w + 3] = 255;
    this.srf[w] = this.kind;
    this.srf[w + 1] = this.a;
    this.srf[w + 2] = this.b;
    this.srf[w + 3] = this.c;
    return n;
  }
  flat(n0: number, k: number) {
    // one normal for the k corners starting at n0
    const p = this.pos,
      i = n0 * 3,
      a = p[i + 3] - p[i],
      b = p[i + 4] - p[i + 1],
      c = p[i + 5] - p[i + 2],
      d = p[i + 6] - p[i],
      e = p[i + 7] - p[i + 1],
      f = p[i + 8] - p[i + 2];
    const x = b * f - c * e,
      y = c * d - a * f,
      z = a * e - b * d,
      l = 127 / (Math.hypot(x, y, z) || 1);
    for (let j = 0; j < k; j++) {
      const w = (n0 + j) * 4;
      this.nor[w] = x * l;
      this.nor[w + 1] = y * l;
      this.nor[w + 2] = z * l;
    }
  }
  four(n: number) {
    const I = this.idx;
    let m = this.m;
    I[m++] = n;
    I[m++] = n + 1;
    I[m++] = n + 2;
    I[m++] = n;
    I[m++] = n + 2;
    I[m++] = n + 3;
    this.m = m;
  }
  // Corners are [x, y, h] in order around the edge.
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    this.grow();
    const n = this.vert(a[0], a[1], a[2], u0, v0);
    this.vert(b[0], b[1], b[2], u1, v0);
    this.vert(c[0], c[1], c[2], u1, v1);
    this.vert(d[0], d[1], d[2], u0, v1);
    this.flat(n, 4);
    this.four(n);
  }
  tri(a: Vec3, b: Vec3, c: Vec3, uv = [0, 0, 1, 0, 0.5, 1]) {
    this.grow();
    const n = this.vert(a[0], a[1], a[2], uv[0], uv[1]);
    this.vert(b[0], b[1], b[2], uv[2], uv[3]);
    this.vert(c[0], c[1], c[2], uv[4], uv[5]);
    this.flat(n, 3);
    this.idx[this.m++] = n;
    this.idx[this.m++] = n + 1;
    this.idx[this.m++] = n + 2;
  }
  box(x0: number, x1: number, y0: number, y1: number, h0: number, h1: number, bottom = false) {
    this.quad([x0, y0, h0], [x1, y0, h0], [x1, y0, h1], [x0, y0, h1], x0, h0, x1, h1);
    this.quad([x1, y1, h0], [x0, y1, h0], [x0, y1, h1], [x1, y1, h1], -x1, h0, -x0, h1);
    this.quad([x1, y0, h0], [x1, y1, h0], [x1, y1, h1], [x1, y0, h1], y0, h0, y1, h1);
    this.quad([x0, y1, h0], [x0, y0, h0], [x0, y0, h1], [x0, y1, h1], -y1, h0, -y0, h1);
    this.quad([x0, y0, h1], [x1, y0, h1], [x1, y1, h1], [x0, y1, h1], x0, y0, x1, y1);
    if (bottom) this.quad([x0, y1, h0], [x1, y1, h0], [x1, y0, h0], [x0, y0, h0], x0, y0, x1, y1);
  }
  ball(x: number, y: number, h: number, rx: number, ry: number, rh: number) {
    // a clipped shrub
    const S = 8,
      R = 4,
      n0 = this.n;
    for (let j = 0; j <= R; j++) {
      this.grow();
      const e = -0.5 + (j / R) * (Math.PI / 2 + 0.5),
        c = Math.cos(e),
        s = Math.sin(e);
      this.shade(0.45 + (0.6 * j) / R);
      for (let i = 0; i <= S; i++) {
        const a = (i / S) * Math.PI * 2,
          k = 1 + 0.13 * Math.sin((i % S) * 2.6 + j * 1.9 + x * 3),
          dx = Math.cos(a) * c,
          dy = Math.sin(a) * c,
          n = this.vert(x + dx * rx * k, y + dy * ry * k, h + s * rh * k, (i / S) * 6 * rx, (j / R) * 2 * rh),
          w = n * 4;
        this.nor[w] = (dx * this.ux - dy * this.uy) * 120;
        this.nor[w + 1] = s * 120;
        this.nor[w + 2] = -(dx * this.uy + dy * this.ux) * 120;
      }
    }
    for (let j = 0; j < R; j++)
      for (let i = 0; i < S; i++) {
        this.grow();
        const a = n0 + j * (S + 1) + i,
          I = this.idx;
        I[this.m++] = a;
        I[this.m++] = a + 1;
        I[this.m++] = a + S + 2;
        I[this.m++] = a;
        I[this.m++] = a + S + 2;
        I[this.m++] = a + S + 1;
      }
    this.shade(1);
  }
  mesh() {
    const g = this.geometry();
    return g && new T.Mesh(g, mBuild);
  }
  geometry() {
    if (!this.m) return null;
    const g = new T.BufferGeometry(),
      n = this.n,
      add = (k: string, a: T.TypedArray, s: number, norm?: boolean) =>
        g.setAttribute(k, new T.BufferAttribute(a.slice(0, n * s), s, norm));
    add('position', this.pos, 3);
    add('normal', this.nor, 4, true);
    add('color', this.col, 4, true);
    add('uv', this.uv, 2);
    add('aS', this.srf, 4);
    g.setIndex(new T.BufferAttribute(this.idx.slice(0, this.m), 1));
    g.computeBoundingSphere();
    return g;
  }
}

// What draws a building: near is the detailed version for close by.
export type Draw = (k: Kit, near: boolean) => void;
export interface Plane {
  x: number;
  y: number;
  dx: number;
  dy: number;
}
export interface Opening {
  t: 'window' | 'door' | 'garage' | 'shop' | 'panel';
  s0: number;
  s1: number;
  h0: number;
  h1: number;
  color?: T.Color | null;
  trim?: T.Color;
  lit?: number; // 0..255
  style?: number;
  lintel?: T.Color | null;
}
export type Skin = (k: Kit) => void;
// A colour and what the surface is, one of K.
export type Paint = [color: T.Color, kind: number];
// A wall plane: starts at (x,y), runs along (dx,dy), faces (dy,-dx). s = distance along, h = height, d = how far out.
export const plane = (x: number, y: number, dx: number, dy: number): Plane => ({ x, y, dx, dy });
export const at = (W: Plane, s: number, h: number, d = 0): Vec3 => [
  W.x + W.dx * s + W.dy * d,
  W.y + W.dy * s - W.dx * d,
  h,
];
export const wallQuad = (
  k: Kit,
  W: Plane,
  s0: number,
  s1: number,
  h0: number,
  h1: number,
  d: number,
  u0 = s0,
  v0 = h0,
  u1 = s1,
  v1 = h1,
) => {
  k.quad(at(W, s0, h0, d), at(W, s1, h0, d), at(W, s1, h1, d), at(W, s0, h1, d), u0, v0, u1, v1);
};
// A board fixed to the wall, standing out from d0 to d1.
export function board(k: Kit, W: Plane, s0: number, s1: number, h0: number, h1: number, d1: number, d0 = 0) {
  wallQuad(k, W, s0, s1, h0, h1, d1);
  k.quad(at(W, s0, h1, d1), at(W, s1, h1, d1), at(W, s1, h1, d0), at(W, s0, h1, d0));
  k.quad(at(W, s0, h0, d0), at(W, s1, h0, d0), at(W, s1, h0, d1), at(W, s0, h0, d1));
  k.quad(at(W, s1, h0, d1), at(W, s1, h0, d0), at(W, s1, h1, d0), at(W, s1, h1, d1), 0, h0, d1 - d0, h1);
  k.quad(at(W, s0, h0, d0), at(W, s0, h0, d1), at(W, s0, h1, d1), at(W, s0, h1, d0), 0, h0, d1 - d0, h1);
}

// Wall from s0..s1, h0..h1 with holes where the openings are. skin(k) sets the paint. eave darkens the top, as a roof overhang does.
export function wall(
  k: Kit,
  W: Plane,
  s0: number,
  s1: number,
  h0: number,
  h1: number,
  ops: Opening[],
  skin: Skin,
  eave = false,
) {
  if (s1 - s0 < 0.02 || h1 - h0 < 0.02) return;
  const O = ops.filter((o) => o.s1 > s0 && o.s0 < s1 && o.h1 > h0 && o.h0 < h1),
    hs = [h0, h1],
    shadow = h1 - 0.7;
  for (const o of O) hs.push(Math.max(h0, o.h0), Math.min(h1, o.h1));
  if (eave && shadow > h0) hs.push(shadow);
  hs.sort((a, b) => a - b);
  O.sort((a, b) => a.s0 - b.s0);
  skin(k);
  for (let i = 0; i + 1 < hs.length; i++) {
    const a = hs[i],
      b = hs[i + 1];
    if (b - a < 0.005) continue;
    const mid = (a + b) / 2,
      dark = (h: number) => (eave && h > shadow ? 1 - (0.5 * (h - shadow)) / 0.7 : 1);
    let s = s0;
    const span = (e: number) => {
      if (e - s < 0.005) return;
      k.grow();
      const n = k.n,
        p = at(W, s, a),
        q = at(W, e, a);
      k.shade(dark(a));
      k.vert(p[0], p[1], a, s, a);
      k.vert(q[0], q[1], a, e, a);
      k.shade(dark(b));
      k.vert(q[0], q[1], b, e, b);
      k.vert(p[0], p[1], b, s, b);
      k.flat(n, 4);
      k.four(n);
    };
    for (const o of O)
      if (o.h0 < mid && o.h1 > mid) {
        span(Math.max(s, o.s0));
        s = Math.max(s, o.s1);
      }
    span(s1);
  }
  k.shade(1);
}

// Fill one opening. Near: set back in the wall with casing, sill and lintel. Far: one flat picture of the same thing.
// o: {t:'window'|'door'|'garage'|'shop'|'panel', s0, s1, h0, h1, color, trim, lit 0..255, style, lintel}
// deep: how far it is set back. side, head: how wide the casing is beside and above it.
const FACE = {
  window: { kind: K.WINDOW, deep: 0.11, side: 0.075, head: 0.1 },
  door: { kind: K.DOOR, deep: 0.2, side: 0.13, head: 0.18 },
  garage: { kind: K.GARAGE, deep: 0.3, side: 0.13, head: 0.18 },
  shop: { kind: K.SHOP, deep: 0.2, side: 0.05, head: 0.06 },
};
export function opening(k: Kit, W: Plane, o: Opening, near: boolean) {
  const { s0, s1, h0, h1 } = o,
    c = o.color || TRIM,
    trim = o.trim || TRIM;
  if (o.t === 'panel') {
    k.ink(c, K.LOUVER);
    if (near) board(k, W, s0, s1, h0, h1, 0.05);
    else wallQuad(k, W, s0, s1, h0, h1, 0);
    return;
  }
  const { kind, deep, side: w, head } = FACE[o.t],
    lit = o.lit ?? 255,
    style = o.style || 0;
  if (!near) {
    k.ink(c, kind, lit, 1, style);
    wallQuad(k, W, s0, s1, h0, h1, 0, 0, 0, 1, 1);
    return;
  }
  k.ink(c, kind, lit, 0, style);
  wallQuad(k, W, s0, s1, h0, h1, -deep, 0, 0, 1, 1);
  k.ink(trim);
  k.shade(0.8);
  k.quad(at(W, s0, h0, -deep), at(W, s0, h0), at(W, s0, h1), at(W, s0, h1, -deep));
  k.quad(at(W, s1, h0), at(W, s1, h0, -deep), at(W, s1, h1, -deep), at(W, s1, h1));
  k.shade(0.45);
  k.quad(at(W, s0, h1), at(W, s1, h1), at(W, s1, h1, -deep), at(W, s0, h1, -deep));
  k.shade(0.95);
  k.quad(at(W, s0, h0, -deep), at(W, s1, h0, -deep), at(W, s1, h0), at(W, s0, h0));
  k.shade(1);
  board(k, W, s0 - w, s0, h0, h1, 0.035);
  board(k, W, s1, s1 + w, h0, h1, 0.035);
  board(k, W, s0 - w - 0.03, s1 + w + 0.03, h1, h1 + head, 0.055);
  if (o.t === 'window') board(k, W, s0 - w - 0.05, s1 + w + 0.05, h0 - 0.08, h0, 0.1);
  if (o.lintel) {
    k.ink(o.lintel, K.SOLDIER);
    wallQuad(k, W, s0 - 0.15, s1 + 0.15, h1 + head, h1 + head + 0.22, 0.02);
  }
  if (o.t === 'door') {
    k.ink(BRASS);
    board(k, W, s1 - 0.17, s1 - 0.12, h0 + 0.95, h0 + 1.1, -deep + 0.06, -deep);
  }
}

// Pitched roof over a rectangle. along = 'x' or 'y' is the ridge direction. Each end is 'gable', 'hip', 'wall' (no overhang) or 'into' (runs into a taller roof).
// o: {h, pitch, ends:[a,b], into:[a,b] metres, roof, gable(k) paint, trim, near}
type End = 'gable' | 'hip' | 'wall' | 'into';
export interface Roof {
  h: number;
  pitch: number;
  ends: [End, End];
  into?: [number, number];
  roof: T.Color;
  gable?: Skin;
  trim?: T.Color;
  near?: boolean;
}
const EAVE = 0.42, // how far a roof stands out over the walls, and over a gable
  VERGE = 0.32;
// A roof worked out. a runs along the ridge and b across it: the walls are at a0, a1, b0 and b1, the middle of the house at mid.
interface Pitched {
  o: Roof;
  P: (a: number, b: number, h: number) => Vec3;
  X: boolean;
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  m: number;
  mid: number;
  lo: number;
  top: number;
  L: number;
  trim: T.Color;
}
// Where an end of the roof stops at the eaves, and where its ridge stops.
function endOf({ o, a0, a1, m }: Pitched, i: 0 | 1, s: number): Point {
  const a = i ? a1 : a0;
  switch (o.ends[i]) {
    case 'hip':
      return [a + s * EAVE, a - s * Math.min(m, (a1 - a0) / 2)];
    case 'into':
      return [a, a + s * (o.into?.[i] || 0)];
    case 'wall':
      return [a, a];
    case 'gable':
      return [a + s * VERGE, a + s * VERGE];
  }
}
// One side of the roof with its edge, and close by a soffit and a gutter.
function slope(k: Kit, q: Pitched, s: number, [e0, g0]: Point, [e1, g1]: Point) {
  const { o, P, mid, m, lo, top, L } = q,
    b = mid + s * (m + EAVE),
    w = mid + s * m,
    V = (a: number, b: number, h: number, u: number, v: number) => {
      const c = P(a, b, h);
      k.vert(c[0], c[1], h, u, v);
    };
  k.ink(o.roof, K.SHINGLE);
  k.grow();
  const n = k.n;
  V(e0, b, lo, e0, 0);
  V(e1, b, lo, e1, 0);
  V(g1, mid, top, g1, L);
  V(g0, mid, top, g0, L);
  k.flat(n, 4);
  k.four(n);
  k.ink(q.trim);
  k.quad(P(e0, b, lo - 0.2), P(e1, b, lo - 0.2), P(e1, b, lo), P(e0, b, lo));
  if (!o.near) return;
  const g = b + s * 0.11;
  k.shade(0.55);
  k.quad(P(e0, b, lo - 0.2), P(e1, b, lo - 0.2), P(e1, w, lo - 0.2), P(e0, w, lo - 0.2));
  k.shade(1);
  k.quad(P(e0, g, lo - 0.12), P(e1, g, lo - 0.12), P(e1, g, lo + 0.01), P(e0, g, lo + 0.01));
  k.shade(0.7);
  k.quad(P(e0, b, lo - 0.12), P(e1, b, lo - 0.12), P(e1, g, lo - 0.12), P(e0, g, lo - 0.12));
  k.shade(0.35);
  k.quad(P(e0, b, lo - 0.01), P(e1, b, lo - 0.01), P(e1, g, lo - 0.01), P(e0, g, lo - 0.01));
  k.shade(1);
}
function hipEnd(k: Kit, { o, P, b0, b1, mid, lo, top, trim }: Pitched, a: number, [e, g]: Point) {
  const from = b0 - EAVE,
    to = b1 + EAVE;
  k.ink(o.roof, K.SHINGLE);
  k.tri(P(e, from, lo), P(e, to, lo), P(g, mid, top), [from, 0, to, 0, mid, Math.hypot(e - g, top - lo)]);
  k.ink(trim);
  k.quad(P(e, from, lo - 0.2), P(e, to, lo - 0.2), P(e, to, lo), P(e, from, lo));
  if (!o.near) return;
  k.shade(0.55);
  k.quad(P(e, from, lo - 0.2), P(e, to, lo - 0.2), P(a, to, lo - 0.2), P(a, from, lo - 0.2));
  k.shade(1);
}
// The boards along the slopes of a gable, and close by a louvred vent in a wide one.
function gableTrim(k: Kit, { o, P, X, m, mid, lo, top, trim }: Pitched, a: number, e: number, s: number) {
  k.ink(trim);
  for (const q of [-1, 1]) {
    const b = mid + q * (m + EAVE);
    k.quad(P(e, b, lo - 0.24), P(e, mid, top - 0.24), P(e, mid, top), P(e, b, lo));
    if (o.near) {
      k.shade(0.55);
      k.quad(P(e, b, lo - 0.2), P(e, mid, top - 0.2), P(a, mid, top - 0.2), P(a, b, lo - 0.2));
      k.shade(1);
    }
  }
  if (!o.near || m <= 1.6) return;
  const h = o.h + m * o.pitch * 0.42,
    w = 0.32,
    W = X ? plane(a, mid, 0, s) : plane(mid, a, -s, 0);
  k.ink(trim);
  board(k, W, -w - 0.08, w + 0.08, h - 0.08, h + 0.88, 0.04);
  k.ink(trim, K.LOUVER);
  k.shade(0.7);
  wallQuad(k, W, -w, w, h, h + 0.8, 0.05);
  k.shade(1);
}
// Closes one end of the roof. a: where the wall under it is.
function finish(k: Kit, q: Pitched, end: End, a: number, at: Point, s: number) {
  const { o, P, b0, b1, mid, top } = q;
  if (end === 'hip') hipEnd(k, q, a, at);
  if (end === 'gable' || end === 'wall') {
    o.gable?.(k);
    k.tri(P(a, b0, o.h), P(a, b1, o.h), P(a, mid, top - 0.14), [b0, o.h, b1, o.h, mid, top - 0.14]);
  }
  if (end === 'gable') gableTrim(k, q, a, at[0], s);
}
export function roof(k: Kit, r: Rect, along: 'x' | 'y', o: Roof) {
  const X = along === 'x',
    [a0, a1, b0, b1] = X ? [r.x0, r.x1, r.y0, r.y1] : [r.y0, r.y1, r.x0, r.x1],
    m = (b1 - b0) / 2,
    p = o.pitch,
    up = o.h + 0.14,
    top = up + m * p,
    mid = (b0 + b1) / 2,
    P = (a: number, b: number, h: number): Vec3 => (X ? [a, b, h] : [b, a, h]);
  const q: Pitched = {
    o,
    P,
    X,
    a0,
    a1,
    b0,
    b1,
    m,
    mid,
    lo: up - EAVE * p,
    top,
    L: (m + EAVE) * Math.hypot(1, p),
    trim: o.trim || TRIM,
  };
  const first = endOf(q, 0, -1),
    last = endOf(q, 1, 1),
    g0 = first[1],
    g1 = last[1];
  for (const s of [-1, 1]) slope(k, q, s, first, last);
  if (o.near && g1 - g0 > 0.5) {
    k.ink(o.roof);
    k.shade(0.8);
    const h = top + 0.035 - 0.16 * p;
    for (const s of [-1, 1])
      k.quad(P(g0, mid + s * 0.16, h), P(g1, mid + s * 0.16, h), P(g1, mid, top + 0.035), P(g0, mid, top + 0.035));
  }
  finish(k, q, o.ends[0], a0, first, -1);
  finish(k, q, o.ends[1], a1, last, 1);
}
