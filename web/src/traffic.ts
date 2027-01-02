// Draws the simulated cars from traffic-model.ts. Six draw calls at night, five by day, no downloads.
import * as T from '../vendor/three.module.min.js';
import { road } from './deck.ts';
import { S } from './tile-mesh.ts';
import { Traffic, MAX, darkness, level } from './traffic-model.ts';
import { LAMP, PAINT, RED, Shape, WHITE, lamps, sedan, suv } from './cars.ts';
import type { Rider, Tile } from './types.ts';
const shadow = () =>
  new Shape().quad(WHITE, [-1.5, 0.03, -3.1], [1.5, 0.03, -3.1], [1.5, 0.03, 3.1], [-1.5, 0.03, 3.1]).geo(); // soft dark patch under the car
// Glows are one-sided: head lamps are seen from the front, tail lamps from behind.
function glow() {
  const s = new Shape();
  for (const x of [-0.68, 0.68]) {
    s.quad(
      [1, 0.9, 0.68],
      [x + 0.55, 0.01, 2.42],
      [x - 0.55, 0.01, 2.42],
      [x - 0.55, 1.11, 2.42],
      [x + 0.55, 1.11, 2.42],
    );
    s.quad(
      [0.75, 0.04, 0.03],
      [x - 0.38, 0.35, -2.42],
      [x + 0.38, 0.35, -2.42],
      [x + 0.38, 1.11, -2.42],
      [x - 0.38, 1.11, -2.42],
    );
  }
  return s.quad([0.3, 0.26, 0.19], [-2.2, 0.2, 2.4], [2.2, 0.2, 2.4], [2.2, 0.2, 11], [-2.2, 0.2, 11]).geo();
} // light on the road ahead
function soft() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) throw Error('No canvas to draw light on');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, '#fff');
  r.addColorStop(0.3, '#5a5a5a');
  r.addColorStop(0.65, '#161616');
  r.addColorStop(1, '#000');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(c);
}

// The road material is pulled towards the camera (see mRoad), so shadows and light on the road need a little more than that.
// tiles: the Map of loaded tiles from world.ts
export function traffic(scene: T.Scene, tiles: Map<string, Tile>) {
  const sim = new Traffic(),
    known = new Map<string, Tile>(),
    blob = soft(),
    lift = (n: number) => ({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4 - n,
      polygonOffsetUnits: -60 - 20 * n,
    }),
    body = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
    lamp = () => new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
    shine = new T.MeshBasicMaterial({
      map: blob,
      vertexColors: true,
      ...lift(1.5),
      blending: T.AdditiveBlending,
      fog: false,
    });
  const inst = <M extends T.Material>(g: T.BufferGeometry, m: M, tint = false) => {
    const o = new T.InstancedMesh(g, m, MAX);
    o.instanceMatrix.setUsage(T.DynamicDrawUsage);
    if (tint) {
      o.instanceColor = new T.InstancedBufferAttribute(new Float32Array(MAX * 3).fill(1), 3);
      o.instanceColor.setUsage(T.DynamicDrawUsage);
    }
    o.name = 'estimated car'; // for the X-ray view, see origins.ts
    o.count = 0;
    o.frustumCulled = false;
    scene.add(o);
    return o;
  };
  const kinds = [inst(sedan(), body, true), inst(suv(), body, true)],
    head = inst(lamps(LAMP, 2.375, 0.49, 0.2), lamp()),
    tail = inst(lamps(RED, -2.375, 0.66, 0.17), lamp(), true),
    shades = inst(shadow(), new T.MeshBasicMaterial({ color: '#000', alphaMap: blob, ...lift(1) })),
    shines = inst(glow(), shine),
    all = [...kinds, head, tail, shades, shines];
  const M = new T.Matrix4(),
    q = new T.Quaternion(),
    E = new T.Euler(0, 0, 0, 'YXZ'),
    P = new T.Vector3(),
    one = new T.Vector3(1, 1, 1);
  let night = 0;
  shines.renderOrder = 1;
  return {
    sim,
    setHour(h: number, sun = h) {
      sim.setHour(h);
      night = darkness(sun);
      shines.visible = night > 0.15;
      shine.color.setScalar(night);
      // Street lights and windows fall on cars too. Without that, one close by is a black hole.
      body.color.setScalar(1 + 1.1 * night);
      body.emissive.setRGB(0.011 * night, 0.013 * night, 0.018 * night);
      head.material.color.setScalar(0.7 + 0.3 * night);
      return `Traffic: ${level(h)} (simulated)`;
    },
    // call now and then: picks up tiles that were loaded or dropped
    sync() {
      for (const [k, t] of known)
        if (tiles.get(k) !== t) {
          known.delete(k);
          sim.net.remove(k);
        }
      for (const [k, t] of tiles)
        if (t.roads && t.g && t.H && !known.has(k)) {
          known.set(k, t);
          sim.net.add(k, t.roads, t.i * S, t.j * S, { i: t.i, j: t.j, H: t.H });
        }
    },
    step(dt: number, me: Rider) {
      sim.step(dt, me);
      let n = 0;
      kinds[0].count = kinds[1].count = 0;
      for (const c of sim.cars) {
        const t = c.route[0].tile;
        if (!t) continue;
        const x = c.x - t.i * S,
          y = c.y - t.j * S,
          sx = Math.sin(c.a) * 1.4,
          sy = Math.cos(c.a) * 1.4,
          f = road(t, x + sx, y + sy),
          b = road(t, x - sx, y - sy),
          r = road(t, x + sy * 0.6, y - sx * 0.6),
          l = road(t, x - sy * 0.6, y + sx * 0.6);
        M.compose(
          P.set(c.x, (f + b) / 2 + 0.17, -c.y),
          q.setFromEuler(E.set(Math.atan2(f - b, 2.8), -c.a, Math.atan2(r - l, 1.68))),
          one,
        );
        const k = kinds[c.kind],
          i = k.count++;
        k.setMatrixAt(i, M);
        if (k.instanceColor) PAINT[Math.floor(c.paint * PAINT.length)].toArray(k.instanceColor.array, i * 3);
        head.setMatrixAt(n, M);
        shades.setMatrixAt(n, M);
        shines.setMatrixAt(n, M);
        tail.setMatrixAt(n, M);
        tail.instanceColor?.array.fill(c.brake ? 1 : 0.3 + 0.15 * night, n * 3, n * 3 + 3);
        n++;
      }
      head.count = tail.count = shades.count = shines.count = n;
      for (const o of all) {
        o.instanceMatrix.needsUpdate = true;
        if (o.instanceColor) o.instanceColor.needsUpdate = true;
      }
    },
  };
}
