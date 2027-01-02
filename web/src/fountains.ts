// Fountains: simple jets of water near the rider. Where each jet is comes from the map, in the water file of a county, see pipeline/water.py.
// How high they go and how they move is ours: many together rise and fall in a wave, a single one is small. Loaded after the first picture, and
// only once a square with a fountain is near. All of them are one draw call, and the graphics card does the moving.
import type { Point, Rider, Tile } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { mPool } from './materials.ts';
import { at, tiles } from './world.ts';
const S = 512,
  STEP = 25; // metres of riding after which we look again
export const REACH = 750, // metres
  MOST = 600,
  TOGETHER = 40, // metres: jets this close are one show
  MANY = 8; // from so many on
export interface Jet {
  x: number;
  y: number;
  high: number;
  wide: number;
}
// The jets of a square, in metres from its corner. Those in a large group go high.
export function jetsOf(ring: number[]): Jet[] {
  const P = Array.from({ length: ring.length >> 1 }, (_, i): Point => [ring[i * 2], ring[i * 2 + 1]]);
  return P.map(([x, y]) => {
    const near = P.filter(([a, b]) => Math.hypot(a - x, b - y) < TOGETHER).length,
      big = near >= MANY;
    return { x, y, high: big ? 22 : 2.6, wide: big ? 2.4 : 1.1 };
  });
}
// The ones within reach, closest first, in metres of the page.
export function near(all: Iterable<Pick<Tile, 'i' | 'j' | 'jets'>>, me: Pick<Rider, 'x' | 'y'>): Jet[] {
  const out: [far: number, jet: Jet][] = [];
  for (const { i, j, jets } of all)
    for (const q of jets ? jetsOf(jets) : []) {
      const x = q.x + i * S,
        y = q.y + j * S,
        far = Math.hypot(x - me.x, y - me.y);
      if (far < REACH) out.push([far, { ...q, x, y }]);
    }
  return out
    .sort((a, b) => a[0] - b[0])
    .slice(0, MOST)
    .map(([, q]) => q);
}
const night = { value: 0 },
  clock = { value: 0 };
const calm = 'matchMedia' in globalThis ? matchMedia('(prefers-reduced-motion: reduce)') : null; // Node has none
// Two upright sheets across each other, as wide and as high as one.
function sheets() {
  const g = new T.BufferGeometry(),
    pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const UP = 4;
  for (const [dx, dz] of [
    [0.5, 0],
    [0, 0.5],
  ]) {
    const from = pos.length / 3;
    for (let j = 0; j <= UP; j++)
      for (const side of [-1, 1]) {
        pos.push(dx * side, j / UP, dz * side);
        uv.push(side * 0.5 + 0.5, j / UP);
      }
    for (let j = 0; j < UP; j++) {
      const a = from + j * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(new T.BufferAttribute(new Uint32Array(idx), 1));
  return g;
}
function water() {
  const m = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.uniforms.uTime = clock;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;varying vec2 vU;varying float vP;')
      .replace(
        '#include <begin_vertex>',
        // Its place says where in the wave it is. A high one leans a little as it goes.
        `#include <begin_vertex>
vec3 c=instanceMatrix[3].xyz;float big=step(6.,instanceMatrix[1].y),p=(c.x+c.z*.7)*.045;vU=uv;vP=p*7.;
float wave=.5+.5*sin(uTime*.9+p),burst=pow(.5+.5*sin(uTime*.37-p*.6),3.);
transformed.y*=mix(.85+.15*sin(uTime*2.+vP),.16+.5*wave*wave+.34*burst,big);
transformed.x+=big*position.y*position.y*sin(uTime*.7+p*2.)*1.6;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vU;varying float vP;uniform float uNight,uTime;float h1(float x){return fract(sin(x*12.9898)*43758.5453);}',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{float x=abs(vU.x-.5)*2.,w=mix(.22,.95,vU.y*vU.y),edge=1.-smoothstep(w*.35,w,x),k=floor(vU.x*7.),drop=.6+.4*h1(k+floor(vU.y*9.-uTime*5.+h1(k+vP)*9.)+vP);
diffuseColor=vec4(mix(vec3(.9,.95,1.),vec3(1.,.9,.72)*.95,uNight),edge*drop*mix(.85,.3,vU.y)*(1.-smoothstep(.82,1.,vU.y)));}`,
      );
  };
  return m;
}
export function fountains(scene: T.Scene) {
  const mesh = new T.InstancedMesh(sheets(), water(), MOST),
    m = new T.Matrix4();
  mesh.name = 'mapped fountain'; // for the X-ray view, see origins.ts
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.count = 0;
  scene.add(mesh);
  let px = 1e9,
    py = 0,
    before = '';
  return {
    look(me: Pick<Rider, 'x' | 'y'>, on: boolean) {
      mesh.visible = on;
      const here = [...tiles].flatMap(([k, t]) => (t.jets?.length && t.g ? [k] : [])).join();
      if (!on || (here === before && Math.hypot(me.x - px, me.y - py) < STEP)) return;
      before = here;
      px = me.x;
      py = me.y;
      let n = 0;
      for (const q of near(tiles.values(), me)) {
        const z = at(q.x, q.y);
        if (z === null) continue;
        m.makeScale(q.wide, q.high, q.wide).setPosition(q.x, z + 0.1, -q.y);
        mesh.setMatrixAt(n++, m);
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    },
    step(dt: number) {
      night.value = mPool.opacity;
      if (!calm?.matches) clock.value += dt;
    },
    count: () => (mesh.visible ? mesh.count : 0), // for the tests
  };
}
