// Near and far versions. Every building is in its tile's far mesh; close to the rider it is swapped for a detailed one.
// Detailed ones are built a few at a time, inside a small time budget, so nothing stutters.
import {S as SIZE} from '../tile-mesh.js';
import {Kit} from './kit.js';

const NEAR = 120, DROP = 145;

// list: [{draw, spec}]. Returns {mesh, items}; items is what refine() works on.
export function farMesh(list) {
  const k = new Kit(8192), items = [];
  for (const {draw, spec} of list) { const start = k.m; draw(k, spec, false); items.push({draw, spec, x: spec.cx ?? spec.x, y: spec.cy ?? spec.y, start, count: k.m - start, mesh: null}); }
  const mesh = k.mesh(); return {mesh, items};
}

function show(t, it, on) { // blank or restore this building's triangles in the far mesh
  const ix = t.far.geometry.index;
  if (on) ix.array.set(it.keep, it.start); else { it.keep = ix.array.slice(it.start, it.start + it.count); ix.array.fill(0, it.start, it.start + it.count); }
  ix.addUpdateRange(it.start, it.count); ix.needsUpdate = true;
}

export function refine(tiles, me, budget = 3) {
  const want = []; let trees = false;
  for (const t of tiles.values()) {
    if (!t.g || !t.items) continue;
    const x = me.x - t.i * SIZE, y = me.y - t.j * SIZE;
    if (!trees) trees = t.trees.update(x, y); // one tile's trees per frame
    if (Math.hypot(Math.max(0, -x, x - SIZE), Math.max(0, -y, y - SIZE)) > DROP + 60 && !t.close) continue;
    for (const it of t.items) {
      const d = Math.hypot(it.x - x, it.y - y) - it.spec.reach;
      if (it.mesh && d > DROP) { it.mesh.removeFromParent(); it.mesh.geometry.dispose(); it.mesh = null; t.close--; show(t, it, true); }
      else if (!it.mesh && d < NEAR) want.push([d, t, it]);
    }
  }
  if (!want.length) return;
  want.sort((a, b) => a[0] - b[0]);
  const end = performance.now() + budget;
  for (const [, t, it] of want) {
    const k = new Kit(4096); it.draw(k, it.spec, true); it.mesh = k.mesh(); if (!it.mesh) continue;
    t.g.add(it.mesh); t.close++; show(t, it, false);
    if (performance.now() > end) break;
  }
}
