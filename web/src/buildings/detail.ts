// Near and far versions. Every building is in its tile's far mesh; close to the rider it is swapped for a detailed one.
// Detailed ones are built a few at a time, inside a small time budget, so nothing stutters.
import { S as SIZE } from '../tile-shape.ts';
import { Kit } from './kit.ts';
import type { Built } from '../tile-shape.ts';
import type { Item, Rider, Tile } from '../types.ts';

const NEAR = 120,
  DROP = 145;

// Returns {geometry, items}. items has six numbers for each building, which refine() works on: its place in the
// square's list, its middle, how far it reaches, and where its triangles start and how many there are.
export function farShape(list: (Built & { n: number })[]) {
  const k = new Kit(8192),
    items: number[] = [];
  for (const { n, draw, spec } of list) {
    const start = k.m;
    draw(k, false);
    items.push(n, spec.cx ?? spec.x ?? NaN, spec.cy ?? spec.y ?? NaN, spec.reach, start, k.m - start);
  }
  return { geometry: k.geometry(), items: Float64Array.from(items) };
}

function show(t: Tile, it: Item, on: boolean) {
  // blank or restore this building's triangles in the far mesh
  const ix = t.far?.geometry.index;
  if (!ix) return;
  if (on) {
    if (it.keep) ix.array.set(it.keep, it.start);
  } else {
    it.keep = ix.array.slice(it.start, it.start + it.count);
    ix.array.fill(0, it.start, it.start + it.count);
  }
  ix.addUpdateRange(it.start, it.count);
  ix.needsUpdate = true;
}

export function refine(tiles: Map<string, Tile>, me: Pick<Rider, 'x' | 'y'>, budget = 3) {
  const want: [far: number, t: Tile, it: Item][] = [];
  let trees = false;
  for (const t of tiles.values()) {
    if (!t.g || !t.items) continue;
    const x = me.x - t.i * SIZE,
      y = me.y - t.j * SIZE;
    if (!trees && t.trees) trees = t.trees.update(x, y); // one tile's trees per frame
    if (Math.hypot(Math.max(0, -x, x - SIZE), Math.max(0, -y, y - SIZE)) > DROP + 60 && !t.close) continue;
    for (const it of t.items) {
      const d = Math.hypot(it.x - x, it.y - y) - it.reach;
      if (it.mesh && d > DROP) {
        it.mesh.removeFromParent();
        it.mesh.geometry.dispose();
        it.mesh = null;
        t.close = (t.close ?? 0) - 1;
        show(t, it, true);
      } else if (!it.mesh && d < NEAR) want.push([d, t, it]);
    }
  }
  if (!want.length) return;
  want.sort((a, b) => a[0] - b[0]);
  const end = performance.now() + budget;
  for (const [, t, it] of want) {
    const k = new Kit(4096),
      built = t.design?.(it.n);
    if (!built) continue;
    built.draw(k, true);
    it.mesh = k.mesh();
    if (!it.mesh) continue;
    t.g?.add(it.mesh);
    t.close = (t.close ?? 0) + 1;
    show(t, it, false);
    if (performance.now() > end) break;
  }
}
