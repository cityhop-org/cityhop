// Near and far versions. Every building is in its tile's far mesh; close to the rider it is swapped for a detailed one.
// Detailed ones are built a few at a time, inside a small time budget, so nothing stutters.
import { S as SIZE } from '../tile-shape.ts';
import { Kit } from './kit.ts';

const NEAR = 120,
  DROP = 145;

// list: [{n, draw, spec}]. Returns {geometry, items}. items has six numbers for each building, which refine() works on: its place in the
// square's list, its middle, how far it reaches, and where its triangles start and how many there are.
export function farShape(list) {
  const k = new Kit(8192),
    items = [];
  for (const { n, draw, spec } of list) {
    const start = k.m;
    draw(k, spec, false);
    items.push(n, spec.cx ?? spec.x, spec.cy ?? spec.y, spec.reach, start, k.m - start);
  }
  return { geometry: k.geometry(), items: Float64Array.from(items) };
}

function show(t, it, on) {
  // blank or restore this building's triangles in the far mesh
  const ix = t.far.geometry.index;
  if (on) ix.array.set(it.keep, it.start);
  else {
    it.keep = ix.array.slice(it.start, it.start + it.count);
    ix.array.fill(0, it.start, it.start + it.count);
  }
  ix.addUpdateRange(it.start, it.count);
  ix.needsUpdate = true;
}

export function refine(tiles, me, budget = 3) {
  const want = [];
  let trees = false;
  for (const t of tiles.values()) {
    if (!t.g || !t.items) continue;
    const x = me.x - t.i * SIZE,
      y = me.y - t.j * SIZE;
    if (!trees) trees = t.trees.update(x, y); // one tile's trees per frame
    if (Math.hypot(Math.max(0, -x, x - SIZE), Math.max(0, -y, y - SIZE)) > DROP + 60 && !t.close) continue;
    for (const it of t.items) {
      const d = Math.hypot(it.x - x, it.y - y) - it.reach;
      if (it.mesh && d > DROP) {
        it.mesh.removeFromParent();
        it.mesh.geometry.dispose();
        it.mesh = null;
        t.close--;
        show(t, it, true);
      } else if (!it.mesh && d < NEAR) want.push([d, t, it]);
    }
  }
  if (!want.length) return;
  want.sort((a, b) => a[0] - b[0]);
  const end = performance.now() + budget;
  for (const [, t, it] of want) {
    const k = new Kit(4096),
      { draw, spec } = t.design(it.n);
    draw(k, spec, true);
    it.mesh = k.mesh();
    if (!it.mesh) continue;
    t.g.add(it.mesh);
    t.close++;
    show(t, it, false);
    if (performance.now() > end) break;
  }
}
