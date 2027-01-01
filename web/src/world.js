// Which tiles are loaded around the rider, and questions about them (height, street name).
import { pic, net } from './net.js';
import { openIndex, begin as began, homes, sales } from './files.js';
import { square, forget } from './square.js';
import { DATA } from './town.js';
import { SOURCES, on, onSource } from './sources.js';
import { soldHomes } from './sold-homes.js';
import { build, hgt, S } from './tile-mesh.js';
import { shapes } from './shapes.js';
import { mask } from './water.js';
import { shared, paved } from './materials.js';
import { timed } from './frames.js';
export const VIEW = 1150,
  tiles = new Map(),
  world = { idx: null, firstMs: 0, firstBytes: 0, got: 0, need: 0 };
// The ride begins once the squares this close to you are built, in metres. The rest arrive while you ride.
export const START = 200;
let scene,
  rider = null,
  busy = 0;
const waiting = [];
let building = false;
// Building a square takes a while, so do one per frame once the ride has begun, nearest first. Before that, all at once.
function buildSome() {
  building = false;
  const t0 = performance.now();
  waiting.sort((a, b) => a.d - b.d);
  // At the start a far square that came in early waits: the ride begins when the close ones stand.
  if (!world.firstMs && !waiting[0]?.t.near && [...tiles.values()].some((t) => t.near && !t.g)) return;
  do {
    const w = waiting.shift();
    if (!w) return;
    busy--;
    if (w.old) redo--;
    if (tiles.get(w.k) !== (w.old || w.t)) w.x.dispose();
    else
      try {
        timed('building a new square', () => {
          const h = sales(w.k);
          if (h) w.o.homes = h;
          w.t.used = w.o.used;
          const g = build(w.t, w.o, w.x, w.made, w.wet);
          if (w.old) swap(w.k, w.old, w.t);
          scene.add(g);
        });
      } catch (e) {
        if (w.old) {
          w.old.stale = false;
          console.error(e);
        } else lost(w.k, e);
      }
  } while (waiting.length && !world.firstMs && performance.now() - t0 < 40);
  if (!world.firstMs && rider) stream(rider, false);
  if (waiting.length) {
    building = true;
    requestAnimationFrame(buildSome);
  }
}
const lost = (k, e) => {
  console.error(e);
  world.idx.set.delete(k);
  world.idx.at = null;
  tiles.delete(k);
};
export async function open(sc) {
  scene = sc;
  world.idx = await openIndex();
  world.idx.set = new Set(world.idx.tiles);
  paved.value = world.idx.city ? 1 : 0;
  world.idx.sharpSet = new Set(world.idx.sharp || []);
}
export const at = (x, y) => {
  const t = tiles.get(Math.floor(x / S) + '_' + Math.floor(y / S));
  return t?.H ? hgt(t, ((x % S) + S) % S, ((y % S) + S) % S) : null;
};
// A switch for something inside the squares: the ones it touches are built again, nearest first, two at a time. The old one stays until the
// new one stands, so there is never a hole.
let redo = 0;
for (const s of SOURCES)
  if (s.square)
    onSource(s.id, (yes) => {
      for (const t of tiles.values())
        if (!t.g || yes || s.id === 'water' || (t.homes && s.id === 'sold') || t.used?.includes(s.id)) t.stale = true;
      if (yes && s.id === 'sold') addSales();
    });
function restyle(me) {
  if (!world.firstMs || redo >= 2) return;
  const far = (t) => Math.hypot(t.i * S + 256 - me.x, t.j * S + 256 - me.y),
    list = [...tiles]
      .filter(([, t]) => t.g && t.stale === true)
      .sort((a, b) => far(a[1]) - far(b[1]))
      .slice(0, 2 - redo);
  for (const [k, old] of list) {
    old.stale = 'coming';
    const t = { i: old.i, j: old.j, near: old.near };
    load(k, t, far(old), old);
  }
}
function swap(k, old, t) {
  if (old.stale === true) t.stale = true;
  const a = groundOf(old)?.material,
    b = groundOf(t)?.material;
  if (old.sharp === 'in' && on('photo') && a && b) {
    [a.map, b.map] = [b.map, a.map];
    b.userData.trust.value = 0.4;
    t.sharp = 'in';
  }
  free(old);
  tiles.set(k, t);
}
// Homes sold arrive after the start, so squares that stand already get theirs now, one at a time.
async function addSales() {
  const d = await homes();
  if (!d.squares) return;
  for (const [k, t] of [...tiles]) {
    const h = sales(k);
    if (!h || !t.g || t.homes || tiles.get(k) !== t) continue;
    const lit = soldHomes(t, h, t.entries, t.outlines, (x, y) => hgt(t, x, y));
    if (lit) t.g.add(lit);
    t.picks = null;
    await new Promise((ok) => setTimeout(ok));
  }
}
function drop(k, t) {
  tiles.delete(k);
  forget(k);
  free(t);
}
function free(t) {
  if (!t.g) return;
  t.g.removeFromParent();
  t.g.traverse((o) => {
    if (o.isInstancedMesh) o.dispose();
    if (o.geometry && !o.isSprite && !shared.has(o.geometry)) o.geometry.dispose();
    if (o.material && !shared.has(o.material)) {
      o.material.map?.dispose();
      o.material.dispose();
    }
  });
}
// From higher up you can see farther, so load farther.
export const reach = (z) => Math.min(800, Math.max(0, z) * 6);
// begin is false when a finished square only makes room for the next: the ride starts from the frame loop, which then also names the street.
export function stream(me, begin = true) {
  rider = me;
  const far = reach(me.z),
    ahead = Math.max(-300, Math.min(650, me.v * 4)),
    lx = me.x + Math.sin(me.a) * ahead,
    ly = me.y + Math.cos(me.a) * ahead,
    want = [];
  world.idx.at ??= [...world.idx.set].map((k) => [k, ...k.split('_').map(Number)]);
  for (const [k, i, j] of world.idx.at) {
    const d = Math.hypot(Math.max(i * S - lx, 0, lx - i * S - S), Math.max(j * S - ly, 0, ly - j * S - S));
    if (d < VIEW - 350 + far && !tiles.has(k)) want.push([d, k, i, j]);
  }
  // At the start the close ones are asked for alone, or a county would send them in one long answer with the far ones. Those follow a frame later.
  want.sort((a, b) => a[0] - b[0]);
  const alone = !world.firstMs && want[0]?.[0] < START;
  for (const [d, k, i, j] of want) {
    if (alone && d >= START) break;
    if (busy >= (world.idx.squares ? 32 : me.z > 8 || !world.firstMs ? 8 : 4)) break;
    const t = { i, j, near: d < START };
    tiles.set(k, t);
    load(k, t, d);
  }
  const close = [...tiles.values()].filter((t) => t.near),
    later = want.filter(([d, k]) => d < START && !tiles.has(k)).length;
  if (!world.firstMs) {
    world.got = close.filter((t) => t.g).length;
    world.need = close.length + later;
  }
  restyle(me);
  sharpen(me);
  if (begin && !world.firstMs && !later && close.every((t) => t.g) && (close.length || (!want.length && !busy))) {
    world.firstMs = Math.round(performance.now());
    world.firstBytes = net.bytes;
    began();
    addSales();
    if (waiting.length && !building) {
      building = true;
      requestAnimationFrame(buildSome);
    }
  }
  for (const [k, t] of tiles)
    if (t.g && Math.hypot(t.i * S + 256 - me.x, t.j * S + 256 - me.y) > VIEW + 800 + far) drop(k, t);
}
// old: the square this one takes the place of, see restyle.
function load(k, t, d, old) {
  busy++;
  if (old) redo++;
  square(k, world.idx.squares?.[k]).then(
    async ([o, x]) => {
      const wet = o.water ? mask(o.water) : null,
        made = await shapes.shape(o, wet?.spots, d, !t.near);
      waiting.push({ t, k, d, o, x, made, wet, old });
      if (!building) {
        building = true;
        world.firstMs ? requestAnimationFrame(buildSome) : buildSome();
      }
    },
    (e) => {
      busy--;
      if (old) {
        redo--;
        old.stale = false;
        console.error(e);
      } else lost(k, e);
    },
  );
}
// Swap in the sharp aerial for tiles near the rider. Far ones keep the small photo, which looks the same from there.
export const groundOf = (t) => t.g?.children.find((o) => o.isMesh && o.material.userData.trust);
function sharpen(me) {
  if (!on('photo')) return;
  for (const [k, t] of tiles) {
    if (busy >= 4) return;
    if (!t.g || t.sharp || !world.idx.sharpSet.has(k)) continue;
    if (
      Math.hypot(Math.max(t.i * S - me.x, 0, me.x - t.i * S - S), Math.max(t.j * S - me.y, 0, me.y - t.j * S - S)) > 220
    )
      continue;
    t.sharp = true;
    busy++;
    pic(`${DATA}${k}_s.webp`)
      .then((x) => {
        const m = tiles.get(k) === t && on('photo') && groundOf(t)?.material;
        if (!m) return x.dispose();
        m.map.dispose();
        m.map = x;
        t.sharp = 'in';
        m.userData.trust.value = 0.4;
      })
      .catch((e) => {
        console.error(e);
        world.idx.sharpSet.delete(k);
      })
      .finally(() => busy--);
  }
}
export function where(me) {
  const t = tiles.get(Math.floor(me.x / S) + '_' + Math.floor(me.y / S));
  if (!t?.roads) return '';
  const x = me.x - t.i * S,
    y = me.y - t.j * S;
  let b = 30,
    n = '';
  for (const [nm, P] of t.roads)
    for (let i = 0; i + 1 < P.length; i++) {
      const [a, c] = P[i],
        dx = P[i + 1][0] - a,
        dy = P[i + 1][1] - c,
        u = Math.max(0, Math.min(1, ((x - a) * dx + (y - c) * dy) / (dx * dx + dy * dy || 1))),
        d = Math.hypot(a + dx * u - x, c + dy * u - y);
      if (d < b) {
        b = d;
        n = nm;
      }
    }
  return n;
}
export function openGates(me) {
  for (const t of tiles.values())
    t.gates?.forEach((g) => {
      const d = Math.hypot(t.i * S + g.position.x - me.x, -t.j * S + g.position.z + me.y),
        to = d < 20 ? 1.45 : 0;
      for (const [L, s] of g.userData.leaves) L.rotation.y += (s * to - L.rotation.y) * 0.06;
    });
}
