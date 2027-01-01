// Planting and small things close to the rider: hedges, flowering trees, pines, car park islands, lamp posts, parked cars, and the soft
// shade where walls meet the ground. No map has these, so they are estimated: rules place them, always in the same spot, and keep them off
// roads, driveways, paths and doors. Loaded after the first picture. ui.things switches it all on and off, with the street objects.
import * as T from '../vendor/three.module.min.js';
import {S as SIZE} from './tile-mesh.js';
import {K, mBuild, mLeaf, mTree, paved, rich, shared} from './materials.js';
import {Kit, rgb, at} from './buildings/kit.js';
import {nearest, inside} from './buildings/footprint.js';
import {nearTree, farTree} from './buildings/trees.js';
import {sedan, suv, PAINT} from './traffic.js';
import {here} from './buildings/region.js';
import {ui, onConfig} from './config.js';

// How far each kind is drawn in metres, and the most of each at once.
export const KINDS = {bed: [85, 700], hedge: [110, 600], shrub: [75, 400], island: [170, 120], lamp: [170, 120], sedan: [150, 160], suv: [150, 160], bloom: [75, 50], bloomFar: [260, 260], pine: [85, 60], pineFar: [330, 500]};
const UNIT = 1.2, HIGH = 180, STEP = 10, SHADE = 110;
const dice = (x, y, n = 0) => { const v = Math.sin(Math.round(x * 2) * 12.9898 + Math.round(y * 2) * 78.233 + n * 37.719) * 43758.5453; return v - Math.floor(v); };

// Townhouses are kept as rows and not outlines, so their footprint comes from the row.
export const row = s => s.homes && s.F ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const x = a * s.reach, y = b * s.F; return [s.x + x * s.u[0] - y * s.u[1], s.y + x * s.u[1] + y * s.u[0]]; }) : null;
// What stands where in one tile: {kind: [[x, y, turn, size, tint], ...]} in tile metres. c is what tile-mesh.js knows about the tile.
export function plan(c, specs, {south = true, city = false} = {}) {
  const out = {bed: [], hedge: [], shrub: [], island: [], lamp: [], sedan: [], suv: [], bloom: [], pine: []}, drives = c.drives.flatMap(([P, w]) => P.slice(1).map((q, i) => ({x: P[i][0], y: P[i][1], dx: q[0] - P[i][0], dy: q[1] - P[i][1], l2: (q[0] - P[i][0]) ** 2 + (q[1] - P[i][1]) ** 2, w}))).filter(s => s.l2 > .01);
  const rows = specs.map(row).filter(Boolean), solid = (x, y, me) => c.solid(x, y, me) || rows.some(P => inside(P, x, y));
  const ways = [...c.streets, ...c.lanes, ...drives, ...c.paths], off = (x, y, r) => !ways.some(s => { const f = Math.max(0, Math.min(1, ((x - s.x) * s.dx + (y - s.y) * s.dy) / s.l2)), a = x - s.x - s.dx * f, b = y - s.y - s.dy * f; return a * a + b * b < (s.w / 2 + r) ** 2; });
  // Free ground: inside the tile, r metres from every way and building, and off the car parks.
  const free = (x, y, r, me) => x > 1 && y > 1 && x < SIZE - 1 && y < SIZE - 1 && !solid(x, y, me) && (r < 1 || ![0, 1, 2, 3].some(i => solid(x + [r, 0, -r, 0][i], y + [0, r, 0, -r][i], me))) && off(x, y, r) && !(c.aisles.length && nearest(c.aisles, x, y, 8.7 + r));
  const stalls = (c.stalls || []).filter(([x, y, ox, oy]) => [-1.7, 0, 1.7].every(d => off(x + ox * d, y + oy * d, 1))), tree = (kind, x, y, r) => { if (!free(x, y, r) || out[kind].some(q => Math.hypot(q[0] - x, q[1] - y) < 4)) return false; out[kind].push([x, y, dice(x, y, 3) * 6.28, dice(x, y, 4), dice(x, y, 5)]); return true; };
  if (!city) for (const s of specs) {
    const cx = s.cx ?? s.x, cy = s.cy ?? s.y, beds = s.beds || (s.edges && !s.shop && s.P && s.H < 16 ? s.edges.filter(e => e.front && e.l > 6).map(e => ({W: e.W, l: e.l, front: true, no: e.ops.filter(o => o.t !== 'window').map(o => [o.s0 - 1, o.s1 + 1])})) : []);
    for (const {W, l, front, no} of beds) {
      const n = Math.floor((l - .6) / UNIT), turn = Math.atan2(W.dy, W.dx);
      for (let i = 0; i < n; i++) {
        const a = (l - n * UNIT) / 2 + (i + .5) * UNIT, [x, y] = at(W, a, 0, .75); if (no.some(([p, q]) => a > p - .6 && a < q + .6) || !free(x, y, .6)) continue;
        // Long runs of hedge with round shrubs between them. The back gets less.
        const run = dice(W.x + Math.floor(i / 5) * 7, W.y, 1); if (!front && run < .45) continue;
        out.bed.push([x, y, turn, 1, 0]); if (run < .78) out.hedge.push([x, y, turn, .85 + .2 * dice(W.x, W.y), dice(W.x, W.y, 2)]); else out.shrub.push([x, y, dice(x, y) * 6, .8 + .4 * dice(x, y, 1), dice(x, y, 2)]);
      }
      if (front && s.beds) for (const a of [1, l - 1, ...(l > 30 ? [l / 2] : [])]) { const [x, y] = at(W, a, 0, 6.6); if (dice(x, y, 7) < .75) tree('bloom', x, y, 1); }
    }
    // A house: sometimes a flowering tree in front and, in the South, tall pines behind it.
    const home = s.u && s.reach, fx = home ? s.u[1] * (s.F ? -1 : 1) : 0, fy = home ? -s.u[0] * (s.F ? -1 : 1) : 0, d = s.F ? s.F : s.reach;
    if (home && dice(cx, cy, 8) < .3) tree('bloom', cx + fx * (d + 3) - fy * 4, cy + fy * (d + 3) + fx * 4, 1.2);
    if (south && (home || s.beds)) { const N = s.N, bx = home ? -fx : -N.uy, by = home ? -fy : N.ux, b = home ? d : N.D / 2, w = home ? s.reach : N.L / 2, n = Math.round(dice(cx, cy, 9) * (s.beds ? 6 : 3)); for (let i = 0; i < n; i++) { const o = (dice(cx, cy, 10 + i) * 2 - 1) * w, q = b + 3 + dice(cx, cy, 20 + i) * 7; tree('pine', cx + bx * q - by * o, cy + by * q + bx * o, 1.5); } }
    // Lamp posts along the lanes beside small offices.
    if (s.beds) for (const e of c.lanes) { const l = Math.sqrt(e.l2); for (let a = 12; a < l; a += 26) { const x = e.x + e.dx * a / l - e.dy / l * (e.w / 2 + .9), y = e.y + e.dy * a / l + e.dx / l * (e.w / 2 + .9); if (Math.hypot(x - cx, y - cy) < s.reach + 30 && free(x, y, .35) && !out.lamp.some(q => Math.hypot(q[0] - x, q[1] - y) < 18)) out.lamp.push([x, y, 0, 1, 0]); } }
  }
  // Car parks: a planted island at the end of a row, cars in about four stalls of ten.
  const taken = [], room = (x, y, ox, oy) => !taken.some(q => { const a = x - q[0], b = y - q[1], d = Math.hypot(a, b); return d < 2.5 || d < 4.9 && Math.abs(a * ox + b * oy) > Math.abs(a * oy - b * ox); });
  for (const [x, y, ox, oy, end] of stalls) if (end && !city && room(x, y, ox, oy)) { taken.push([x, y]); out.island.push([x, y, Math.atan2(oy, ox), 1, 0]); const k = dice(x, y, 1); if (k < .3) out.lamp.push([x, y, 0, 1.25, 0]); else if (k < .75) out.bloom.push([x, y, k * 9, .1 + k * .5, dice(x, y, 5)]); else out.shrub.push([x, y, 0, 1.2, k]); }
  for (const [x, y, ox, oy, end] of stalls) if ((!end || city) && dice(x, y, 6) < .42 && room(x, y, ox, oy)) { taken.push([x, y]); const k = dice(x, y, 2), back = dice(x, y, 3) < .2 ? Math.PI : 0; out[k < .5 ? 'sedan' : 'suv'].push([x, y, Math.atan2(oy, ox) + back, 1, dice(x, y, 4)]); }
  return out;
}

// Dark at the foot of the wall, clear again a bit under two metres out. Follows the ground. Returns {p, c} for one tile.
export function shade(outlines, ground) {
  const p = [], c = [], WIDE = 1.7, DARK = .5;
  for (const P of outlines) {
    if (!P || P.length < 3) continue; const turn = P.reduce((s, q, i) => { const r = P[(i + 1) % P.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0) > 0 ? 1 : -1;
    P.forEach((q, i) => {
      const r = P[(i + 1) % P.length], l = Math.hypot(r[0] - q[0], r[1] - q[1]); if (l < .3) return; const ux = (r[0] - q[0]) / l, uy = (r[1] - q[1]) / l, m = Math.ceil(l / 6), v = (s, d, a) => { const x = q[0] + ux * s + uy * d * turn, y = q[1] + uy * s - ux * d * turn; p.push(x, ground(x, y) + .17, -y); c.push(0, 0, 0, a); };
      for (let j = 0; j < m; j++) { const a = j * l / m, b = (j + 1) * l / m; v(a, 0, DARK); v(b, 0, DARK); v(b, WIDE, 0); v(a, 0, DARK); v(b, WIDE, 0); v(a, WIDE, 0); }
    });
  }
  return {p, c};
}

const GREEN = rgb('#4b6632'), SOIL = rgb('#6b4a35'), KERB = rgb('#c3beb2'), BLACK = rgb('#1d2023');
// The models, standing on the ground at 0, x along the wall, y away from the street.
export function model(kind) {
  if (kind === 'sedan') return sedan(); if (kind === 'suv') return suv();
  const k = new Kit(256); k.frame(0, 0, 0, 1, 0);
  if (kind === 'bed') { k.ink(SOIL, K.MULCH); k.box(-.62, .62, -.72, .72, -.4, .07); }
  if (kind === 'hedge') { k.ink(GREEN, K.LEAF); const a = .62, b = .42, h = .82; k.shade(.62); k.quad([-a, -b, 0], [a, -b, 0], [a, -b + .05, h], [-a, -b + .05, h], 0, 0, 1.2, .8); k.quad([a, b, 0], [-a, b, 0], [-a, b - .05, h], [a, b - .05, h], 0, 0, 1.2, .8); k.quad([a, -b, 0], [a, b, 0], [a, b - .05, h], [a, -b + .05, h], 0, 0, .8, .8); k.quad([-a, b, 0], [-a, -b, 0], [-a, -b + .05, h], [-a, b - .05, h], 0, 0, .8, .8); k.shade(1.1); k.quad([-a, -b + .05, h], [a, -b + .05, h], [a, b - .05, h], [-a, b - .05, h], 0, 0, 1.2, .8); }
  if (kind === 'shrub') { k.ink(GREEN, K.LEAF); k.ball(0, 0, .35, .55, .52, .5); }
  if (kind === 'island') { // x points away from the aisle
    const ring = (a, b, h) => Array.from({length: 12}, (_, i) => { const t = i / 12 * 6.2832 + .26, c = Math.cos(t), s = Math.sin(t), q = v => Math.sign(v) * Math.abs(v) ** .45; return [q(c) * a, q(s) * b, h]; }), A = ring(2.5, 1.22, -.3), B = ring(2.48, 1.2, .16), C = ring(2.33, 1.05, .16), D = ring(2.33, 1.05, .1);
    k.ink(KERB, K.STUCCO); for (let i = 0; i < 12; i++) { const j = (i + 1) % 12; k.quad(A[i], A[j], B[j], B[i]); k.quad(B[i], B[j], C[j], C[i]); } k.ink(SOIL, K.MULCH); for (let i = 1; i < 11; i++) k.tri(D[0], D[i], D[i + 1], [D[0][0], D[0][1], D[i][0], D[i][1], D[i + 1][0], D[i + 1][1]]);
  }
  if (kind === 'lamp') { k.ink(BLACK); k.box(-.14, .14, -.14, .14, -.3, .5); k.box(-.05, .05, -.05, .05, .5, 3.3); k.box(-.19, .19, -.19, .19, 3.3, 3.38); k.box(-.2, .2, -.2, .2, 3.82, 3.9, true); k.box(-.1, .1, -.1, .1, 3.9, 4.02); k.ink(rgb('#fff0cc'), K.GLOW, 230); k.box(-.14, .14, -.14, .14, 3.38, 3.82); }
  return k.mesh().geometry;
}
const TREES = {bloom: () => [nearTree('bloom', 120, .4, .085), mLeaf], bloomFar: () => [farTree('bloom', 1), mTree], pine: () => [nearTree('pine', 110, .34, .05, .06), mLeaf], pineFar: () => [farTree('pine', 1, .06), mTree]};
const BLOSSOM = ['#ffffff', '#ffe9f2', '#f5b8d2', '#e58bb4', '#ffffff'].map(rgb);

export function garden(scene, tiles) {
  const paint = new T.MeshLambertMaterial({vertexColors: true, side: T.DoubleSide}), sets = {}, M = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), v = new T.Vector3(), s = new T.Vector3(), tint = new T.Color(), known = new WeakMap();
  const mShade = new T.MeshBasicMaterial({vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -90, side: T.DoubleSide}), group = new T.Group(); scene.add(group); shared.add(mShade);
  for (const [kind, [, most]] of Object.entries(KINDS)) { const [g, m] = TREES[kind] ? TREES[kind]() : [model(kind), kind === 'sedan' || kind === 'suv' ? paint : mBuild], o = sets[kind] = new T.InstancedMesh(g, m, most); o.instanceColor = new T.InstancedBufferAttribute(new Float32Array(most * 3).fill(1), 3); o.count = 0; o.visible = false; o.frustumCulled = false; group.add(o); }
  let px = 1e9, py = 1e9, high = false;
  onConfig(u => { rich.value = u.things ? 1 : 0; group.visible = mShade.visible = u.things; px = 1e9; });
  const gap = (t, me) => Math.hypot(Math.max(0, t.i * SIZE - me.x, me.x - (t.i + 1) * SIZE), Math.max(0, t.j * SIZE - me.y, me.y - (t.j + 1) * SIZE));
  const size = (kind, z, r) => kind.startsWith('pine') ? [3 + z * 1.5, 20 + z * 9, 3 + z * 1.5] : kind.startsWith('bloom') ? [1.7 + z * .9, 4.2 + z * 2, 1.7 + z * .9] : kind === 'hedge' ? [1, z, 1] : [z, z, z];
  const colour = (kind, r) => kind.startsWith('bloom') ? tint.copy(BLOSSOM[r * 5 | 0]).multiplyScalar(kind === 'bloom' ? 2.8 : 1.5) : kind === 'sedan' || kind === 'suv' ? tint.copy(PAINT[r * PAINT.length | 0]) : kind === 'hedge' || kind === 'shrub' ? tint.setRGB(.8 + r * .5, .85 + r * .3, .8) : kind.startsWith('pine') ? tint.setRGB(.8 + r * .4, .85 + r * .25, .8) : tint.setRGB(1, 1, 1);
  const update = me => {
    const was = high; high = me.z > HIGH; group.visible = ui.things && !high; if (!group.visible) return;
    // One new tile at a time: working out what stands where takes a few milliseconds.
    let fresh = null; for (const t of tiles.values()) if (t.g && t.ctx && !known.has(t) && gap(t, me) < KINDS.pineFar[0] && (!fresh || gap(t, me) < gap(fresh, me))) fresh = t;
    if (fresh) known.set(fresh, {plan: plan({...fresh.ctx, paths: paths(fresh.walks)}, fresh.items.map(i => i.spec), {south: here === null, city: !!paved.value}), foot: null});
    for (const t of tiles.values()) { const k = known.get(t); if (!k) continue; const near = gap(t, me) < SHADE; if (near && !k.foot && t !== fresh) { const {p, c} = shade([...t.outlines, ...t.items.map(i => row(i.spec))], t.ctx.ground), g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 4)); g.computeBoundingSphere(); k.foot = new T.Mesh(g, mShade); k.foot.renderOrder = -1; t.g.add(k.foot); break; } if (k.foot) k.foot.visible = near; }
    if (!fresh && was === high && Math.hypot(me.x - px, me.y - py) < STEP) return; px = me.x; py = me.y;
    const n = {}, put = (kind, t, [x, y, a, z, r]) => { const o = sets[kind], i = n[kind] ||= 0; if (i >= KINDS[kind][1]) return; n[kind]++; const car = kind === 'sedan' || kind === 'suv', [sx, sy, sz] = size(kind, z, r); M.compose(v.set(t.i * SIZE + x, t.ctx.ground(x, y) + (car ? .1 : two(kind) ? -.45 : .02), -(t.j * SIZE + y)), q.setFromAxisAngle(up, car ? a - Math.PI / 2 : a), s.set(sx, sy, sz)).toArray(o.instanceMatrix.array, i * 16); colour(kind, r).toArray(o.instanceColor.array, i * 3); };
    for (const t of tiles.values()) { const k = known.get(t); if (!k || !t.g) continue; for (const [kind, list] of Object.entries(k.plan)) { const pair = two(kind), reach = pair ? KINDS[kind + 'Far'][0] : KINDS[kind][0]; if (!list.length || gap(t, me) > reach) continue; for (const e of list) { const d = Math.hypot(t.i * SIZE + e[0] - px, t.j * SIZE + e[1] - py); if (d < reach) put(pair && d > KINDS[kind][0] ? kind + 'Far' : kind, t, e); } } }
    for (const kind in sets) { const o = sets[kind]; o.count = n[kind] || 0; o.visible = o.count > 0; if (o.count) o.instanceMatrix.needsUpdate = o.instanceColor.needsUpdate = true; }
  };
  return update;
}
const two = kind => /^(bloom|pine)/.test(kind);
const paths = walks => (walks || []).flatMap(P => P.slice(1).map((q, i) => ({x: P[i][0], y: P[i][1], dx: q[0] - P[i][0], dy: q[1] - P[i][1], l2: (q[0] - P[i][0]) ** 2 + (q[1] - P[i][1]) ** 2, w: 1.8}))).filter(s => s.l2 > .01);
