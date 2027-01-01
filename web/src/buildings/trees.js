// Trees: leafy cards near the rider, simple lumps further out. Two kinds, broadleaf and pine.
import * as T from '../../vendor/three.module.min.js';
import {mLeaf, mTree, shared} from '../materials.js';
import {rng, rgb} from './kit.js';

// Shapes are in tree units: height 0..1, crown radius 1. The instance matrix gives each tree its real size.
const BARK = rgb('#6b5a48'), PINEBARK = rgb('#7a5a45'), OAK = rgb('#6d8a3c'), PINE = rgb('#547843'), BLOOM = rgb('#d9d2d0'), CROWN = {oak: OAK, pine: PINE, bloom: BLOOM};
const blobs = {bloom: [[0, .62, 0, .8, .26], [.5, .52, .2, .55, .18], [-.45, .55, .35, .55, .18], [-.25, .5, -.55, .55, .18], [.35, .7, -.38, .5, .18]], oak: [[0, .68, 0, .78, .25], [.45, .6, .2, .55, .17], [-.4, .62, .35, .55, .18], [-.25, .58, -.5, .55, .17], [.35, .72, -.38, .5, .17], [.05, .86, .05, .5, .14]], pine: [[0, .9, 0, .4, .1], [.3, .78, .1, .5, .08], [-.32, .72, .2, .52, .08], [.05, .64, -.38, .5, .08], [.25, .55, .3, .42, .06], [-.2, .83, -.2, .45, .08]]};

function start() { return {p: [], n: [], c: [], u: [], i: []}; }
function done(G) {
  const b = new T.BufferGeometry(); b.setAttribute('position', new T.Float32BufferAttribute(G.p, 3)); b.setAttribute('normal', new T.Float32BufferAttribute(G.n, 3)); b.setAttribute('color', new T.Float32BufferAttribute(G.c, 3)); b.setAttribute('uv', new T.Float32BufferAttribute(G.u, 2)); b.setIndex(G.i);
  shared.add(b); return b;
}
function limb(G, a, b, ra, rb, c, S) {
  const n = G.p.length / 3;
  for (const [q, r] of [[a, ra], [b, rb]]) for (let i = 0; i <= S; i++) { const t = i / S * 6.2832, x = Math.cos(t), z = Math.sin(t); G.p.push(q[0] + x * r, q[1], q[2] + z * r); G.n.push(x, .15, z); G.c.push(c.r, c.g, c.b); G.u.push(.02, .02); }
  for (let i = 0; i < S; i++) G.i.push(n + i, n + S + 1 + i, n + i + 1, n + i + 1, n + S + 1 + i, n + S + 2 + i);
}
function lump(G, [x, y, z, r, h], c, detail, dark = 1, rough = .14) {
  const g = new T.IcosahedronGeometry(1, detail).attributes.position;
  for (let i = 0; i < g.count; i++) { const a = g.getX(i), b = g.getY(i), d = g.getZ(i), s = 1 + rough * Math.sin(a * 7 + b * 9 + d * 5), k = dark * (.62 + .38 * b); G.p.push(x + a * r * s, y + b * h * s, z + d * r * s); G.n.push(a, b + .25, d); G.c.push(c.r * k, c.g * k, c.b * k); G.u.push(.02, .02); G.i.push(G.p.length / 3 - 1); }
}
export function nearTree(kind, cards, size, tall, trunk = .085) {
  const G = start(), r = rng(kind === 'oak' ? 5 : 9), c = CROWN[kind], bark = kind === 'pine' ? PINEBARK : BARK, B = blobs[kind];
  limb(G, [0, 0, 0], [0, kind === 'pine' ? .93 : .62, 0], trunk, kind === 'pine' ? .02 : .04, bark, 7);
  for (const [x, y, z] of B.slice(1)) limb(G, [0, y - .17, 0], [x * .9, y, z * .9], .03, .012, bark, 4);
  for (const q of B) lump(G, [q[0], q[1], q[2], q[3] * .5, q[4] * .5], c, 1, .6);
  for (let i = 0; i < cards; i++) {
    const q = B[i % B.length], a = r() * 6.2832, e = Math.asin(r() * 1.8 - .8), d = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)], o = [q[0] + d[0] * q[3] * .86, q[1] + d[1] * q[4] * .86, q[2] + d[2] * q[3] * .86];
    const t = r() * 6.2832, up = r() * 2 - 1, A = [Math.cos(t), up * .5, Math.sin(t)], C = [-Math.sin(t) * up * .7, 1, Math.cos(t) * up * .7], n = G.p.length / 3, k = (.66 + .34 * d[1]) * (.8 + .4 * r());
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { G.p.push(o[0] + (A[0] * u + C[0] * v) * size, o[1] + (A[1] * u + C[1] * v) * tall, o[2] + (A[2] * u + C[2] * v) * size); G.n.push(o[0] * .6 + d[0] * .7, (o[1] - .6) * 2 + d[1] * .6 + .25, o[2] * .6 + d[2] * .7); G.c.push(c.r * k * 1.35, c.g * k * 1.35, c.b * k * 1.35); G.u.push((u + 1) / 2, (v + 1) / 2); }
    G.i.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  return done(G);
}
export function farTree(kind, detail, trunk = .085) {
  const G = start(), oak = kind !== 'pine'; limb(G, [0, 0, 0], [0, oak ? .5 : .75, 0], trunk, .04, oak ? BARK : PINEBARK, detail ? 5 : 3);
  lump(G, oak ? [0, .66, 0, 1.02, .33] : [0, .75, 0, .72, .24], CROWN[kind], detail, 1.15, .24); return done(G);
}
const SHAPE = {oak: [nearTree('oak', 150, .4, .085), farTree('oak', 1), farTree('oak', 0)], pine: [nearTree('pine', 110, .34, .05), farTree('pine', 1), farTree('pine', 0)]};

// Where each tree stands, how large it is and its colour, as numbers.
export function grow(cells, height, blocked) {
  const M = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), v = new T.Vector3(), s = new T.Vector3(), kinds = {oak: [], pine: []};
  for (let i = 0; i + 1 < cells.length; i += 2) { const a = cells[i], b = cells[i + 1]; if (!blocked(a, b)) kinds[(a * 31 + b * 17 + (a >> 4) * 7 + (b >> 4) * 5) % 100 < 28 ? 'pine' : 'oak'].push([a * 2 + 1, b * 2 + 1]); }
  return Object.entries(kinds).filter(([, a]) => a.length).map(([kind, list]) => {
    const n = list.length, mat = new Float32Array(n * 16), col = new Float32Array(n * 3), xy = new Float32Array(n * 2);
    list.forEach(([x, y], i) => {
      const r = ((x * 37 + y * 91) % 101) / 101, r2 = ((x * 13 + y * 7) % 17) / 17, h = (9 + r * 11) * (kind === 'pine' ? 1.25 : 1), w = (2.8 + r * 2.3) * (kind === 'pine' ? .85 : 1.1);
      M.compose(v.set(x, height(x, y) - .15, -y), q.setFromAxisAngle(up, r * 40), s.set(w, h, w)).toArray(mat, i * 16); xy[i * 2] = x; xy[i * 2 + 1] = y; col[i * 3] = .8 + r2 * .5; col[i * 3 + 1] = .82 + r * .3; col[i * 3 + 2] = .8 + r2 * .25;
    });
    return {kind, n, mat, col, xy};
  });
}
// Returns {group, update(x, y)}: update moves trees between the near and far sets as the rider moves.
export function trees(grown) {
  const group = new T.Group(), sets = grown.map(({kind, n, mat, col, xy}) => {
    const F = new T.InstancedMesh(SHAPE[kind][2], mTree, n); F.instanceMatrix.array.set(mat); F.instanceColor = new T.InstancedBufferAttribute(col.slice(), 3); F.computeBoundingSphere(); group.add(F);
    return {kind, n, mat, col, xy, F, N: null, sphere: F.boundingSphere};
  });
  let px = 1e9, py = 1e9, was = -1;
  const place = (mesh, k, S, i) => { mesh.instanceMatrix.array.set(S.mat.subarray(i * 16, i * 16 + 16), k * 16); mesh.instanceColor.array.set(S.col.subarray(i * 3, i * 3 + 3), k * 3); };
  return {group, update(x, y) {
    const d = Math.hypot(Math.max(0, -x, x - 512), Math.max(0, -y, y - 512)), state = d < 95 ? 2 : d < 260 ? 1 : 0;
    if (state === was && (state < 2 || Math.hypot(x - px, y - py) < 8)) return false;
    px = x; py = y;
    for (const S of sets) {
      S.F.geometry = SHAPE[S.kind][state ? 1 : 2];
      if (state < 2) { if (S.N) { S.N.removeFromParent(); S.N.dispose(); S.N = null; S.F.instanceMatrix.array.set(S.mat); S.F.instanceColor.array.set(S.col); S.F.count = S.n; S.F.instanceMatrix.needsUpdate = S.F.instanceColor.needsUpdate = true; } continue; }
      const hit = []; for (let i = 0; i < S.n; i++) if ((S.xy[i * 2] - x) ** 2 + (S.xy[i * 2 + 1] - y) ** 2 < 8100) hit.push(i);
      if (S.N && S.N.instanceMatrix.count < hit.length) { S.N.removeFromParent(); S.N.dispose(); S.N = null; }
      if (!S.N && hit.length) { S.N = new T.InstancedMesh(SHAPE[S.kind][0], mLeaf, Math.min(S.n, hit.length + 60)); S.N.instanceColor = new T.InstancedBufferAttribute(new Float32Array(S.N.instanceMatrix.count * 3), 3); S.N.boundingSphere = S.sphere; group.add(S.N); }
      let a = 0, b = 0, h = 0; for (let i = 0; i < S.n; i++) if (hit[h] === i) { h++; place(S.N, a++, S, i); } else place(S.F, b++, S, i);
      S.F.count = b; S.F.instanceMatrix.needsUpdate = S.F.instanceColor.needsUpdate = true;
      if (S.N) { S.N.count = a; S.N.instanceMatrix.needsUpdate = S.N.instanceColor.needsUpdate = true; }
    }
    was = state; return true;
  }};
}
