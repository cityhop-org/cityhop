// Colors the homes that stand. Their meshes get one more list, aP, with a color for each corner, and a second version of the material of
// buildings that reads it. So no square is built again, nothing more is drawn, and switched off the city is exactly what it was. What has no
// color turns a pale grey, so that the others stand out. A building keeps its light and dark, its bricks and its windows: only the hue is that of the scale.
// The page has no copy of a mesh that is on the graphics chip, see chip.ts, and this needs none.
import type { Item, Tile } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { dropList, onlyOnChip } from './chip.ts';
import { Kit } from './buildings/kit.ts';
import { mBuild, shared, wallShader, walls } from './materials.ts';
// Red, green and blue as the meshes have them: 0 to 255, the root of the light. See Kit in buildings/kit.ts.
export type Ink = readonly [r: number, g: number, b: number];
interface Spot {
  x: number;
  y: number;
  ink: Ink | null;
}
// The color of a building by its place in the list of its square, null for the grey. A row of townhouses has one for each home, by its middle.
export interface Coat {
  of: (n: number) => Ink | null;
  row: (n: number) => Spot[] | undefined;
}
const color = new T.Color();
export function inkOf(hex: string): Ink {
  color.set(hex);
  const root = (v: number) => Math.sqrt(v) * 255;
  return [root(color.r), root(color.g), root(color.b)];
}
// The fourth number of a corner says whether it has a color. l: how light the wall is by itself.
export const mPaint = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
mPaint.onBeforeCompile = (s) => {
  wallShader(s);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aP;flat varying vec4 vP;')
    .replace('#include <color_vertex>', '#include <color_vertex>\nvP=aP;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nflat varying vec4 vP;').replace(
    '#include <color_fragment>',
    `#include <color_fragment>
{float l=dot(sqrt(diffuseColor.rgb),vec3(.3,.59,.11));vec3 p=vP.a>.5?min(vec3(1.),vP.rgb*(.72+.4*l)):vec3(.58+.3*l);diffuseColor.rgb=p*p;}`,
  );
};
mPaint.customProgramCacheKey = () => 'painted homes';
shared.add(mPaint);
walls.add(mPaint);
const closest = (row: Spot[], x: number, y: number) => {
  let best = row[0],
    far = Infinity;
  for (const h of row) {
    const d = (h.x - x) ** 2 + (h.y - y) ** 2;
    if (d < far) {
      far = d;
      best = h;
    }
  }
  return best.ink;
};
function put(list: Uint8Array, v: number, ink: Ink | null) {
  if (ink) list.set(ink, v * 4);
  list[v * 4 + 3] = ink ? 255 : 0;
}
// The corners of one building, from one on. Which home of a row a corner belongs to is only known from where it is: so the row is drawn once
// more, just for that. It comes out the same each time, corner for corner.
function stroke(t: Tile, list: Uint8Array, from: number, to: number, n: number, coat: Coat, close: boolean) {
  const row = coat.row(n),
    built = row && t.design?.(n);
  if (row && built) {
    const k = new Kit();
    built.draw(k, close);
    if (k.n === to - from) {
      for (let v = 0; v < k.n; v++) put(list, from + v, closest(row, k.pos[v * 3], -k.pos[v * 3 + 2]));
      return;
    }
  }
  const ink = coat.of(n);
  for (let v = from; v < to; v++) put(list, v, ink);
}
// Hands the colors to the mesh.
function wear(mesh: T.Mesh, list: Uint8Array) {
  const g = mesh.geometry,
    had = g.attributes.aP;
  if (had instanceof T.BufferAttribute) {
    had.array = list;
    had.needsUpdate = true;
  } else {
    g.setAttribute('aP', new T.BufferAttribute(list, 4, true));
    onlyOnChip(g, [...Object.keys(g.attributes).filter((k) => k !== 'aP'), 'index']);
  }
  mesh.material = mPaint;
}
// Which corners are whose in the far mesh of a square: each building's follow one another. Found once.
const spans = new WeakMap<T.BufferGeometry, Map<number, [from: number, to: number]>>();
function spansOf(t: Tile, g: T.BufferGeometry) {
  const known = spans.get(g);
  if (known) return known;
  const ix = g.index?.array,
    out = new Map<number, [number, number]>();
  for (const it of ix ? (t.items ?? []) : []) {
    // Close to the rider a building's triangles are blanked there, see detail.ts.
    const own = it.keep && (it.mesh || it.gone) ? it.keep : ix?.subarray(it.start, it.start + it.count);
    let from = Infinity,
      to = -1;
    for (const v of own ?? []) {
      if (v < from) from = v;
      if (v > to) to = v;
    }
    if (to >= 0) out.set(it.n, [from, to + 1]);
  }
  spans.set(g, out);
  return out;
}
// The detailed version of one building.
export function paintItem(t: Tile, it: Item, coat: Coat) {
  if (!it.mesh) return;
  const { count } = it.mesh.geometry.attributes.position,
    list = new Uint8Array(count * 4);
  stroke(t, list, 0, count, it.n, coat, true);
  wear(it.mesh, list);
}
const SOME = 2000; // corners between two looks at the clock
// A whole square, far and near, in steps that are short enough for one frame. What is done shows with the last one.
export function* paintTile(t: Tile, coat: Coat): Generator<undefined, void> {
  if (t.far) {
    const g = t.far.geometry,
      all = spansOf(t, g),
      list = new Uint8Array(g.attributes.position.count * 4);
    yield;
    let done = 0;
    for (const [n, [from, to]] of all) {
      stroke(t, list, from, to, n, coat, false);
      done += to - from;
      if (done < SOME) continue;
      done = 0;
      yield;
    }
    wear(t.far, list);
  }
  for (const it of t.items ?? [])
    if (it.mesh) {
      paintItem(t, it, coat);
      yield;
    }
}
// Gives every building of a square its own colors back.
export function unpaint(t: Tile) {
  for (const mesh of [t.far, ...(t.items ?? []).map((it) => it.mesh)]) {
    if (mesh?.material !== mPaint) continue;
    mesh.material = mBuild;
    dropList(mesh.geometry, 'aP');
  }
}
