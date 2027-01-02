// Colors the homes that stand: it writes over the colors of their corners and keeps the own ones, so no square is built again, nothing more is
// drawn, and switched off the city is exactly what it was. What has no color turns a pale grey, so that the others stand out.
// A building keeps its light and dark, its bricks and its windows: only the hue is that of the scale.
import type { Item, Tile } from './types.ts';
import * as T from '../vendor/three.module.min.js';
// Red, green and blue as the meshes have them: 0 to 255, the root of the light. See Kit in buildings/kit.ts.
export type Ink = readonly [r: number, g: number, b: number];
// The color of a building by its place in the list of its square, null for the grey. A row of townhouses has one for each home, by its middle.
export interface Coat {
  of: (n: number) => Ink | null;
  row: (n: number) => { x: number; y: number; ink: Ink | null }[] | undefined;
}
const color = new T.Color();
export function inkOf(hex: string): Ink {
  color.set(hex);
  const root = (v: number) => Math.sqrt(v) * 255;
  return [root(color.r), root(color.g), root(color.b)];
}
// How light a corner is, from 0 to 1, and what it becomes. Exported for the tests.
const light = (c: Uint8Array, i: number) => (c[i] * 0.3 + c[i + 1] * 0.59 + c[i + 2] * 0.11) / 255;
export function dye(own: Uint8Array, out: Uint8Array, i: number, ink: Ink | null) {
  const l = light(own, i);
  if (!ink) {
    out[i] = out[i + 1] = out[i + 2] = 255 * (0.58 + 0.3 * l);
    return;
  }
  const k = 0.72 + 0.4 * l;
  out[i] = Math.min(255, ink[0] * k);
  out[i + 1] = Math.min(255, ink[1] * k);
  out[i + 2] = Math.min(255, ink[2] * k);
}
const owns = new WeakMap<T.BufferGeometry, Uint8Array>();
// The colors a mesh was made with, kept the first time it is colored.
function kept(g: T.BufferGeometry) {
  const now = g.attributes.color.array;
  if (!(now instanceof Uint8Array)) return null;
  let own = owns.get(g);
  if (!own) owns.set(g, (own = now.slice()));
  return { own, now };
}
const closest = (row: { x: number; y: number; ink: Ink | null }[], x: number, y: number) => {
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
function stroke(g: T.BufferGeometry, from: number, to: number, n: number, coat: Coat) {
  const c = kept(g);
  if (!c) return;
  const row = coat.row(n),
    at = g.attributes.position,
    ink = coat.of(n);
  for (let v = from; v < to; v++) dye(c.own, c.now, v * 4, row ? closest(row, at.getX(v), -at.getZ(v)) : ink);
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
const sent = (g: T.BufferGeometry) => {
  g.attributes.color.needsUpdate = true;
};
// The detailed version of one building.
export function paintItem(it: Item, coat: Coat) {
  const g = it.mesh?.geometry;
  if (!g) return;
  stroke(g, 0, g.attributes.position.count, it.n, coat);
  sent(g);
}
const SOME = 2000; // corners between two looks at the clock
// A whole square, far and near, in steps that are short enough for one frame. What is done shows with the last one.
export function* paintTile(t: Tile, coat: Coat): Generator<undefined, void> {
  const g = t.far?.geometry;
  if (g) {
    const all = spansOf(t, g);
    yield;
    kept(g);
    let done = 0;
    for (const [n, [from, to]] of all) {
      stroke(g, from, to, n, coat);
      done += to - from;
      if (done < SOME) continue;
      done = 0;
      yield;
    }
    sent(g);
  }
  if (t.close) for (const it of t.items ?? []) if (it.mesh) paintItem(it, coat);
}
// Gives every building of a square its own colors back.
export function unpaint(t: Tile) {
  const back = (g: T.BufferGeometry | undefined) => {
    const own = g && owns.get(g);
    if (!own) return;
    g.attributes.color.array.set(own);
    owns.delete(g);
    sent(g);
  };
  back(t.far?.geometry);
  for (const it of t.items ?? []) back(it.mesh?.geometry);
}
