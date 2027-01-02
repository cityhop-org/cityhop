// A square that comes while someone rides is not there all at once: its ground is, and houses, trees and signs come up out of it within half a
// second. Moving them costs nothing: no shader knows of it. Not at the start, nor when a switch has a square made again.
import type * as T from '../vendor/three.module.min.js';
import type { Tile } from './types.ts';
import { built, tiles, world } from './world.ts';
const TIME = 0.6, // seconds
  DEEP = 14, // metres: as high as most houses. Of a tower it is the lower part that grows
  calm = 'matchMedia' in globalThis ? matchMedia('(prefers-reduced-motion: reduce)') : null; // Node has none
// How far below its place something is, t seconds after it came.
export const sunk = (t: number) => DEEP * Math.max(0, 1 - t / TIME) ** 3;
export function appear() {
  const all: { o: T.Object3D; t: number; y: number }[] = [];
  built.push((t: Tile) => {
    // The square whose place it takes is still on the map then.
    if (!t.g || !world.firstMs || calm?.matches || tiles.get(`${t.i}_${t.j}`) !== t) return;
    for (const o of t.g.children) {
      if (o.renderOrder < 0) continue; // ground and streets
      all.push({ o, t: 0, y: o.position.y });
      o.position.y -= DEEP;
    }
  });
  return (dt: number) => {
    let left = 0;
    for (const q of all) {
      q.t += dt;
      q.o.position.y = q.y - sunk(q.t);
      if (q.t < TIME) all[left++] = q;
    }
    all.length = left;
  };
}
