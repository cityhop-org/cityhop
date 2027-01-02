// Flood zones and wildfire as layers: a sheet over the ground around the rider, the same on the small map, and a legend below it. Loaded
// once a switch for one of them is on. One shape and one picture, so it costs one draw call.
import type { Point, Rider, Tile } from './types.ts';
import type { Paint } from './border-map.ts';
import type { FireMap, FloodMap } from './risk-files.ts';
import * as T from '../vendor/three.module.min.js';
import { counties, countyAt, now, unpack } from './county.ts';
import { el } from './element.ts';
import { smallMap } from './files.ts';
import { onMap } from './minimap.ts';
import { fire, flood } from './risk-files.ts';
import { drawFire, drawFlood, drawUnknown, legend, looksIn } from './risk-paint.ts';
import type { View } from './risk-paint.ts';
import { on } from './sources.ts';
import { at } from './world.ts';
const STEP = 16, // metres between two corners, the same as the ground itself has
  N = 128, // squares along one side, so it is 2 km wide
  PIXELS = 1024,
  MOVED = 320, // metres from its middle before it is made again
  BEYOND = 1500; // a county this close is drawn too
interface Known {
  flood: FloodMap | null;
  fire: FireMap | null;
  land: Point[][]; // where the flood map leaves the whole county out
}
function sheet(scene: T.Scene) {
  const c = el('canvas', { width: PIXELS, height: PIXELS }),
    g = c.getContext('2d'),
    texture = new T.CanvasTexture(c),
    places = new Float32Array((N + 1) * (N + 1) * 3),
    uv = new Float32Array((N + 1) * (N + 1) * 2),
    geometry = new T.BufferGeometry(),
    position = new T.BufferAttribute(places, 3);
  texture.anisotropy = 8;
  texture.colorSpace = T.SRGBColorSpace;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) uv.set([i / N, j / N], 2 * (j * (N + 1) + i));
  geometry.setAttribute('position', position);
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: { map: { value: texture }, haze: { value: new T.Vector2(350, 1150) } },
      vertexShader: `varying vec2 vUv; varying float vFar;
void main() {
  vec3 p = position;
  vUv = uv; vFar = distance(p, cameraPosition);
  p.y += .25;
  p += normalize(cameraPosition - p) * vFar * .003;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`,
      fragmentShader: `uniform sampler2D map; uniform vec2 haze; varying vec2 vUv; varying float vFar;
void main() {
  gl_FragColor = texture2D(map, vUv);
  vec2 edge = smoothstep(vec2(0.), vec2(.06), .5 - abs(vUv - .5));
  gl_FragColor.a *= .6 * edge.x * edge.y * (1. - smoothstep(haze.x, haze.y, vFar));
  if (gl_FragColor.a < .01) discard;
  #include <colorspace_fragment>
}`,
      transparent: true,
      depthWrite: false,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.visible = false;
  scene.add(mesh);
  return {
    mesh,
    // Lays it over the ground with its middle at x, y. Where no square stands yet there is none of it.
    lay(x: number, y: number) {
      const x0 = x - (N * STEP) / 2,
        y0 = y - (N * STEP) / 2,
        there: boolean[] = [],
        order: number[] = [];
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) {
          const a = x0 + i * STEP,
            b = y0 + j * STEP,
            h = at(a, b);
          there.push(h !== null);
          places.set([a, h ?? 0, -b], 3 * (j * (N + 1) + i));
        }
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const a = j * (N + 1) + i,
            [b, c, d] = [a + 1, a + N + 1, a + N + 2];
          if (there[a] && there[b] && there[c] && there[d]) order.push(a, b, c, b, d, c);
        }
      position.needsUpdate = true;
      geometry.setIndex(order);
    },
    paint(x: number, y: number, draw: (g: CanvasRenderingContext2D, v: View) => void) {
      if (!g) return;
      g.clearRect(0, 0, PIXELS, PIXELS);
      draw(g, { w: PIXELS, h: PIXELS, k: PIXELS / (N * STEP), x, y });
      texture.needsUpdate = true;
    },
  };
}
export function riskLayer(scene: T.Scene, tiles: Map<string, Tile>) {
  const ground = sheet(scene),
    still = { c: el('canvas'), key: '' },
    key = el('div'),
    map = document.getElementById('map');
  map?.append(key);
  let known: Known[] = [],
    asked = '',
    version = 0,
    painted = -1,
    laid = '',
    middle: Point = [NaN, NaN],
    tick = 0;
  const draw = (g: CanvasRenderingContext2D, v: View) => {
    for (const d of known) {
      if (d.fire && on('fire')) drawFire(g, v, d.fire);
      if (!on('flood')) continue;
      if (d.land.length) drawUnknown(g, v, d.land);
      if (d.flood) drawFlood(g, v, d.flood);
    }
  };
  // The county the rider is in, and those whose land is close.
  const wanted = ({ x, y }: Rider) => {
    const have = counties(),
      out = new Set([now.county ?? '']);
    if (have.length > 1)
      for (let i = 0; i < 8; i++)
        out.add(countyAt(x + BEYOND * Math.sin((i * Math.PI) / 4), y + BEYOND * Math.cos((i * Math.PI) / 4)));
    return [...out].filter((c) => c && (have.length < 2 || have.includes(c)));
  };
  const outline = async (code: string): Promise<Point[][]> =>
    (await smallMap(code))?.counties.slice(0, 1).flatMap(([, , rings]) => rings.map(unpack)) ?? [];
  // Below the small map, in one line for each layer.
  const explain = () => {
    const [flooded, burned] = looksIn(
      known.flatMap((d) => d.flood ?? []),
      known.flatMap((d) => d.fire ?? []),
      known.some((d) => d.land.length > 0),
    );
    key.replaceChildren(
      ...(known.length ? [legend(on('flood') ? flooded : null, on('fire') ? burned : null, true)] : []),
    );
  };
  const learn = async (me: Rider) => {
    const which = { flood: on('flood'), fire: on('fire') },
      codes = which.flood || which.fire ? wanted(me) : [],
      k = JSON.stringify([which, codes]);
    if (k === asked) return;
    asked = k;
    const found = await Promise.all(
      codes.map(async (c): Promise<Known> => {
        const [f, w] = await Promise.all([which.flood ? flood(c) : 'none', which.fire ? fire(c) : 'none']),
          water = typeof f === 'string' ? null : f.map,
          unknown = which.flood && (!water || water.mapped !== 'all');
        return {
          flood: water,
          fire: typeof w === 'string' ? null : w.map,
          land: unknown ? await outline(c) : [],
        };
      }),
    );
    if (k !== asked) return;
    known = found;
    version++;
    explain();
  };
  onMap.shade = (g, { w, h, r, v }: Paint) => {
    if (!known.length || !v.k) return;
    const k = [w, h, r, v.k, v.x, v.y, version].join();
    if (still.key !== k) {
      still.key = k;
      still.c.width = w * r;
      still.c.height = h * r;
      const s = still.c.getContext('2d');
      if (!s) return;
      s.setTransform(r, 0, 0, r, 0, 0);
      draw(s, { w, h, ...v });
    }
    g.drawImage(still.c, 0, 0, w, h);
  };
  return {
    frame(me: Rider, fog: T.Scene['fog']) {
      if (tick++ % 15) return;
      void learn(me);
      const shown = known.length > 0;
      ground.mesh.visible = shown;
      if (!shown) return;
      const { haze } = ground.mesh.material.uniforms;
      if (fog instanceof T.Fog && haze.value instanceof T.Vector2) haze.value.set(fog.near, fog.far * 1.05);
      if (!(Math.hypot(me.x - middle[0], me.y - middle[1]) < MOVED))
        middle = [Math.round(me.x / STEP) * STEP, Math.round(me.y / STEP) * STEP];
      // Squares that came since have ground now.
      const k = `${middle.join()} ${[...tiles.values()].filter((t) => t.g).length}`;
      if (k !== laid) ground.lay(...middle);
      if (k !== laid || version !== painted) ground.paint(...middle, draw);
      laid = k;
      painted = version;
    },
    // For the tests: what is on the ground now.
    count: () => ({
      counties: known.length,
      corners: ground.mesh.visible ? (ground.mesh.geometry.index?.count ?? 0) : 0,
      painted: [
        ...(known.some((d) => d.flood ?? d.land.length) ? ['flood'] : []),
        ...(known.some((d) => d.fire) ? ['fire'] : []),
      ].join(' '),
    }),
  };
}
