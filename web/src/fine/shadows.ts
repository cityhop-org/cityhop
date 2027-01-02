// Shadows of the sun: several maps around the camera, each larger and coarser than the one before. They are drawn in
// turn, the closest in every second frame: only what moves by itself is then a sixtieth of a second behind.
import * as T from '../../vendor/three.module.min.js';
import type { Casters } from './casters.ts';
import { depthTarget, empty } from './pass.ts';
const HIGH = 420, // metres: as high as the highest towers. So far towards the sun something can throw a shadow into the map
  MOST = 1500;
// In which frames each is drawn: every so many, from which on. Reflections share the even ones with the smallest, see index.ts.
const TURNS = [
  [2, 0],
  [4, 1],
  [8, 3],
  [24, 13],
];
// compare: whether the chip says by itself what lies in the shade. extra/soft.ts looks at the distances instead.
export function shadows(size: number, reach: readonly number[], compare = true) {
  const deep = reach.map(() => 1),
    maps = reach.map((r, i) => {
      const cam = new T.OrthographicCamera(-r, r, r, -r, 0, MOST + r * 2);
      return {
        r,
        i,
        turn: TURNS[i],
        cam,
        target: depthTarget(size, size, compare),
        matrix: new T.Matrix4(),
        fresh: true,
      };
    }),
    // From -1..1 to 0..1.
    half = new T.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1),
    middle = new T.Vector3(),
    way = new T.Vector3(),
    right = new T.Vector3(),
    up = new T.Vector3();
  // Moves in whole dots, so that the edges of shadows do not crawl while one rides.
  const place = (m: (typeof maps)[number], eye: T.Vector3, sun: T.Vector3) => {
    const dot = (2 * m.r) / size;
    middle
      .copy(way)
      .multiplyScalar(m.r * 0.55)
      .add(eye);
    right.set(0, 1, 0).cross(sun).normalize();
    up.copy(sun).cross(right);
    const x = middle.dot(right),
      y = middle.dot(up);
    middle.addScaledVector(right, Math.round(x / dot) * dot - x).addScaledVector(up, Math.round(y / dot) * dot - y);
    const back = Math.min(MOST, HIGH / Math.max(0.05, sun.y)) + m.r;
    m.cam.far = back + m.r * 4;
    deep[m.i] = m.cam.far;
    m.cam.updateProjectionMatrix();
    m.cam.position.copy(middle).addScaledVector(sun, back);
    m.cam.lookAt(middle);
    m.cam.updateMatrixWorld();
    m.matrix.copy(half).multiply(m.cam.projectionMatrix).multiply(m.cam.matrixWorldInverse);
  };
  return {
    maps,
    deep,
    // n: which frame it is.
    // all: every map, and not only whose turn it is.
    draw(R: T.WebGLRenderer, n: number, all: boolean, eye: T.PerspectiveCamera, sun: T.Vector3, things: Casters) {
      way.set(0, 0, -1).applyQuaternion(eye.quaternion).setY(0).normalize();
      for (const m of maps) {
        if (!all && !m.fresh && n % m.turn[0] !== m.turn[1]) continue;
        m.fresh = false;
        place(m, eye.position, sun);
        R.setRenderTarget(m.target);
        R.render(things.solid, m.cam);
        R.autoClear = false;
        R.render(things.leafy, m.cam);
        R.autoClear = true;
      }
    },
    dispose() {
      for (const m of maps) empty(m.target);
    },
  };
}
