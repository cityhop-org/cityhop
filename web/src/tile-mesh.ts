// Turns one tile's shape into meshes: ground, roads, buildings, trees, pins. The heavy work is done in tile-shape.ts, in a worker.
import type { Square } from './formats.ts';
import type { Packed, Shape } from './tile-shape.ts';
import type { Ground, Item, Place, Point, Tile } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { ground, mRoad, mBuild, mLine, mPool } from './materials.ts';
import { county } from './town.ts';
import { onlyOnChip } from './chip.ts';
import { isDry } from './buildings/region.ts';
import { signs } from './buildings/signs.ts';
import { trees } from './buildings/trees.ts';
import { soldFloors } from './sold.ts';
import { soldHomes } from './sold-homes.ts';
import { coarse, JETS, mask } from './water.ts';
import { walkwaysOf } from './sidewalks.ts';
import { S, hgt, un, plans, shape, unpack } from './tile-shape.ts';
export { S, hgt };
export function label(n: string, color = '#b3235a') {
  const c = document.createElement('canvas'),
    g = c.getContext('2d');
  if (!g) throw Error('This browser cannot draw a label');
  g.font = '600 30px system-ui';
  c.width = Math.min(520, g.measureText(n).width + 32);
  c.height = 52;
  g.font = '600 30px system-ui';
  g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(0, 0, c.width, 52, 12);
  g.fill();
  g.fillStyle = color;
  g.fillText(n, 16, 37, c.width - 32);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  const s = new T.Sprite(new T.SpriteMaterial({ map: t }));
  s.scale.set((c.width / c.height) * 2.4, 2.4, 1);
  return s;
}
// Two swinging leaves between brick posts. Look is a guess; position comes from overrides.json.
function gate(w: number) {
  const G = new T.Group(),
    iron = new T.MeshLambertMaterial({ color: '#17191b' }),
    brick = new T.MeshLambertMaterial({ color: '#8a5442' }),
    cap = new T.MeshLambertMaterial({ color: '#d8d2c4' }),
    box = (p: T.Group, m: T.Material, x: number, y: number, a: number, b: number, c: number) => {
      const o = new T.Mesh(new T.BoxGeometry(a, b, c), m);
      o.position.set(x, y, 0);
      p.add(o);
    };
  const leaves = [-1, 1].map((s): [T.Group, number] => {
    box(G, brick, s * (w / 2 + 0.35), 1.1, 0.7, 2.6, 0.7);
    box(G, cap, s * (w / 2 + 0.35), 2.45, 0.9, 0.14, 0.9);
    const L = new T.Group();
    L.position.x = (s * w) / 2;
    for (const y of [0.35, 1.75]) box(L, iron, (-s * w) / 4, y, w / 2 - 0.1, 0.07, 0.06);
    for (let i = 0; i <= 16; i++)
      box(
        L,
        iron,
        -s * (0.1 + (i * (w / 2 - 0.2)) / 16),
        1.05,
        0.035,
        1.7 + 0.25 * Math.sin(((i / 16) * Math.PI) / 2),
        0.035,
      );
    G.add(L);
    return [L, s];
  });
  return { group: G, leaves };
}
const thousands = (k: number) => '$' + (k >= 1000 ? (k / 1000).toFixed(2) + 'M' : `${k}K`);
// What is for sale by the tax records and what is on the map, each with a height for its label: higher over a sign of the same name.
function placesOf(t: Tile, o: Square, names: Shape['signs'], height: Ground): Place[] {
  return (o.v || [])
    .map(([x, y, k, year, beds, units, address]): Place => ({
      x: t.i * S + x,
      y: t.j * S + y,
      z: height(x, y) + 9,
      name: [thousands(k), units > 1 ? `${units} units` : beds && `${beds} bed`, year].filter(Boolean).join(', '),
      type: 'home',
      address,
    }))
    .concat(
      o.p.map(([x, y, name, cat]) => ({
        x: t.i * S + x,
        y: t.j * S + y,
        z: height(x, y) + (names.some((q) => q.name === name) ? 8 : 10),
        name,
        cat,
      })),
    );
}
function gatesOf(o: Square, height: Ground) {
  return (o.g || [])
    .filter((p) => p[0] === 'gate')
    .map(([, x, y, a, w]) => {
      const made = gate(w),
        s = made.group;
      s.position.set(x, height(x, y) + 0.1, -y);
      s.rotation.y = -a;
      return made;
    });
}
const jetsIn = (o: Square) => o.water?.flatMap(([kind, ...rings]) => (kind === JETS ? rings.flat() : []));
const dryIn = (o: Square) => {
  if (!isDry(o.county ?? county)) return 0;
  return o.photo ? 2 : 1;
};
// d: the square's shape when a worker has made it. tex: the picture of the ground.
export function build(
  t: Tile,
  o: Square,
  tex: T.Texture,
  made: Shape | null = null,
  wet = o.water ? mask(o.water) : null,
) {
  const d = made ?? shape(o, wet?.spots),
    H = d.H;
  const g = (t.g = new T.Group()),
    // keep: what of its shape is read or written later, see chip.ts.
    add = (p: Packed | null, m: T.Material, order = 0, name = '', keep: string[] = []) => {
      if (!p) return null;
      const q = new T.Mesh(unpack(p), m);
      onlyOnChip(q.geometry, keep);
      q.renderOrder = order;
      q.name = name;
      g.add(q);
      return q;
    },
    height = (x: number, y: number) => hgt({ H }, x, y);
  t.H = H;
  t.sea = d.sea;
  t.wet = coarse(wet);
  t.jets = jetsIn(o);
  add(d.ground, ground(tex, wet?.texture, dryIn(o)), -2); // ground first, then roads, then everything else
  t.far = add(d.far, mBuild, 0, '', ['index']); // detail.ts blanks buildings in it
  add(d.cover, mBuild, 0, 'mapped cover');
  const items: Item[] = (t.items = []);
  for (let i = 0, a = d.items; i < a.length; i += 6)
    items.push({ n: a[i], x: a[i + 1], y: a[i + 2], reach: a[i + 3], start: a[i + 4], count: a[i + 5], mesh: null });
  t.close = 0;
  let drawing: ReturnType<typeof plans> | null = null;
  t.design = (n) => (drawing ??= plans({ H }, o)).plan(n);
  const sign = (t.signs = signs(d.signs));
  if (sign) g.add(sign);
  add(d.pool, mPool);
  const outlines = (t.outlines = o.b.map((b) => (b[1] === 2 ? null : un(b[3]))));
  t.roads = o.r.filter((r) => r[2] !== 1 && o.names[r[1]]).map(([, n, , d]): [string, Point[]] => [o.names[n], un(d)]);
  t.walkways = walkwaysOf(o);
  t.moved = d.moved;
  t.entries = o.b;
  t.looks = o.c;
  if (o.s) soldFloors(t, o, outlines, height);
  t.doors = d.doors;
  t.taxed = o.v || [];
  t.years = o.y;
  t.walls = o.w;
  t.cells = o.t;
  if (o.homes) {
    const lit = soldHomes(t, o.homes, o.b, outlines, height);
    if (lit) g.add(lit);
  }
  // Existing tiles encode OSM footway and path at 1.8 and 1.5 m, cycleway at 2.5 m.
  t.walks = o.r.filter(([w, , kind]) => kind === 1 && (w === 18 || w === 15)).map((r) => un(r[3]));
  t.lines = o.r.filter((r) => r[2] === 0).map(([w, , , d]): [Point[], boolean] => [un(d), w >= 100]);
  add(d.stalls, mLine);
  add(d.road, mRoad, -1, '', ['position']); // for deck.ts and the X-ray view
  t.planted = d.planted;
  t.trees = trees(d.trees);
  t.flown = o.scan?.flown;
  g.add(t.trees.group);
  t.places = placesOf(t, o, d.signs, height);
  t.gates = gatesOf(o, height);
  for (const q of t.gates) g.add(q.group);
  g.position.set(t.i * S, 0, -t.j * S);
  return g;
}
