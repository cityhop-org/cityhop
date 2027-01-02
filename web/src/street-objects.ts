// Street lights, poles, signals, bins, hydrants and signs near the rider, from pipeline/mapillary.py. One model for each kind, drawn many
// times, and only close by. Loaded a while after the ride began, so it never holds up the first picture. Most places have no such file.
import * as T from '../vendor/three.module.min.js';
import { at } from './world.ts';
import { on, onSource } from './sources.ts';
import type { Point, Rider, Vec3 } from './types.ts';
// The part of an ObjectsFile that is drawn. Most squares have none.
export interface Objects {
  types: string[];
  squares: Record<string, number[][] | undefined>;
}
// Where one stands, its heading in degrees, and how far away it is.
type Thing = [x: number, y: number, heading: number, away?: number];
type Near = Record<string, [x: number, y: number, heading: number, away: number][] | undefined>;
// A line from the eye, and what it meets: see pointedAt().
export interface Ray {
  from: Vec3;
  way: Vec3;
}
export interface Pointed {
  type: string;
  x: number;
  y: number;
  far: number;
}
const S = 512,
  MOST = 120,
  STEP = 12;
export const REACH: Record<string, number | undefined> = { light: 330, pole: 330, signal: 250 },
  NEAR = 130,
  HIGH = 180; // metres, and the height from which none is drawn
// Signs share one picture of 4 x 4 cells. The first is plain white: everything that is not a sign takes its colour from the model.
const CELLS = ['plain', 'stop', 'yield', 'no entry'];
for (let v = 15; v < 70; v += 5) CELLS.push(`speed ${v}`);
function picture() {
  const N = 128,
    c = document.createElement('canvas');
  c.width = c.height = N * 4;
  const g = c.getContext('2d');
  if (!g) throw Error('No canvas to draw signs on');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, N * 4, N * 4);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const text = (t: string, y: number, size: number, col: string) => {
    g.fillStyle = col;
    g.font = `700 ${size}px Arial, Helvetica, sans-serif`;
    g.fillText(t, N / 2, y);
  };
  CELLS.forEach((k, n) => {
    if (!n) return;
    g.save();
    g.translate((n % 4) * N, Math.floor(n / 4) * N);
    if (k === 'stop') {
      g.fillStyle = '#b5121b';
      g.fillRect(0, 0, N, N);
      text('STOP', N / 2 + 3, 42, '#fff');
    } else if (k === 'yield') {
      g.fillStyle = '#b5121b';
      g.fillRect(0, 0, N, N);
      g.fillStyle = '#fff';
      g.beginPath();
      g.moveTo(30, 22);
      g.lineTo(98, 22);
      g.lineTo(64, 88);
      g.closePath();
      g.fill();
      text('YIELD', 37, 16, '#b5121b');
    } else if (k === 'no entry') {
      g.fillStyle = '#b5121b';
      g.fillRect(0, 0, N, N);
      g.fillStyle = '#fff';
      g.fillRect(18, N / 2 - 11, N - 36, 22);
    } else {
      g.fillStyle = '#111';
      g.fillRect(5, 5, N - 10, N - 10);
      g.fillStyle = '#fff';
      g.fillRect(9, 9, N - 18, N - 18);
      text('SPEED', 28, 21, '#111');
      text('LIMIT', 49, 21, '#111');
      text(k.slice(6), 91, 54, '#111');
    }
    g.restore();
  });
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
// x is right, y up, z back, in metres. The object's heading is away from us, the street is on the left.
class Model {
  declare p: number[];
  declare c: number[];
  declare u: number[];
  constructor() {
    this.p = [];
    this.c = [];
    this.u = [];
  }
  tri(
    c: string,
    a: Vec3,
    b: Vec3,
    d: Vec3,
    uv: Point[] = [
      [0.1, 0.9],
      [0.1, 0.9],
      [0.1, 0.9],
    ],
  ) {
    const k = new T.Color(c);
    for (const q of [a, b, d]) {
      this.p.push(...q);
      this.c.push(k.r, k.g, k.b);
    }
    for (const q of uv) this.u.push(...q);
    return this;
  }
  quad(c: string, a: Vec3, b: Vec3, d: Vec3, e: Vec3) {
    return this.tri(c, a, b, d).tri(c, a, d, e);
  }
  box(c: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    const q = ([x, y, z]: Vec3): Vec3 => [x ? x1 : x0, y ? y1 : y0, z ? z1 : z0],
      faces: [Vec3, Vec3, Vec3, Vec3][] = [
        [
          [0, 0, 1],
          [1, 0, 1],
          [1, 1, 1],
          [0, 1, 1],
        ],
        [
          [1, 0, 0],
          [0, 0, 0],
          [0, 1, 0],
          [1, 1, 0],
        ],
        [
          [0, 0, 0],
          [0, 0, 1],
          [0, 1, 1],
          [0, 1, 0],
        ],
        [
          [1, 0, 1],
          [1, 0, 0],
          [1, 1, 0],
          [1, 1, 1],
        ],
        [
          [0, 1, 1],
          [1, 1, 1],
          [1, 1, 0],
          [0, 1, 0],
        ],
        [
          [0, 0, 0],
          [1, 0, 0],
          [1, 0, 1],
          [0, 0, 1],
        ],
      ];
    for (const [a, b, d, e] of faces) this.quad(c, q(a), q(b), q(d), q(e));
    return this;
  }
  post(c: string, x: number, z: number, y0: number, y1: number, r0: number, r1 = r0, n = 8) {
    const P = (i: number, y: number, r: number): Vec3 => [
      x + Math.cos((i / n) * 6.2832) * r,
      y,
      z + Math.sin((i / n) * 6.2832) * r,
    ];
    for (let i = 0; i < n; i++) {
      this.quad(c, P(i + 1, y0, r0), P(i, y0, r0), P(i, y1, r1), P(i + 1, y1, r1));
      this.tri(c, P(i + 1, y1, r1), P(i, y1, r1), [x, y1, z]);
    }
    return this;
  }
  // A flat plate with its picture towards a driver who comes up from behind, and a grey back.
  plate(cell: string, shape: Point[], y: number, w: number, h: number) {
    const n = CELLS.indexOf(cell),
      uv = ([a, b]: Point): Point => [
        ((n % 4) + 0.5 + (a / 2) * 0.98) / 4,
        1 - (Math.floor(n / 4) + 0.5 - (b / 2) * 0.98) / 4,
      ],
      at = (q: Point, z: number): Vec3 => [(q[0] * w) / 2, y + (q[1] * h) / 2, z];
    for (let i = 1; i + 1 < shape.length; i++) {
      const a = shape[0],
        b = shape[i],
        d = shape[i + 1];
      this.tri('#ffffff', at(a, 0.08), at(b, 0.08), at(d, 0.08), [uv(a), uv(b), uv(d)]);
      this.tri('#8d9296', at(a, 0.06), at(d, 0.06), at(b, 0.06));
    }
    return this;
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2));
    g.computeVertexNormals();
    return g;
  }
}
const ring = (n: number, a = 0) =>
    Array.from({ length: n }, (_, i): Point => {
      const t = a + (i / n) * 6.2832;
      return [Math.cos(t), Math.sin(t)];
    }),
  SQUARE: Point[] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
const head = (m: Model, x: number, y: number, z = 0.16) => {
  m.box('#c99a22', x - 0.17, x + 0.17, y - 0.5, y + 0.5, z - 0.14, z + 0.14);
  ['#c8281e', '#4a3a12', '#123d20'].forEach((c, i) =>
    m.box(c, x - 0.1, x + 0.1, y + 0.22 - i * 0.31, y + 0.42 - i * 0.31, z + 0.14, z + 0.17),
  );
};
const sign = (cell: string, shape: Point[], w: number, h = w) =>
  new Model().post('#8d9296', 0, 0, 0, 2.2 + h / 2, 0.035).plate(cell, shape, 2.2 + h / 2 - 0.05, w, h);
export function model(type: string) {
  const m = new Model(),
    steel = '#7d858b';
  if (type === 'light')
    return m
      .post('#5f676c', 0, 0, 0, 0.5, 0.19, 0.16)
      .post(steel, 0, 0, 0.5, 8.6, 0.11, 0.07)
      .box(steel, -2.3, 0, 8.45, 8.55, -0.05, 0.05)
      .box('#5f676c', -3, -2.2, 8.38, 8.56, -0.16, 0.16)
      .box('#fff6dc', -2.95, -2.3, 8.35, 8.385, -0.12, 0.12);
  if (type === 'pole')
    return m
      .post('#6b5340', 0, 0, 0, 10.6, 0.17, 0.11)
      .box('#5b4635', -1.25, 1.25, 9.6, 9.75, -0.06, 0.06)
      .post('#c9cdd0', -1.1, 0, 9.75, 9.95, 0.05, 0.04, 6)
      .post('#c9cdd0', -0.55, 0, 9.75, 9.95, 0.05, 0.04, 6)
      .post('#c9cdd0', 1.1, 0, 9.75, 9.95, 0.05, 0.04, 6);
  if (type === 'can')
    return m
      .post('#8d9296', 0.36, 0.1, 7.7, 8.65, 0.2)
      .post('#a3a8ac', 0.36, 0.1, 8.65, 8.72, 0.22)
      .box('#5f6468', 0.1, 0.2, 8, 8.1, 0, 0.14)
      .box('#5f6468', 0.1, 0.2, 8.4, 8.5, 0, 0.14); // a transformer: only some poles have one
  if (type === 'signal') {
    m.post('#5f676c', 0, 0, 0, 0.35, 0.2, 0.16)
      .post(steel, 0, 0, 0.35, 6.1, 0.1, 0.08)
      .box(steel, -4.4, 0, 5.75, 5.86, -0.05, 0.05);
    head(m, -4.1, 5.35);
    head(m, 0, 3.2, 0.28);
    return m;
  }
  if (type === 'bin') {
    m.post('#2f5140', 0, 0, 0.06, 0.9, 0.27, 0.34, 10)
      .post('#22392d', 0, 0, 0.9, 0.96, 0.36, 0.36, 10)
      .post('#15211b', 0, 0, 0.961, 0.962, 0.27, 0.27, 10);
    return m;
  }
  if (type === 'hydrant')
    return m
      .post('#a5342a', 0, 0, 0, 0.08, 0.19)
      .post('#b23a2f', 0, 0, 0.08, 0.6, 0.12)
      .post('#a5342a', 0, 0, 0.6, 0.66, 0.16)
      .post('#b23a2f', 0, 0, 0.66, 0.8, 0.12, 0.04)
      .box('#c9cdd0', -0.24, 0.24, 0.38, 0.52, -0.065, 0.065)
      .box('#c9cdd0', -0.08, 0.08, 0.35, 0.51, -0.2, 0.1);
  if (type === 'stop') return sign('stop', ring(8, Math.PI / 8), 0.8);
  if (type === 'yield')
    return sign(
      'yield',
      [
        [0, -1],
        [1, 1],
        [-1, 1],
      ],
      0.9,
      0.8,
    );
  if (type === 'no entry') return sign('no entry', ring(16), 0.76);
  if (CELLS.includes(type)) return sign(type, SQUARE, 0.62, 0.76);
  return null;
}
// The objects to draw from a spot: {type: [[x, y, heading], ...]}, the nearest first when there are too many.
export function near({ types, squares }: Objects, x: number, y: number) {
  const out: Near = {},
    i0 = Math.floor(x / S),
    j0 = Math.floor(y / S);
  for (let i = i0 - 1; i <= i0 + 1; i++)
    for (let j = j0 - 1; j <= j0 + 1; j++)
      for (const [n, a, b, h] of squares[`${i}_${j}`] || []) {
        const type = types[n],
          X = i * S + a / 10,
          Y = j * S + b / 10,
          d = Math.hypot(X - x, Y - y);
        if (d < (REACH[type] || NEAR)) (out[type] ??= []).push([X, Y, h, d]);
      }
  for (const k in out) {
    const all = out[k];
    if (all && all.length > MOST) out[k] = all.sort((a, b) => a[3] - b[3]).slice(0, MOST);
  }
  return out;
}
// What makes one pole differ from the next, always the same for the same pole: height, shade of the wood, and whether it has a transformer.
export const looks = (x: number, y: number) => {
  const n = Math.abs(Math.round(x * 7.3) * 31 + Math.round(y * 5.1) * 17) % 997;
  return { tall: 0.9 + (n % 7) * 0.035, shade: 0.72 + (n % 5) * 0.11, grey: n % 4 === 0, can: n % 3 === 0 };
};
// Which poles a wire joins: each to the next one along its street, [a, b] as positions in the list. Poles on another street or too far off stay alone.
const SPAN = [14, 75],
  BEND = 0.45;
export function spans(poles: Thing[]) {
  const out: [number, number][] = [],
    taken = new Set<string>(),
    turn = (a: number, b: number) => {
      const d = Math.abs(a - b) % Math.PI;
      return Math.min(d, Math.PI - d);
    },
    all: [away: number, i: number, j: number][] = [];
  poles.forEach(([x, y, h], i) => {
    for (let j = i + 1; j < poles.length; j++) {
      const [u, v, g] = poles[j],
        d = Math.hypot(u - x, v - y);
      if (d < SPAN[0] || d > SPAN[1]) continue;
      const way = Math.atan2(u - x, v - y),
        H = (h * Math.PI) / 180,
        G = (g * Math.PI) / 180;
      if (turn(way, H) < BEND && turn(way, G) < BEND) all.push([d, i, j]);
    }
  });
  // The shortest first, and one wire on each side of a pole.
  const side = (i: number, j: number) => {
    const [x, y, h] = poles[i],
      H = (h * Math.PI) / 180;
    return `${i}${(poles[j][0] - x) * Math.sin(H) + (poles[j][1] - y) * Math.cos(H) > 0 ? '+' : '-'}`;
  };
  for (const [, i, j] of all.sort((a, b) => a[0] - b[0])) {
    const a = side(i, j),
      b = side(j, i);
    if (taken.has(a) || taken.has(b)) continue;
    taken.add(a);
    taken.add(b);
    out.push([i, j]);
  }
  return out;
}
// The wires themselves, as line pieces: three on the crossbar and a cable lower down, hanging a little. tops: ground height under each pole.
const WIRES = [
    [-1.1, 9.95],
    [-0.55, 9.95],
    [1.1, 9.95],
    [0.15, 6.6],
  ],
  PARTS = 6;
export function wires(poles: Thing[], ground: (number | null)[]) {
  const p: number[] = [];
  for (const [i, j] of spans(poles)) {
    const [x, y, h] = poles[i],
      [u, v, g] = poles[j],
      a = ground[i],
      b = ground[j];
    if (a == null || b == null) continue;
    const H = (h * Math.PI) / 180,
      G = (g * Math.PI) / 180,
      same = Math.cos(H - G) >= 0 ? 1 : -1,
      sag = Math.hypot(u - x, v - y) * 0.022,
      s = looks(x, y).tall,
      t = looks(u, v).tall;
    for (const [o, z] of WIRES) {
      const A = [x + Math.cos(H) * o, y - Math.sin(H) * o, a + z * s],
        B = [u + Math.cos(G) * o * same, v - Math.sin(G) * o * same, b + z * t];
      let last: Vec3 | null = null;
      for (let k = 0; k <= PARTS; k++) {
        const f = k / PARTS,
          q: Vec3 = [
            A[0] + (B[0] - A[0]) * f,
            A[2] + (B[2] - A[2]) * f - 4 * sag * f * (1 - f),
            -(A[1] + (B[1] - A[1]) * f),
          ];
        if (last) p.push(...last, ...q);
        last = q;
      }
    }
  }
  return p;
}
// What people call it, and where its real photos are: Mapillary's own map at that spot. We keep no photos and no photo numbers.
const WORDS: Record<string, string | undefined> = {
  light: 'Street light',
  pole: 'Utility pole',
  signal: 'Traffic signal',
  bin: 'Trash can',
  hydrant: 'Fire hydrant',
  stop: 'Stop sign',
  yield: 'Yield sign',
  'no entry': 'Do not enter sign',
};
export const wordFor = (type: string) =>
  WORDS[type] || (type.startsWith('speed ') ? `Speed limit sign, ${type.slice(6)} mph` : 'Something on the street');
export const photosAt = ([lat, lon]: [lat: number, lon: number]) =>
  `https://www.mapillary.com/app/?lat=${lat.toFixed(6)}&lng=${lon.toFixed(6)}&z=19`;
// The object a line from the eye passes closest to, {type, x, y, far}, or null. Thin things get some room, more when far away.
const TALL: Record<string, number | undefined> = { light: 8.6, pole: 10, signal: 6, bin: 1, hydrant: 0.8 },
  SEEN = 90;
export function pointedAt(
  { from, way }: Ray,
  here: Record<string, Thing[] | undefined>,
  ground: (x: number, y: number) => number | null,
): Pointed | null {
  let best: Pointed | null = null;
  for (const [type, list] of Object.entries(here))
    if (type !== 'can')
      for (const [x, y] of list || []) {
        const g = ground(x, y);
        if (g === null) continue;
        const flat = way[0] ** 2 + way[1] ** 2;
        if (flat < 1e-6) continue;
        const s = ((x - from[0]) * way[0] + (y - from[1]) * way[1]) / flat;
        if (s < 1 || s > SEEN || (best && s > best.far)) continue;
        const off = Math.hypot(from[0] + way[0] * s - x, from[1] + way[1] * s - y),
          z = from[2] + way[2] * s - g,
          room = 0.35 + s * 0.008;
        if (off < room && z > -room && z < (TALL[type] || 3) + room) best = { type, x, y, far: s };
      }
  return best;
}
export const paint = () => new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, map: picture() });
export function streetObjects(scene: T.Scene, first: Objects) {
  let data = first,
    drawn: Near = {};
  const lines = new T.LineSegments(
      new T.BufferGeometry(),
      new T.LineBasicMaterial({ color: '#24272a', transparent: true, opacity: 0.75 }),
    ),
    tint = new T.Color();
  lines.name = 'estimated wires'; // for the X-ray view, see origins.ts
  lines.frustumCulled = false;
  lines.visible = false;
  scene.add(lines);
  const material = paint(),
    sets = new Map<string, T.InstancedMesh | null>(),
    M = new T.Matrix4(),
    q = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0),
    one = new T.Vector3(1, 1, 1),
    v = new T.Vector3();
  let px = 1e9,
    py = 1e9,
    missing = true,
    high = false;
  const mesh = (type: string) => {
    if (!sets.has(type)) {
      const g = model(type)?.geometry(),
        m = g && new T.InstancedMesh(g, material, MOST);
      if (m) {
        m.name = type === 'can' ? 'estimated can' : `seen ${type}`;
        m.frustumCulled = false;
        m.count = 0;
        scene.add(m);
      }
      sets.set(type, m || null);
    }
    return sets.get(type);
  };
  const drawWires = (w: number[]) => {
    lines.visible = w.length > 0;
    if (!w.length) return;
    lines.geometry.dispose();
    lines.geometry = new T.BufferGeometry();
    lines.geometry.setAttribute('position', new T.Float32BufferAttribute(w, 3));
  };
  // Wood goes grey with age.
  const woodColour = ({ grey, shade }: ReturnType<typeof looks>) =>
    grey
      ? tint.setRGB(1.15 * shade + 0.25, 1.25 * shade + 0.3, 1.4 * shade + 0.35)
      : tint.setRGB(shade + 0.25, shade + 0.22, shade + 0.2);
  // Puts all things of one type in their places. False when the ground under one of them is not there yet.
  const stand = (m: T.InstancedMesh, type: string, spots: NonNullable<Near[string]>) => {
    const wooden = type === 'pole' || type === 'can';
    let n = 0,
      all = true;
    for (const [x, y, h] of spots) {
      const z = at(x, y);
      if (z === null) {
        all = false;
        continue;
      }
      const wood = wooden ? looks(x, y) : null;
      one.set(1, wood ? wood.tall : 1, 1);
      if (type === 'pole' && wood) m.setColorAt(n, woodColour(wood));
      m.setMatrixAt(n++, M.compose(v.set(x, z + 0.1, -y), q.setFromAxisAngle(up, (-h * Math.PI) / 180), one));
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.count = n;
    m.visible = n > 0;
    m.instanceMatrix.needsUpdate = true;
    return all;
  };
  const update = (me: Pick<Rider, 'x' | 'y' | 'z'>) => {
    const up_ = me.z > HIGH;
    if (!missing && up_ === high && Math.hypot(me.x - px, me.y - py) < STEP) return;
    px = me.x;
    py = me.y;
    high = up_;
    missing = false;
    const here = (drawn = high ? {} : near(data, px, py)),
      poles = here.pole || [];
    here.can = poles.filter(([x, y]) => looks(x, y).can);
    drawWires(
      on('wires')
        ? wires(
            poles,
            poles.map(([x, y]) => at(x, y)),
          )
        : [],
    );
    for (const type of new Set([...sets.keys(), ...Object.keys(here)])) {
      const m = mesh(type);
      if (m && !stand(m, type, here[type] || [])) missing = true;
    }
  };
  update.hit = (ray: Ray) => (on('objects') ? pointedAt(ray, drawn, at) : null);
  onSource('wires', () => {
    missing = true;
  });
  // Another list, once a county next door is here too.
  update.show = (d: Objects) => {
    data = d;
    missing = true;
  };
  // Switched off: everything goes from the scene and from graphics memory. The next update makes it again.
  update.clear = () => {
    for (const m of sets.values())
      if (m) {
        m.removeFromParent();
        m.geometry.dispose();
        m.dispose();
      }
    sets.clear();
    material.map?.dispose();
    material.dispose();
    lines.visible = false;
    drawn = {};
    missing = true;
    px = 1e9;
  };
  return update;
}
