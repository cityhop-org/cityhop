import * as T from '../vendor/three.module.min.js';
import { road } from './deck.ts';
import { S } from './tile-mesh.ts';
import type { Point, Rider, Tile, Vec3 } from './types.ts';
// A walk as straight pieces. dx and dy are a step of one metre, start and end how far along the walk it lies.
interface Piece {
  x: number;
  y: number;
  dx: number;
  dy: number;
  start: number;
  end: number;
}
interface Path {
  segments: Piece[];
  length: number;
}
// The square someone walks in.
interface Land {
  i: number;
  j: number;
  H: Float32Array;
}
interface Walker {
  tile: Land;
  path: Path;
  start: number;
  speed: number;
  threshold: number;
  size: number;
  width: number;
  shirt: number;
  skin: number;
}
interface Seen {
  p: Walker;
  X: number;
  Y: number;
  a: number;
  r: number;
  travel: number;
  height: number;
}

// 2017 NHTS walking + cycling peaks, Spring 2021 NextGen newsletter p.3.
// The weights and peak density (one walker per 45 m) are gameplay estimates.
const hourly = [
  0.03, 0.02, 0.01, 0.01, 0.02, 0.06, 0.24, 0.56, 0.94, 0.66, 0.59, 0.72, 1, 0.78, 0.72, 0.95, 0.78, 0.87, 1, 0.7, 0.41,
  0.24, 0.13, 0.07,
];
export function activity(hour: number) {
  const h = ((hour % 24) + 24) % 24,
    i = Math.floor(h);
  return hourly[i] + (hourly[(i + 1) % 24] - hourly[i]) * (h - i);
}
export function route(points: Point[]): Path {
  const segments: Piece[] = [];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1],
      dx = points[i][0] - x,
      dy = points[i][1] - y,
      d = Math.hypot(dx, dy);
    if (!d) continue;
    segments.push({ x, y, dx: dx / d, dy: dy / d, start: length, end: length + d });
    length += d;
  }
  return { segments, length };
}
export function position(path: Path, travel: number): Vec3 | null {
  const l = path.length;
  if (!l) return null;
  const phase = travel % (2 * l),
    reverse = phase >= l,
    d = reverse ? 2 * l - phase : phase;
  const s = path.segments.find((q) => q.end >= d);
  if (!s) return null;
  const u = d - s.start;
  return [s.x + s.dx * u, s.y + s.dy * u, Math.atan2(s.dx, s.dy) + (reverse ? Math.PI : 0)];
}
const shirts = [0x237ab1, 0xffa434, 0x419377, 0xcc4e66, 0xe7dfcf, 0x7755aa],
  skins = [0x874e34, 0xe6ab82, 0xb8754d, 0x613821];
function populate(tile: Land, walks: Point[][]) {
  const people: Walker[] = [];
  let seed = (Math.imul(tile.i, 73856093) ^ Math.imul(tile.j, 19349663) ^ 7141) >>> 0;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const points of walks) {
    const path = route(points);
    if (path.length < 12) continue;
    for (let i = Math.floor(path.length / 45 + rand()); i > 0; i--) {
      people.push({
        tile,
        path,
        start: rand() * 2 * path.length,
        speed: 1.05 + rand() * 0.65,
        threshold: rand(),
        size: 0.9 + rand() * 0.2,
        width: 0.84 + rand() * 0.38,
        shirt: shirts[Math.floor(rand() * shirts.length)],
        skin: skins[Math.floor(rand() * skins.length)],
      });
    }
  }
  return people;
}
const limit = 64;
export function pedestrians(scene: T.Scene, tiles: Map<string, Tile>) {
  const mesh = new T.InstancedMesh(new T.SphereGeometry(1, 8, 6), new T.MeshLambertMaterial(), limit * 11);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.name = 'estimated people'; // for the X-ray view, see origins.ts. Snow does not stay on it, see weather.ts
  scene.add(mesh);
  const part = new T.Object3D(),
    base = new T.Object3D(),
    color = new T.Color(),
    cache = new WeakMap<Tile, Walker[]>();
  let nearby: Walker[] = [],
    time = 0;
  function draw(x: number, y: number, z: number, w: number, h: number, d: number, c: number, angle = 0) {
    part.position.set(x, y, z);
    part.scale.set(w, h, d);
    part.rotation.x = angle;
    part.updateMatrix();
    mesh.setMatrixAt(mesh.count, part.matrix.premultiply(base.matrix));
    mesh.setColorAt(mesh.count++, color.setHex(c));
  }
  function sync(me: Rider) {
    nearby = [];
    for (const t of tiles.values()) {
      if (
        !t.walks ||
        !t.H ||
        Math.abs((t.i + 0.5) * S - me.x) > S / 2 + 350 ||
        Math.abs((t.j + 0.5) * S - me.y) > S / 2 + 350
      )
        continue;
      let people = cache.get(t);
      if (!people) cache.set(t, (people = populate({ i: t.i, j: t.j, H: t.H }, t.walks)));
      nearby.push(...people);
    }
  }
  function step(dt: number, me: Rider, hour: number, enabled: boolean) {
    mesh.count = 0;
    time += dt;
    if (!enabled || me.z > 300) return;
    const density = activity(hour),
      visible: Seen[] = [];
    for (const p of nearby) {
      if (p.threshold > density) continue;
      const t = p.tile,
        travel = p.start + time * p.speed,
        at = position(p.path, travel);
      if (!at) continue;
      const [x, y, a] = at,
        X = t.i * S + x,
        Y = t.j * S + y,
        r = Math.hypot(X - me.x, Y - me.y);
      if (r < 300) visible.push({ p, X, Y, a, r, travel, height: road(t, x, y) + 0.11 });
    }
    visible.sort((a, b) => a.r - b.r);
    for (const { p, X, Y, a, travel, height } of visible.slice(0, limit)) {
      const swing = Math.sin(travel * 4.6) * 0.39;
      base.position.set(X, height + 0.035 * Math.abs(swing), -Y);
      base.rotation.y = -a;
      base.scale.set(p.size * p.width, p.size, p.size);
      base.updateMatrix();
      draw(0, 1.17, 0, 0.21, 0.39, 0.15, p.shirt);
      draw(0, 1.64, -0.015, 0.128, 0.16, 0.132, p.skin);
      draw(0, 1.73, 0.01, 0.135, 0.095, 0.14, 0x352723);
      for (const side of [-1, 1]) {
        const angle = side * swing,
          z = Math.sin(angle),
          c = Math.cos(angle);
        draw(side * 0.098, 0.9 - 0.43 * c, -0.43 * z, 0.087, 0.49, 0.094, 0x273449, angle);
        draw(side * 0.098, 0.9 - 0.84 * c, -0.84 * z - 0.045, 0.084, 0.064, 0.15, 0x242329);
        draw(side * 0.225, 1.39 - 0.26 * c, 0.26 * z, 0.066, 0.31, 0.074, p.shirt, -angle);
        draw(side * 0.225, 1.39 - 0.57 * c, 0.57 * z, 0.056, 0.095, 0.06, p.skin, -angle);
      }
    }
    if (mesh.count) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  return { sync, step, mesh };
}
