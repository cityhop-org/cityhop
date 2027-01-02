// No tree on the roof of a building that reaches over from the next square. A square is shaped alone, in a worker, and there a trunk keeps clear
// of its own buildings only. A large hotel or a hall stands on several squares. So whenever a square comes, it and the ones around it
// are looked at together, before anyone sees it.
import type { Point, Tile } from './types.ts';
import { insideAny } from './real-trees.ts';
import { S } from './tile-mesh.ts';
import { built, tiles } from './world.ts';
// The outlines of a square that reach beyond it, as they are in the square a, b further on.
const reaching = (t: Tile, a: number, b: number) =>
  (t.outlines ?? []).flatMap((P) =>
    P?.some(([x, y]) => x < 0 || y < 0 || x > S || y > S) ? [P.map(([x, y]): Point => [x - a * S, y - b * S])] : [],
  );
export function clearRoofs(t: Tile, all: Map<string, Tile>) {
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++) {
      const q = a || b ? all.get(`${t.i + a}_${t.j + b}`) : undefined;
      if (!q?.g) continue;
      const over = reaching(t, a, b),
        here = reaching(q, -a, -b);
      if (over.length) q.trees?.drop(insideAny(over));
      if (here.length) t.trees?.drop(insideAny(here));
    }
}
export function roofTrees() {
  built.push((t) => {
    clearRoofs(t, tiles);
  });
  for (const t of tiles.values()) if (t.g) clearRoofs(t, tiles);
}
