// Trees: leafy cards near the rider, simple lumps further out. Broadleaf trees and pines, and for the real ones of a laser scan, which are often
// large and stand close together, a fuller broadleaf crown.
import * as T from '../../vendor/three.module.min.js';
import { more } from '../more.ts';
import { mLeaf, mTree, shared } from '../materials.ts';
import { rng, rgb } from './kit.ts';
import { extra, here } from './region.ts';
import type { Ground, Vec3 } from '../types.ts';

// The last two are those of a laser scan, kept apart from the guessed ones.
// palm is a guess, fan one that a scan measured.
// lit: a measured palm with a lamp at its foot.
type Kind = 'oak' | 'pine' | 'palm' | 'crown' | 'slender' | 'fan' | 'lit';
// Also the small flowering tree of garden.ts.
type Look = Exclude<Kind, 'slender' | 'palm' | 'fan' | 'lit'> | 'bloom';
type Blob = [x: number, y: number, z: number, radius: number, height: number];
// A shape while it is made: corners, normals, colours, places on the leaf picture, and triangles.
interface Draft {
  p: number[];
  n: number[];
  c: number[];
  u: number[];
  i: number[];
}
// All trees of one kind in a square: 16 numbers each for place and size, 3 for the colour, 2 for where it stands.
export interface Grown {
  kind: Kind;
  n: number;
  mat: Float32Array;
  col: Float32Array;
  xy: Float32Array;
}
export interface Trees {
  group: T.Group;
  update: (x: number, y: number) => boolean;
  // Takes away those whose trunk stands where `on` says.
  drop: (on: (x: number, y: number) => boolean) => void;
}
// Trees of one kind on screen: F far, N near.
interface Stand extends Grown {
  F: T.InstancedMesh;
  N: T.InstancedMesh | null;
  sphere: T.Sphere | null;
}

// Shapes are in tree units: height 0..1, crown radius 1. The instance matrix gives each tree its real size.
const BARK = rgb('#6b5a48'),
  PINEBARK = rgb('#7a5a45'),
  OAK = rgb('#6d8a3c'),
  PINE = rgb('#547843'),
  BLOOM = rgb('#d9d2d0'),
  CROWN: Record<Look, T.Color> = { oak: OAK, crown: OAK, pine: PINE, bloom: BLOOM };
const blobs: Record<Look, Blob[]> = {
  bloom: [
    [0, 0.62, 0, 0.8, 0.26],
    [0.5, 0.52, 0.2, 0.55, 0.18],
    [-0.45, 0.55, 0.35, 0.55, 0.18],
    [-0.25, 0.5, -0.55, 0.55, 0.18],
    [0.35, 0.7, -0.38, 0.5, 0.18],
  ],
  oak: [
    [0, 0.68, 0, 0.78, 0.25],
    [0.45, 0.6, 0.2, 0.55, 0.17],
    [-0.4, 0.62, 0.35, 0.55, 0.18],
    [-0.25, 0.58, -0.5, 0.55, 0.17],
    [0.35, 0.72, -0.38, 0.5, 0.17],
    [0.05, 0.86, 0.05, 0.5, 0.14],
  ],
  crown: [
    [0, 0.7, 0, 0.7, 0.25],
    [0.5, 0.57, 0.22, 0.52, 0.19],
    [-0.45, 0.6, 0.38, 0.52, 0.19],
    [-0.28, 0.51, -0.55, 0.5, 0.18],
    [0.38, 0.72, -0.42, 0.48, 0.17],
    [0.05, 0.86, 0.05, 0.48, 0.13],
    [0.22, 0.42, 0.5, 0.42, 0.12],
  ],
  pine: [
    [0, 0.9, 0, 0.4, 0.1],
    [0.3, 0.78, 0.1, 0.5, 0.08],
    [-0.32, 0.72, 0.2, 0.52, 0.08],
    [0.05, 0.64, -0.38, 0.5, 0.08],
    [0.25, 0.55, 0.3, 0.42, 0.06],
    [-0.2, 0.83, -0.2, 0.45, 0.08],
  ],
};

export function start(): Draft {
  return { p: [], n: [], c: [], u: [], i: [] };
}
export function done(G: Draft) {
  const b = new T.BufferGeometry();
  b.setAttribute('position', new T.Float32BufferAttribute(G.p, 3));
  b.setAttribute('normal', new T.Float32BufferAttribute(G.n, 3));
  b.setAttribute('color', new T.Float32BufferAttribute(G.c, 3));
  b.setAttribute('uv', new T.Float32BufferAttribute(G.u, 2));
  b.setIndex(G.i);
  shared.add(b);
  return b;
}
export function limb(G: Draft, a: Vec3, b: Vec3, ra: number, rb: number, c: T.Color, S: number) {
  const n = G.p.length / 3;
  const ends: [Vec3, number][] = [
    [a, ra],
    [b, rb],
  ];
  for (const [q, r] of ends)
    for (let i = 0; i <= S; i++) {
      const t = (i / S) * 6.2832,
        x = Math.cos(t),
        z = Math.sin(t);
      G.p.push(q[0] + x * r, q[1], q[2] + z * r);
      G.n.push(x, 0.15, z);
      G.c.push(c.r, c.g, c.b);
      G.u.push(0.02, 0.02);
    }
  for (let i = 0; i < S; i++) G.i.push(n + i, n + S + 1 + i, n + i + 1, n + i + 1, n + S + 1 + i, n + S + 2 + i);
}
function lump(G: Draft, [x, y, z, r, h]: Blob, c: T.Color, detail: number, dark = 1, rough = 0.14) {
  const g = new T.IcosahedronGeometry(1, detail).attributes.position;
  for (let i = 0; i < g.count; i++) {
    const a = g.getX(i),
      b = g.getY(i),
      d = g.getZ(i),
      s = 1 + rough * Math.sin(a * 7 + b * 9 + d * 5),
      k = dark * (0.62 + 0.38 * b);
    G.p.push(x + a * r * s, y + b * h * s, z + d * r * s);
    G.n.push(a, b + 0.25, d);
    G.c.push(c.r * k, c.g * k, c.b * k);
    G.u.push(0.02, 0.02);
    G.i.push(G.p.length / 3 - 1);
  }
}
export function nearTree(kind: Look, cards: number, size: number, tall: number, trunk = 0.085) {
  const G = start(),
    r = rng(kind === 'oak' ? 5 : 9),
    c = CROWN[kind],
    bark = kind === 'pine' ? PINEBARK : BARK,
    B = blobs[kind],
    // A large tree is seen from below: leaves there too, and less of the plain lump inside.
    [core, low] = kind === 'crown' ? [0.36, 0.98] : [0.5, 0.8];
  limb(G, [0, 0, 0], [0, kind === 'pine' ? 0.93 : 0.62, 0], trunk, kind === 'pine' ? 0.02 : 0.04, bark, 7);
  for (const [x, y, z] of B.slice(1)) limb(G, [0, y - 0.17, 0], [x * 0.9, y, z * 0.9], 0.03, 0.012, bark, 4);
  for (const q of B) lump(G, [q[0], q[1], q[2], q[3] * core, q[4] * core], c, 1, 0.6);
  for (let i = 0; i < cards; i++) {
    const q = B[i % B.length],
      a = r() * 6.2832,
      e = Math.asin(r() * (1 + low) - low),
      d = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)],
      o = [q[0] + d[0] * q[3] * 0.86, q[1] + d[1] * q[4] * 0.86, q[2] + d[2] * q[3] * 0.86];
    const t = r() * 6.2832,
      up = r() * 2 - 1,
      A = [Math.cos(t), up * 0.5, Math.sin(t)],
      C = [-Math.sin(t) * up * 0.7, 1, Math.cos(t) * up * 0.7],
      n = G.p.length / 3,
      k = (0.66 + 0.34 * d[1]) * (0.8 + 0.4 * r());
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      G.p.push(
        o[0] + (A[0] * u + C[0] * v) * size,
        o[1] + (A[1] * u + C[1] * v) * tall,
        o[2] + (A[2] * u + C[2] * v) * size,
      );
      G.n.push(o[0] * 0.6 + d[0] * 0.7, (o[1] - 0.6) * 2 + d[1] * 0.6 + 0.25, o[2] * 0.6 + d[2] * 0.7);
      G.c.push(c.r * k * 1.35, c.g * k * 1.35, c.b * k * 1.35);
      G.u.push((u + 1) / 2, (v + 1) / 2);
    }
    G.i.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  return done(G);
}
export function farTree(kind: Look, detail: number, trunk = 0.085) {
  const G = start(),
    oak = kind !== 'pine';
  limb(G, [0, 0, 0], [0, oak ? 0.5 : 0.75, 0], trunk, 0.04, oak ? BARK : PINEBARK, detail ? 5 : 3);
  lump(G, oak ? [0, 0.66, 0, 1.02, 0.33] : [0, 0.75, 0, 0.72, 0.24], CROWN[kind], detail, 1.15, 0.24);
  return done(G);
}
// As heavy as the one above, in four lumps: seen from the air, a wood of single ones looks like eggs.
const LUMPS: Blob[] = [
  [0, 0.72, 0, 0.78, 0.27],
  [0.46, 0.56, 0.32, 0.6, 0.2],
  [-0.52, 0.6, 0.12, 0.58, 0.21],
  [0.08, 0.5, -0.5, 0.58, 0.2],
];
function farCrown() {
  const G = start();
  limb(G, [0, 0, 0], [0, 0.45, 0], 0.085, 0.05, BARK, 5);
  LUMPS.forEach((q, n) => {
    lump(G, q, OAK, 0, 1.15 - n * 0.06, 0.2);
  });
  return done(G);
}
const PINES: [near: T.BufferGeometry, mid: T.BufferGeometry, far: T.BufferGeometry] = [
  nearTree('pine', 110, 0.34, 0.05),
  farTree('pine', 1),
  farTree('pine', 0),
];
const SHAPE: Record<
  Exclude<Kind, 'palm' | 'fan' | 'lit'>,
  [near: T.BufferGeometry, mid: T.BufferGeometry, far: T.BufferGeometry]
> = {
  oak: [nearTree('oak', 150, 0.4, 0.085), farTree('oak', 1), farTree('oak', 0)],
  pine: PINES,
  slender: PINES,
  crown: [nearTree('crown', 185, 0.4, 0.08), farCrown(), farTree('oak', 0)],
};

// One tree: its crown's radius and its height in metres, and two numbers from 0 to 1 for its turn and its colour.
interface One {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  r2: number;
}
// Palms are loaded only where there are any, see desert.ts.
const shapeOf = (kind: Kind) => {
  if (kind !== 'palm' && kind !== 'fan' && kind !== 'lit') return SHAPE[kind];
  return extra.desert?.palms(kind === 'lit') ?? SHAPE.pine;
};
// How far the leaves of a shape reach, over the radius it is drawn with.
const WIDER: Record<Kind, number> = { oak: 1, pine: 1, crown: 1.12, slender: 1, palm: 1, fan: 0.95, lit: 0.95 };
const dice = (x: number, y: number) => ({ r: ((x * 37 + y * 91) % 101) / 101, r2: ((x * 13 + y * 7) % 17) / 17 });
// A laser scan does not say what kind a tree is. This guesses a pine where it is tall and slender.
// In a desert nearly everything tall and narrow is a palm.
const kindOf = (h: number, width: number, r: number): Kind => {
  if (here?.dry) return h > 5 && width < 8 && h > width * (1.05 + r * 0.45) ? 'fan' : 'crown';
  return h > 11 && h > width * (1.5 + r * 1.3) ? 'slender' : 'crown';
};
// A tree that only the map or a photo hints at, in cell a, b of 2 m.
function guessed(a: number, b: number): One & { kind: Kind } {
  const x = a * 2 + 1,
    y = b * 2 + 1,
    mix = (a * 31 + b * 17 + (a >> 4) * 7 + (b >> 4) * 5) % 100,
    { r, r2 } = dice(x, y);
  if (here?.dry)
    return mix < 55
      ? { kind: 'palm', x, y, w: 1.8 + r * 0.6, h: 7 + r * 9, r, r2 }
      : { kind: 'oak', x, y, w: 2 + r * 1.4, h: 4.5 + r * 3.5, r, r2 };
  const kind = mix < 28 ? 'pine' : 'oak';
  return {
    kind,
    x,
    y,
    w: (2.8 + r * 2.3) * (kind === 'pine' ? 0.85 : 1.1),
    h: (9 + r * 11) * (kind === 'pine' ? 1.25 : 1),
    r,
    r2,
  };
}
// Where each tree stands, how large it is and its colour, as numbers. cells: estimated ones. real: x, y, height and width of measured ones.
export function grow(
  cells: number[],
  height: Ground,
  blocked: (i: number, j: number) => boolean,
  real: number[] = [],
  lit?: (x: number, y: number) => boolean,
): Grown[] {
  const M = new T.Matrix4(),
    q = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0),
    v = new T.Vector3(),
    s = new T.Vector3(),
    kinds: Record<Kind, One[]> = { oak: [], pine: [], palm: [], crown: [], slender: [], fan: [], lit: [] };
  for (let i = 0; i + 1 < cells.length; i += 2) {
    const a = cells[i],
      b = cells[i + 1];
    if (blocked(a, b)) continue;
    const g = guessed(a, b);
    kinds[g.kind].push(g);
  }
  const kindAt = (x: number, y: number, h: number, width: number, r: number) => {
    const kind = kindOf(h, width, r);
    return kind === 'fan' && lit?.(x, y) ? 'lit' : kind;
  };
  for (let i = 0; i + 3 < real.length; i += 4) {
    const [x, y, h, width] = real.slice(i, i + 4),
      { r, r2 } = dice(x, y),
      kind = kindAt(x, y, h, width, r);
    kinds[kind].push({ x, y, w: width / 2 / WIDER[kind], h, r, r2 });
  }
  return (['oak', 'pine', 'palm', 'crown', 'slender', 'fan', 'lit'] as const)
    .filter((kind) => kinds[kind].length)
    .map((kind) => {
      const dusty = here?.dry && kind !== 'palm' && kind !== 'fan' && kind !== 'lit', // leaves that live on little water are more gray than green
        list = kinds[kind],
        n = list.length,
        mat = new Float32Array(n * 16),
        col = new Float32Array(n * 3),
        xy = new Float32Array(n * 2);
      list.forEach(({ x, y, w, h, r, r2 }, i) => {
        M.compose(v.set(x, height(x, y) - 0.15, -y), q.setFromAxisAngle(up, r * 40), s.set(w, h, w)).toArray(
          mat,
          i * 16,
        );
        xy[i * 2] = x;
        xy[i * 2 + 1] = y;
        col[i * 3] = (0.8 + r2 * 0.5) * (dusty ? 0.94 : 1);
        col[i * 3 + 1] = (0.82 + r * 0.3) * (dusty ? 0.86 : 1);
        col[i * 3 + 2] = (0.8 + r2 * 0.25) * (dusty ? 0.95 : 1);
      });
      return { kind, n, mat, col, xy };
    });
}
// For the X-ray view, see named() in origins.ts. What is known of the others depends on their square.
const nameOf = (kind: Kind) =>
  kind === 'crown' || kind === 'slender' || kind === 'fan' || kind === 'lit' ? 'measured tree' : '';
// Returns {group, update(x, y)}: update moves trees between the near and far sets as the rider moves.
export function trees(grown: Grown[]): Trees {
  const group = new T.Group(),
    sets = grown.map(({ kind, n, mat, col, xy }): Stand => {
      const F = new T.InstancedMesh(shapeOf(kind)[2], mTree, n);
      F.instanceMatrix.array.set(mat);
      F.instanceColor = new T.InstancedBufferAttribute(col.slice(), 3);
      F.name = nameOf(kind);
      F.computeBoundingSphere();
      group.add(F);
      return { kind, n, mat, col, xy, F, N: null, sphere: F.boundingSphere };
    });
  let px = 1e9,
    py = 1e9,
    was = -1;
  const place = (mesh: T.InstancedMesh, k: number, S: Stand, i: number) => {
    mesh.instanceMatrix.array.set(S.mat.subarray(i * 16, i * 16 + 16), k * 16);
    mesh.instanceColor?.array.set(S.col.subarray(i * 3, i * 3 + 3), k * 3);
  };
  const changed = (mesh: T.InstancedMesh) => {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  const clear = (S: Stand, N: T.InstancedMesh) => {
    N.removeFromParent();
    N.dispose();
    S.N = null;
  };
  // All trees of a set back among the far ones.
  const join = (S: Stand, N: T.InstancedMesh) => {
    clear(S, N);
    S.F.instanceMatrix.array.set(S.mat);
    S.F.instanceColor?.array.set(S.col);
    S.F.count = S.n;
    changed(S.F);
  };
  // The trees of a set within 90 m go to the near ones, the rest to the far ones.
  const split = (S: Stand, x: number, y: number) => {
    const hit: number[] = [];
    for (let i = 0; i < S.n; i++)
      if ((S.xy[i * 2] - x) ** 2 + (S.xy[i * 2 + 1] - y) ** 2 < more.leaves ** 2) hit.push(i);
    if (S.N && S.N.instanceMatrix.count < hit.length) clear(S, S.N);
    if (!S.N && hit.length) {
      S.N = new T.InstancedMesh(shapeOf(S.kind)[0], mLeaf, Math.min(S.n, hit.length + 60));
      S.N.instanceColor = new T.InstancedBufferAttribute(new Float32Array(S.N.instanceMatrix.count * 3), 3);
      S.N.boundingSphere = S.sphere;
      S.N.name = nameOf(S.kind);
      group.add(S.N);
    }
    let a = 0,
      b = 0,
      h = 0;
    for (let i = 0; i < S.n; i++)
      if (hit[h] === i) {
        h++;
        if (S.N) place(S.N, a++, S, i);
      } else place(S.F, b++, S, i);
    S.F.count = b;
    changed(S.F);
    if (S.N) {
      S.N.count = a;
      changed(S.N);
    }
  };
  const nearness = (d: number) => {
    if (d < 95) return 2;
    return d < 260 ? 1 : 0;
  };
  return {
    group,
    update(x, y) {
      const state = nearness(Math.hypot(Math.max(0, -x, x - 512), Math.max(0, -y, y - 512)));
      if (state === was && (state < 2 || Math.hypot(x - px, y - py) < 8)) return false;
      px = x;
      py = y;
      for (const S of sets) {
        S.F.geometry = shapeOf(S.kind)[state ? 1 : 2];
        if (state === 2) split(S, x, y);
        else if (S.N) join(S, S.N);
      }
      was = state;
      return true;
    },
    drop(on) {
      for (const S of sets) {
        let k = 0;
        for (let i = 0; i < S.n; i++) {
          if (on(S.xy[i * 2], S.xy[i * 2 + 1])) continue;
          S.mat.copyWithin(k * 16, i * 16, i * 16 + 16);
          S.col.copyWithin(k * 3, i * 3, i * 3 + 3);
          S.xy.copyWithin(k * 2, i * 2, i * 2 + 2);
          k++;
        }
        if (k === S.n) continue;
        S.n = k;
        if (S.N) clear(S, S.N);
        S.F.instanceMatrix.array.set(S.mat);
        S.F.instanceColor?.array.set(S.col);
        S.F.count = k;
        changed(S.F);
        was = -1; // near and far are sorted anew
      }
    },
  };
}
