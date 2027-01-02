// The land where no square stands: one that is still to come, that did not come, or beyond the last one of the map. Without it the ground
// would end in a sharp edge with sky behind. It goes on from the squares around as they end, in their height and their colour, plainly, until
// the haze takes it. Next to water it is water. Where a square is still to come, a faint grid lies on it, and one can ride over it: see
// rider.ts. It is made piece by piece, one for each square, a few each frame. Loaded after the first picture.
import type { Point, Rider, Tile } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { VIEW, coming, groundOf, plain, reach } from './world.ts';
import { S, hgt } from './tile-mesh.ts';
import { ground, paved, trustOf } from './materials.ts';
import { isDry } from './buildings/region.ts';
import { now } from './county.ts';
import { county } from './town.ts';
const CELL = 64, // metres between the points in the middle of a piece
  FINE = 16, // and along its edges: as far apart as those of a square, so that the two meet
  // It also goes a little way under the squares around it, so that no crack shows.
  INTO = 6,
  UNDER = 3,
  PIXELS = 8,
  WET = 32, // spots along a side of t.wet, see water.ts
  WAIT = 200, // ms between looks at which squares are missing
  MOVE = 200,
  MOST = 128, // pieces
  BUDGET = 1.5; // ms of work in a frame
type Rgb = [r: number, g: number, b: number];
const LAND: Rgb = [0.15, 0.19, 0.06];
// What a square looks like along its edges: a few colours of its ground. null while nobody has looked, or when it has no picture.
interface Look {
  t: Tile;
  H: Float32Array;
  colours: Rgb[] | null;
  read?: boolean;
}
const key = (i: number, j: number) => `${i}_${j}`;
const linear = new T.Color();
const mix = (a: number, b: number, k: number) => a + (b - a) * k,
  blend = (a: Rgb, b: Rgb, k: number): Rgb => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)],
  times = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k],
  step = (from: number, to: number, v: number) => {
    const k = Math.max(0, Math.min(1, (v - from) / (to - from)));
    return k * k * (3 - 2 * k);
  };
// What the shader of the ground makes of a colour of its picture, seen from far: grass, gravel in a desert, or pavement. The same sums as in
// ground() of materials.ts, where the words are explained.
export function painted(c: Rgb, city: number, dry: number, trust: number): Rgb {
  const light = c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1,
    lush = step(0.084, 0.112, c[1] - 0.5 * (c[0] + c[2]));
  let grass = blend([0.05, 0.085, 0.02], [0.17, 0.25, 0.075], step(0, 0.35, light)),
    much = step(-0.01, 0.035, c[1] - c[0]),
    own = c;
  if (dry) {
    grass = blend(blend([0.27, 0.2, 0.135], [0.56, 0.46, 0.34], step(0.02, 0.34, light)), times(grass, 1.15), lush);
    much = dry > 1 ? -0.3 : 1;
    if (dry > 1) own = [c[0] * 1.34, c[1] * 1.26, c[2] * 1.12];
  }
  const green = mix(1, step(0.012, 0.04, own[1] - Math.max(own[0], own[2])), city),
    slab = times([0.4, 0.39, 0.37], 0.75 + 0.5 * step(0, 0.4, light)),
    land = blend(own, grass, (0.45 + 0.5 * much) * trust);
  return blend(slab, trust < 0.9 ? [land[0] * 0.82, land[1] * 0.8, land[2] * 0.66] : land, green);
}
// As dryIn() in tile-mesh.ts.
function dryness(t: Tile) {
  const k = key(t.i, t.j);
  if (!isDry((now.beyond?.of(k) ?? county ?? '').split(',')[0])) return 0;
  return t.used?.split(',').includes('photo') ? 2 : 1;
}
// The picture of the ground, made small. Pictures from a file lie upside down, those painted here do not.
function colours(t: Tile, g: CanvasRenderingContext2D): Rgb[] | null {
  const m = groundOf(t)?.material,
    map = m?.map,
    trust = (m && trustOf(m)?.value) ?? 1,
    dry = dryness(t),
    image: unknown = map?.image,
    bitmap = image instanceof ImageBitmap;
  if (!bitmap && !(image instanceof HTMLCanvasElement)) return null;
  g.drawImage(image, 0, 0, PIXELS, PIXELS);
  const { data } = g.getImageData(0, 0, PIXELS, PIXELS);
  return Array.from({ length: PIXELS * PIXELS }, (_, n): Rgb => {
    const row = Math.floor(n / PIXELS),
      at = ((bitmap ? row : PIXELS - 1 - row) * PIXELS + (n % PIXELS)) * 4;
    linear.setRGB(data[at] / 255, data[at + 1] / 255, data[at + 2] / 255, T.SRGBColorSpace);
    return painted([linear.r, linear.g, linear.b], paved.value, dry, trust);
  });
}
const spot = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor((v / S) * n)));
interface Land {
  h: number;
  c: Rgb;
  wet: number;
}
// How high and of which colour the land is at a point, and how much of it is water, going by the squares around it: the closer one is, the
// more it counts. The answer is written into `out`.
export function goOn(list: Look[], x: number, y: number, out: Land = { h: 0, c: [0, 0, 0], wet: 0 }): Land {
  const { c } = out;
  let sum = 0,
    high = 0,
    wet = 0;
  c[0] = c[1] = c[2] = 0;
  for (const l of list) {
    const { t } = l,
      u = Math.max(0, Math.min(S, x - t.i * S)),
      v = Math.max(0, Math.min(S, y - t.j * S)),
      a = t.i * S + u - x,
      b = t.j * S + v - y,
      dd = a * a + b * b,
      w = 1 / (dd * Math.sqrt(dd) + 0.01),
      shade = l.colours?.[spot(v, PIXELS) * PIXELS + spot(u, PIXELS)] ?? LAND;
    sum += w;
    high += w * hgt(l, u, v);
    if (t.wet?.[spot(v, WET) * WET + spot(u, WET)] === 1) wet += w;
    c[0] += w * shade[0];
    c[1] += w * shade[1];
    c[2] += w * shade[2];
  }
  c[0] /= sum;
  c[1] /= sum;
  c[2] /= sum;
  out.h = high / sum;
  out.wet = wet / sum;
  return out;
}
// The squares in view that are not here, closest first.
export function absent(tiles: Map<string, Tile>, x: number, y: number, far: number): Point[] {
  const out: [d: number, at: Point][] = [];
  for (let i = Math.floor((x - far) / S); i <= Math.floor((x + far) / S); i++)
    for (let j = Math.floor((y - far) / S); j <= Math.floor((y + far) / S); j++) {
      const d = Math.hypot(Math.max(i * S - x, 0, x - i * S - S), Math.max(j * S - y, 0, y - j * S - S));
      if (d < far && !tiles.get(key(i, j))?.g) out.push([d, [i, j]]);
    }
  return out.sort((a, b) => a[0] - b[0]).map((a) => a[1]);
}
// The points and triangles of one piece, the same for all of them: wide cells in the middle, a strip around them that gets as fine as the edge
// of a square, and a hem that hangs down under the squares beside it. First come the points of the rim, against the clock, then those in the
// middle, then those of the hem in the order of the rim. skin: how many numbers of `index` are not of the hem.
export function pattern() {
  const at: Point[] = [],
    index: number[] = [],
    side = S / FINE,
    rim = side * 4,
    wide = S / CELL - 2, // cells along a side of the middle part
    row = wide + 1;
  // The n-th point around a square that begins `off` metres inside the piece, with so many steps to a side.
  const around = (n: number, per: number, off: number): Point => {
    const a = off + ((n % per) * (S - 2 * off)) / per,
      s = Math.floor(n / per) % 4;
    if (s === 0) return [a, off];
    if (s === 1) return [S - off, a];
    return s === 2 ? [S - a, S - off] : [off, S - a];
  };
  for (let n = 0; n < rim; n++) at.push(around(n, side, 0));
  for (let b = 1; b <= row; b++) for (let a = 1; a <= row; a++) at.push([a * CELL, b * CELL]);
  for (let n = 0; n < rim; n++) at.push(around(n, side, -INTO));
  for (let b = 0; b < wide; b++)
    for (let a = 0; a < wide; a++) {
      const o = rim + b * row + a;
      index.push(o, o + 1, o + row + 1, o, o + row + 1, o + row);
    }
  // The strip, like a zip: whichever side has its next point first goes on.
  const inner = (n: number) => {
    const [x, y] = around(n, wide, CELL);
    return rim + (y / CELL - 1) * row + x / CELL - 1;
  };
  for (let s = 0; s < 4; s++)
    for (let a = 0, b = 0; a < side || b < wide;) {
      const o = s * side + a,
        m = s * wide + b;
      if (b === wide || (a < side && (a + 1) / side <= (b + 1) / wide)) {
        index.push(o, (o + 1) % rim, inner(m));
        a++;
      } else {
        index.push(inner(m + 1), inner(m), o % rim);
        b++;
      }
    }
  const skin = index.length,
    hem = rim + row * row;
  for (let n = 0; n < rim; n++) {
    const m = (n + 1) % rim;
    index.push(n, hem + n, hem + m, n, hem + m, m);
  }
  return { at, index, rim, hem, skin };
}
const P = pattern(),
  POINTS = P.at.length;
// One colour everywhere, for the water: where and how it moves, the material works out by itself.
const one = (...rgba: number[]) => {
  const t = new T.DataTexture(new Uint8Array(rgba), 1, 1);
  t.needsUpdate = true;
  return t;
};
// Plain land. Where more is to come, thin lines lie on it, as on a plan that is not drawn yet.
function drawn() {
  const m = new T.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float soon;varying float vSoon;varying vec2 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoon=soon;vP=position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSoon;varying vec2 vP;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{vec2 q=vP/32.,w=fwidth(q),l=abs(fract(q-.5)-.5)/w;float line=(1.-min(min(l.x,l.y),1.))*(1.-smoothstep(.1,.45,max(w.x,w.y)));
diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*1.5+.03,line*.55*vSoon);}`,
      );
  };
  return m;
}
// One missing square.
interface Slot {
  i: number;
  j: number;
  used: boolean;
  laid: boolean;
  soon: boolean; // on the list, so it is still to come
  due: 0 | 1 | 2; // has to be laid again: 2 first
  wet: boolean;
}
export function horizon(scene: T.Scene, tiles: Map<string, Tile>) {
  const attribute = (n: number) =>
      new T.BufferAttribute(new Float32Array(MOST * POINTS * n), n).setUsage(T.DynamicDrawUsage),
    [position, normal, colour, soon] = [attribute(3), attribute(3), attribute(3), attribute(1)],
    changing = [position, normal, colour, soon],
    // The triangles of the land come first, then those of the water, which has a material of its own.
    index = new T.BufferAttribute(new Uint16Array(MOST * P.index.length), 1).setUsage(T.DynamicDrawUsage),
    geometry = new T.BufferGeometry(),
    dry = { start: 0, count: 0, materialIndex: 0 },
    wet = { start: 0, count: 0, materialIndex: 1 },
    mesh = new T.Mesh(geometry, [drawn(), ground(one(90, 110, 80, 255), one(255, 0, 0, 255))]),
    canvas = document.createElement('canvas'),
    looks = new WeakMap<Tile, Look>(),
    slots = Array.from({ length: MOST }, (): Slot => ({
      i: 0,
      j: 0,
      used: false,
      laid: false,
      soon: false,
      due: 0,
      wet: false,
    })),
    isWet = new Uint8Array(MOST * POINTS),
    land: Land = { h: 0, c: [0, 0, 0], wet: 0 };
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('color', colour);
  geometry.setAttribute('soon', soon);
  geometry.setAttribute('uv', new T.BufferAttribute(new Float32Array(MOST * POINTS * 2), 2));
  geometry.setIndex(index);
  geometry.groups.push(dry, wet);
  canvas.width = canvas.height = PIXELS;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  mesh.frustumCulled = false;
  mesh.renderOrder = -2.5;
  mesh.visible = false;
  mesh.name = 'plain land';
  scene.add(mesh);
  let edge: Look[] = [],
    when = -Infinity,
    stands = NaN, // which squares stand, as one number
    unread = false;
  const lookOf = (t: Tile, H: Float32Array) => {
    const l = looks.get(t) ?? { t, H, colours: null };
    looks.set(t, l);
    if (!l.read) unread = true;
    return l;
  };
  // Only squares on the edge say how it goes on. Far from all of them, as after a jump to another town, the last ones do until new ones come.
  const edges = () => {
    const out: Look[] = [];
    for (const t of tiles.values()) {
      if (!t.g || !t.H) continue;
      let open = false;
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) open ||= !tiles.get(key(t.i + a, t.j + b))?.g;
      if (open) out.push(lookOf(t, t.H));
    }
    return out.length ? out : edge;
  };
  const lay = (n: number) => {
    const s = slots[n],
      from = n * POINTS,
      xyz = position.array,
      rgb = colour.array,
      up = normal.array,
      x0 = s.i * S,
      y0 = s.j * S;
    s.wet = false;
    for (let p = 0; p < P.hem; p++) {
      const [u, v] = P.at[p],
        at = (from + p) * 3;
      goOn(edge, x0 + u, y0 + v, land);
      xyz[at] = x0 + u;
      xyz[at + 1] = land.h;
      xyz[at + 2] = -y0 - v;
      for (let c = 0; c < 3; c++) {
        rgb[at + c] = land.c[c];
        up[at + c] = 0;
      }
      isWet[from + p] = land.wet > 0.5 ? 1 : 0;
      if (land.wet > 0.5) s.wet = true;
    }
    for (let q = 0; q < P.skin; q += 3) {
      const a = (from + P.index[q]) * 3,
        b = (from + P.index[q + 1]) * 3,
        c = (from + P.index[q + 2]) * 3,
        ux = xyz[b] - xyz[a],
        uy = xyz[b + 1] - xyz[a + 1],
        uz = xyz[b + 2] - xyz[a + 2],
        vx = xyz[c] - xyz[a],
        vy = xyz[c + 1] - xyz[a + 1],
        vz = xyz[c + 2] - xyz[a + 2],
        nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      for (let k = 0; k < 3; k++) {
        const at = (from + P.index[q + k]) * 3;
        up[at] += nx;
        up[at + 1] += ny;
        up[at + 2] += nz;
      }
    }
    for (let p = 0; p < P.hem; p++) {
      const at = (from + p) * 3,
        l = Math.sqrt(up[at] * up[at] + up[at + 1] * up[at + 1] + up[at + 2] * up[at + 2]) || 1;
      for (let c = 0; c < 3; c++) up[at + c] /= l;
    }
    for (let p = 0; p < P.rim; p++) {
      const [u, v] = P.at[P.hem + p],
        at = (from + P.hem + p) * 3,
        of = (from + p) * 3;
      xyz[at] = x0 + u;
      xyz[at + 1] = xyz[of + 1] - UNDER;
      xyz[at + 2] = -y0 - v;
      for (let c = 0; c < 3; c++) {
        rgb[at + c] = rgb[of + c];
        up[at + c] = up[of + c];
      }
      isWet[from + P.hem + p] = isWet[from + p];
    }
    soon.array.fill(s.soon ? 1 : 0, from, from + POINTS);
    for (const a of changing) {
      a.addUpdateRange(from * a.itemSize, POINTS * a.itemSize);
      a.needsUpdate = true;
    }
    s.laid = true;
    s.due = 0;
  };
  // Which triangles are drawn: those of the squares that are missing now.
  const list = () => {
    const to = index.array;
    let n = 0;
    for (const kind of [0, 1]) {
      const start = n;
      for (let k = 0; k < MOST; k++) {
        const s = slots[k],
          from = k * POINTS;
        if (!s.used || !s.laid || (kind && !s.wet)) continue;
        for (let q = 0; q < P.index.length; q += 3) {
          const a = from + P.index[q],
            b = from + P.index[q + 1],
            c = from + P.index[q + 2];
          if ((isWet[a] & isWet[b] & isWet[c]) !== kind) continue;
          to[n++] = a;
          to[n++] = b;
          to[n++] = c;
        }
      }
      const group = kind ? wet : dry;
      group.start = start;
      group.count = n - start;
    }
    index.clearUpdateRanges();
    index.addUpdateRange(0, n);
    index.needsUpdate = true;
    mesh.visible = n > 0;
  };
  // Takes away the pieces whose square has come. Whether there were any.
  const clear = () => {
    let any = false;
    for (const s of slots)
      if (s.used && tiles.get(key(s.i, s.j))?.g) {
        s.used = s.laid = false;
        any = true;
      }
    return any;
  };
  // Looks which squares are missing now, and gives each a piece.
  const find = (me: Pick<Rider, 'x' | 'y' | 'z'>) => {
    const missing = absent(tiles, me.x, me.y, VIEW + reach(me.z) + MOVE).slice(0, MOST),
      left = new Set(missing.map(([i, j]) => key(i, j)));
    let any = false;
    for (const s of slots) {
      if (!s.used || left.delete(key(s.i, s.j))) continue;
      s.used = s.laid = false;
      any = true;
    }
    for (const [i, j] of missing) {
      if (!left.has(key(i, j))) continue;
      const s = slots.find((s) => !s.used);
      if (s) Object.assign(s, { i, j, used: true, laid: false, due: 2 });
    }
    for (const s of slots) {
      if (!s.used) continue;
      const yes = coming(key(s.i, s.j));
      if (yes !== s.soon) s.due = 2;
      s.soon = yes;
    }
    return any;
  };
  const sum = () => {
    let n = 0;
    for (const t of tiles.values()) if (t.g) n += 1 + ((t.i * 73856093) ^ (t.j * 19349663));
    return n;
  };
  // Another square stands, or one is gone: what lies near it goes on in another way now, and the rest a little.
  const mark = (before: Look[]) => {
    const was = new Set(before.map((l) => l.t)),
      changed = edge.filter((l) => !was.has(l.t)).concat(before.filter((l) => !tiles.get(key(l.t.i, l.t.j))?.g));
    for (const s of slots) {
      if (!s.used) continue;
      const near = changed.some(({ t }) => Math.max(Math.abs(t.i - s.i), Math.abs(t.j - s.j)) < 3);
      s.due = near || s.due === 2 ? 2 : 1;
    }
  };
  // The piece that is to be laid next: one that is not there yet, then the closest.
  const next = (me: Pick<Rider, 'x' | 'y'>, most: 1 | 2) => {
    let best = -1,
      least = Infinity;
    for (let n = 0; n < MOST; n++) {
      const s = slots[n];
      if (!s.used || s.due < most) continue;
      const x = s.i * S + S / 2 - me.x,
        y = s.j * S + S / 2 - me.y,
        d = Math.sqrt(x * x + y * y) + (s.laid ? 1e5 : 0);
      if (d < least) {
        least = d;
        best = n;
      }
    }
    return best;
  };
  const work = (me: Pick<Rider, 'x' | 'y'>) => {
    if (!edge.length) return false;
    const end = performance.now() + BUDGET;
    let any = false;
    if (unread) {
      for (const l of edge) {
        if (l.read) continue;
        l.read = true;
        l.colours = g && colours(l.t, g);
        if (performance.now() > end) return false;
      }
      unread = false;
    }
    do {
      const n = next(me, 2);
      if (n < 0) break;
      lay(n);
      any = true;
    } while (performance.now() < end);
    if (any) return true;
    const n = next(me, 1);
    if (n >= 0) lay(n);
    return n >= 0;
  };
  const update = (me: Pick<Rider, 'x' | 'y' | 'z'>) => {
    let any = false;
    const t = performance.now(),
      now = sum();
    if (now !== stands) {
      stands = now;
      any = clear();
      const before = edge;
      edge = edges();
      mark(before);
      when = -Infinity;
    }
    if (t - when > WAIT) {
      when = t;
      any = find(me) || any;
    }
    if (work(me)) any = true;
    if (any) list();
  };
  const slotAt = (x: number, y: number) => {
    const i = Math.floor(x / S),
      j = Math.floor(y / S);
    for (let n = 0; n < MOST; n++) if (slots[n].laid && slots[n].i === i && slots[n].j === j) return n;
    return -1;
  };
  // How high it is at a spot, just as it is drawn. null where it is not.
  plain.height = (x, y) => {
    const n = slotAt(x, y);
    if (n < 0) return null;
    const u = x - slots[n].i * S,
      v = y - slots[n].j * S,
      high = position.array,
      from = n * POINTS;
    for (let q = 0; q < P.skin; q += 3) {
      const a = P.index[q],
        b = P.index[q + 1],
        c = P.index[q + 2],
        [ax, ay] = P.at[a],
        [bx, by] = P.at[b],
        [cx, cy] = P.at[c],
        all = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax),
        fb = ((u - ax) * (cy - ay) - (v - ay) * (cx - ax)) / all,
        fc = ((bx - ax) * (v - ay) - (by - ay) * (u - ax)) / all;
      if (fb < -1e-6 || fc < -1e-6 || fb + fc > 1 + 1e-6) continue;
      const h = high[(from + a) * 3 + 1];
      return h + fb * (high[(from + b) * 3 + 1] - h) + fc * (high[(from + c) * 3 + 1] - h);
    }
    return null;
  };
  return update;
}
