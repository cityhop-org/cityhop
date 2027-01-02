// Near and far versions. Every building is in its tile's far mesh; close to the rider it is swapped for a detailed one.
// Detailed ones are built a few at a time, inside a small time budget, so nothing stutters.
import { S as SIZE } from '../tile-shape.ts';
import { onlyOnChip } from '../chip.ts';
import { light } from '../device.ts';
import { Kit } from './kit.ts';
import type { Built } from '../tile-shape.ts';
import type { Item, Rider, Tile } from '../types.ts';

const NEAR = 120,
  DROP = 145,
  // Corners of a building's triangles in the far mesh. A tower with more, 2,000 windows or so, can take up to 1,000,000 from close by: 40 MB and
  // several frames at once. A light device keeps its plain version, see device.ts.
  HUGE = light ? 20000 : Infinity;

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

// Takes the detailed version of a building away again.
function drop(t: Tile, it: Item, mesh: NonNullable<Item['mesh']>) {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  it.mesh = null;
  t.close = (t.close ?? 0) - 1;
  show(t, it, true);
}
// Takes a building away altogether, or gives it back: parts.ts draws some in another way.
export function hide(t: Tile, it: Item, gone: boolean) {
  if (it.mesh) drop(t, it, it.mesh);
  it.gone = gone;
  show(t, it, !gone);
}
// Called with each detailed version that is made, once something colors the homes: see paint.ts.
export const raised: { tell: ((t: Tile, it: Item) => void) | null } = { tell: null };
// Builds the detailed version of a building. False when there is nothing to build.
function raise(t: Tile, it: Item) {
  const k = new Kit(4096),
    built = t.design?.(it.n);
  if (!built) return false;
  built.draw(k, true);
  it.mesh = k.mesh();
  if (!it.mesh) return false;
  onlyOnChip(it.mesh.geometry);
  t.g?.add(it.mesh);
  t.close = (t.close ?? 0) + 1;
  show(t, it, false);
  raised.tell?.(t, it);
  return true;
}

type Wanted = [far: number, t: Tile, it: Item];
// Drops what is now far from x, y in this square, and lists what came near.
function sift(t: Tile, items: Item[], x: number, y: number, want: Wanted[]) {
  if (Math.hypot(Math.max(0, -x, x - SIZE), Math.max(0, -y, y - SIZE)) > DROP + 60 && !t.close) return;
  for (const it of items) {
    const d = Math.hypot(it.x - x, it.y - y) - it.reach;
    if (it.mesh && d > DROP) drop(t, it, it.mesh);
    else if (!it.mesh && !it.gone && d < NEAR && it.count < HUGE) want.push([d, t, it]);
  }
}

export function refine(tiles: Map<string, Tile>, me: Pick<Rider, 'x' | 'y'>, budget = 3) {
  const want: Wanted[] = [];
  let trees = false;
  for (const t of tiles.values()) {
    if (!t.g || !t.items) continue;
    const x = me.x - t.i * SIZE,
      y = me.y - t.j * SIZE;
    if (!trees && t.trees) trees = t.trees.update(x, y); // one tile's trees per frame
    sift(t, t.items, x, y, want);
  }
  if (!want.length) return;
  want.sort((a, b) => a[0] - b[0]);
  const end = performance.now() + budget;
  for (const [, t, it] of want) if (raise(t, it) && performance.now() > end) break;
}
