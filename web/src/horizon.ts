// The land where no square is: one that is still to come, that did not come, or beyond the last one of the map. Without it the ground would
// end in a sharp edge with sky behind. It goes on from the squares around as they end, in their height and their colour, plainly, until the
// haze takes it. Next to water it is water. Nobody can ride on it: see advance() in rider.ts. Loaded after the first picture.
import type { Point, Rider, Tile } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { VIEW, groundOf, reach } from './world.ts';
import { S, hgt } from './tile-mesh.ts';
import { ground } from './materials.ts';
const CELL = 64, // metres between the points it is made of
  N = S / CELL,
  // It also goes a little way under the squares around it, this far below them, so that no crack shows.
  UNDER = 2,
  PIXELS = 8,
  WET = 32, // spots along a side of t.wet, see water.ts
  WAIT = 600,
  MOVE = 200;
type Rgb = [r: number, g: number, b: number];
const LAND: Rgb = [0.15, 0.19, 0.06];
// What a square looks like along its edges: a few colours of its ground.
interface Look {
  t: Tile;
  H: Float32Array;
  colours: Rgb[] | null;
}
const key = (i: number, j: number) => `${i}_${j}`;
const linear = new T.Color();
// The picture of the ground, made small. Pictures from a file lie upside down, those painted here do not.
function colours(t: Tile, g: CanvasRenderingContext2D): Rgb[] | null {
  const map = groundOf(t)?.material.map,
    image: unknown = map?.image,
    bitmap = image instanceof ImageBitmap;
  if (!bitmap && !(image instanceof HTMLCanvasElement)) return null;
  g.drawImage(image, 0, 0, PIXELS, PIXELS);
  const { data } = g.getImageData(0, 0, PIXELS, PIXELS);
  return Array.from({ length: PIXELS * PIXELS }, (_, n): Rgb => {
    const row = Math.floor(n / PIXELS),
      at = ((bitmap ? row : PIXELS - 1 - row) * PIXELS + (n % PIXELS)) * 4;
    linear.setRGB(data[at] / 255, data[at + 1] / 255, data[at + 2] / 255, T.SRGBColorSpace);
    return [linear.r, linear.g, linear.b];
  });
}
const spot = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor((v / S) * n)));
// How high and of which colour the land is at a point, and how much of it is water, going by the squares around it: the closer one is, the more it counts.
export function goOn(list: Look[], x: number, y: number): { h: number; c: Rgb; wet: number } {
  let sum = 0,
    high = 0,
    wet = 0;
  const c: Rgb = [0, 0, 0];
  for (const { t, H, colours: own } of list) {
    const u = Math.max(0, Math.min(S, x - t.i * S)),
      v = Math.max(0, Math.min(S, y - t.j * S)),
      d = Math.hypot(t.i * S + u - x, t.j * S + v - y),
      w = 1 / (d * d * d + 0.01),
      shade = own?.[spot(v, PIXELS) * PIXELS + spot(u, PIXELS)] ?? LAND;
    sum += w;
    high += w * hgt({ H }, u, v);
    if (t.wet?.[spot(v, WET) * WET + spot(u, WET)] === 1) wet += w;
    for (let n = 0; n < 3; n++) c[n] += w * shade[n];
  }
  return { h: high / sum, c: [c[0] / sum, c[1] / sum, c[2] / sum], wet: wet / sum };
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
const ALONG = N + 3, // points along one side of a piece, with one more on either side
  CORNERS = ALONG * ALONG,
  CORNER = [0, 1, ALONG, ALONG + 1, ALONG, 1]; // of a cell, as two triangles
// One colour everywhere, for the water: where and how it moves, the material works out by itself.
const one = (...rgba: number[]) => {
  const t = new T.DataTexture(new Uint8Array(rgba), 1, 1);
  t.needsUpdate = true;
  return t;
};
export function horizon(scene: T.Scene, tiles: Map<string, Tile>) {
  const geometry = new T.BufferGeometry(),
    mesh = new T.Mesh(geometry, [
      new T.MeshLambertMaterial({ vertexColors: true }),
      ground(one(90, 110, 80, 255), one(255, 0, 0, 255)),
    ]),
    canvas = document.createElement('canvas'),
    looks = new WeakMap<Tile, Look>();
  canvas.width = canvas.height = PIXELS;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  mesh.frustumCulled = false;
  mesh.renderOrder = -2.5;
  mesh.visible = false;
  scene.add(mesh);
  let pieces: Point[] = [],
    owners: number[] = [], // whose each cell is, as a place in pieces
    gone = new Set<string>(),
    when = -Infinity,
    px = Infinity,
    py = Infinity,
    pz = 0,
    was = '';
  const lookOf = (t: Tile, H: Float32Array) => {
    const known = looks.get(t);
    if (known) return known;
    const l: Look = { t, H, colours: g && colours(t, g) };
    looks.set(t, l);
    return l;
  };
  // Only squares on the edge say how it goes on.
  const edge = () => {
    const out: Look[] = [];
    for (const t of tiles.values()) {
      if (!t.g || !t.H) continue;
      const open = [-1, 0, 1].some((a) => [-1, 0, 1].some((b) => !tiles.get(key(t.i + a, t.j + b))?.g));
      if (open) out.push(lookOf(t, t.H));
    }
    return out;
  };
  const lay = () => {
    const list = edge(),
      n = list.length ? pieces.length : 0,
      position = new Float32Array(n * CORNERS * 3),
      colour = new Float32Array(n * CORNERS * 3),
      up = new Float32Array(n * CORNERS * 2),
      water = new Uint8Array(n * CORNERS);
    pieces.slice(0, n).forEach(([i, j], k) => {
      const from = k * CORNERS;
      for (let b = 0; b < ALONG; b++)
        for (let a = 0; a < ALONG; a++) {
          const x = i * S + (a - 1) * CELL,
            y = j * S + (b - 1) * CELL,
            at = from + b * ALONG + a,
            { h, c, wet } = goOn(list, x, y),
            rim = a === 0 || b === 0 || a === ALONG - 1 || b === ALONG - 1;
          position.set([x, rim ? h - UNDER : h, -y], at * 3);
          colour.set(c, at * 3);
          water[at] = wet > 0.5 ? 1 : 0;
        }
    });
    // The land first, then the water, which has a material of its own.
    const cells: [land: number[], water: number[]] = [[], []],
      index: number[] = [];
    for (let at = 0; at < n * CORNERS; at++)
      if (at % ALONG < ALONG - 1 && at % CORNERS < CORNERS - ALONG) cells[water[at] & water[at + ALONG + 1]].push(at);
    for (const at of cells.flat()) for (const c of CORNER) index.push(at + c);
    owners = cells.flat().map((at) => Math.floor(at / CORNERS));
    // Off the graphics chip with the old numbers first: those that are replaced below would stay there.
    geometry.dispose();
    geometry.clearGroups();
    cells.forEach((list, m) => {
      if (list.length) geometry.addGroup(m ? cells[0].length * 6 : 0, list.length * 6, m);
    });
    geometry.setAttribute('uv', new T.BufferAttribute(up, 2));
    geometry.setAttribute('position', new T.BufferAttribute(position, 3));
    geometry.setAttribute('color', new T.BufferAttribute(colour, 3));
    geometry.setIndex(new T.BufferAttribute(new Uint32Array(index), 1));
    geometry.computeVertexNormals();
    mesh.visible = n > 0;
    gone = new Set();
  };
  // Takes away the pieces whose square has come.
  const clear = () => {
    const { index } = geometry;
    if (!index) return;
    pieces.forEach(([i, j], k) => {
      const q = key(i, j);
      if (gone.has(q) || !tiles.get(q)?.g) return;
      gone.add(q);
      owners.forEach((o, n) => {
        if (o === k) for (let f = n * 6; f < n * 6 + 6; f++) index.setX(f, 0);
      });
      index.needsUpdate = true;
    });
  };
  const update = (me: Pick<Rider, 'x' | 'y' | 'z'>) => {
    clear();
    const t = performance.now();
    if (t - when < WAIT) return;
    when = t;
    const now = absent(tiles, me.x, me.y, VIEW + reach(me.z) + MOVE),
      names = now.map((p) => p.join('_')).sort(),
      name = `${names.join()} ${tiles.size}`;
    if (name === was && Math.hypot(me.x - px, me.y - py) < MOVE && Math.abs(me.z - pz) < MOVE) return;
    was = name;
    px = me.x;
    py = me.y;
    pz = me.z;
    pieces = now;
    lay();
  };
  // Whether this land is at a spot.
  update.at = (x: number, y: number) =>
    mesh.visible && pieces.some(([i, j]) => i === Math.floor(x / S) && j === Math.floor(y / S));
  return update;
}
