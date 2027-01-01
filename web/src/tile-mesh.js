// Turns one tile's shape into meshes: ground, roads, buildings, trees, pins. The heavy work is done in tile-shape.js, in a worker.
import * as T from '../vendor/three.module.min.js';
import { ground, mRoad, mBuild, mLine, mPool } from './materials.js';
import { signs } from './buildings/signs.js';
import { trees } from './buildings/trees.js';
import { soldFloors } from './sold.js';
import { soldHomes } from './sold-homes.js';
import { mask } from './water.js';
import { S, hgt, un, plans, shape, unpack } from './tile-shape.js';
export { S, hgt };
export function label(n, color = '#b3235a') {
  const c = document.createElement('canvas'),
    g = c.getContext('2d');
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
function gate(w) {
  const G = new T.Group(),
    iron = new T.MeshLambertMaterial({ color: '#17191b' }),
    brick = new T.MeshLambertMaterial({ color: '#8a5442' }),
    cap = new T.MeshLambertMaterial({ color: '#d8d2c4' }),
    box = (p, m, x, y, a, b, c) => {
      const o = new T.Mesh(new T.BoxGeometry(a, b, c), m);
      o.position.set(x, y, 0);
      p.add(o);
    };
  G.userData.leaves = [-1, 1].map((s) => {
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
  return G;
}
// d: the square's shape when a worker has made it. tex: the picture of the ground.
export function build(t, o, tex, d = null, wet = o.water ? mask(o.water) : null) {
  d ??= shape(o, wet?.spots);
  const g = (t.g = new T.Group()),
    add = (p, m, order = 0) => {
      if (!p) return null;
      const q = new T.Mesh(unpack(p), m);
      q.renderOrder = order;
      g.add(q);
      return q;
    },
    height = (x, y) => hgt(t, x, y);
  t.H = d.H;
  t.sea = d.sea;
  add(d.ground, ground(tex, wet?.texture), -2); // ground first, then roads, then everything else
  t.far = add(d.far, mBuild);
  t.items = [];
  for (let i = 0, a = d.items; i < a.length; i += 6)
    t.items.push({ n: a[i], x: a[i + 1], y: a[i + 2], reach: a[i + 3], start: a[i + 4], count: a[i + 5], mesh: null });
  t.close = 0;
  let drawing = null;
  t.design = (n) => (drawing ??= plans(t, o)).plan(n);
  const names = d.signs,
    sign = signs(names);
  if (sign) g.add(sign);
  add(d.pool, mPool);
  const outlines = (t.outlines = o.b.map((b) => (b[1] === 2 ? null : un(b[3]))));
  if (o.s) {
    const lit = soldFloors(t, o, outlines, height);
    if (lit) g.add(lit);
  }
  t.entries = o.b;
  t.doors = d.doors;
  t.taxed = o.v || [];
  t.years = o.y;
  if (o.homes) {
    const lit = soldHomes(t, o.homes, o.b, outlines, height);
    if (lit) g.add(lit);
  }
  // Existing tiles encode OSM footway and path at 1.8 and 1.5 m, cycleway at 2.5 m.
  t.walks = o.r.filter(([w, , kind]) => kind === 1 && (w === 18 || w === 15)).map((r) => un(r[3]));
  t.lines = o.r.filter((r) => r[2] === 0).map(([w, , , d]) => [un(d), w >= 100]);
  t.roads = o.r.filter((r) => r[2] !== 1 && o.names[r[1]]).map(([, n, , d]) => [o.names[n], un(d)]);
  add(d.stalls, mLine);
  add(d.road, mRoad, -1);
  t.planted = d.planted;
  t.trees = trees(d.trees);
  g.add(t.trees.group);
  t.places = (o.v || [])
    .map(([x, y, k, year, beds, units, address]) => ({
      x: t.i * S + x,
      y: t.j * S + y,
      z: hgt(t, x, y) + 9,
      name: `$${k >= 1000 ? (k / 1000).toFixed(2) + 'M' : k + 'K'}${units > 1 ? `, ${units} units` : beds ? `, ${beds} bed` : ''}${year ? `, ${year}` : ''}`,
      type: 'home',
      address,
    }))
    .concat(
      o.p.map(([x, y, name, cat]) => ({
        x: t.i * S + x,
        y: t.j * S + y,
        z: hgt(t, x, y) + (names.some((q) => q.name === name) ? 8 : 10),
        name,
        cat,
      })),
    );
  t.gates = (o.g || [])
    .filter((p) => p[0] === 'gate')
    .map(([, x, y, a, w]) => {
      const s = gate(w);
      s.position.set(x, hgt(t, x, y) + 0.1, -y);
      s.rotation.y = -a;
      g.add(s);
      return s;
    });
  g.position.set(t.i * S, 0, -t.j * S);
  return g;
}
