// The trees of the X-ray view, one by one: those of a square are drawn as one mesh, and some are real while others are filled in by us.
// A picture of 256 x 256 spots says which, and each tree looks up its own by where it stands.
import type { Tile } from './types.ts';
import type { Kind, Known } from './origins.ts';
import { treeOf } from './origins.ts';
import * as T from '../vendor/three.module.min.js';
import { S } from './tile-mesh.ts';
const N = 256;
// By spot: 1 for a real tree. null when all trees of the square are from the same kind of source.
function spots(t: Tile, k: Known) {
  if (!k.origins || treeOf(k, true) === treeOf(k, false)) return null;
  const out = new Uint8Array(N * N),
    cells = t.cells ?? [];
  for (let i = 0; i < k.origins[1]; i++) out[cells[i * 2 + 1] * N + cells[i * 2]] = 1;
  return out;
}
interface Grove {
  t: Tile;
  real: Uint8Array | null;
  picture?: T.DataTexture;
  coats: Map<boolean, T.Material>; // by whether it is for the leaves close by
}
// paint: makes a material in two colours, by that picture.
export function groves(paint: (picture: T.Texture, leafy: boolean) => T.Material) {
  const all = new Map<Tile, Grove>();
  const of = (t: Tile, k: Known) => {
    let g = all.get(t);
    if (!g) all.set(t, (g = { t, real: spots(t, k), coats: new Map() }));
    return g;
  };
  const wash = (g: Grove) => {
    g.picture?.dispose();
    for (const m of g.coats.values()) m.dispose();
  };
  return {
    // null: one colour will do.
    coat(t: Tile, k: Known, leafy: boolean) {
      const g = of(t, k);
      if (!g.real) return null;
      const known = g.coats.get(leafy);
      if (known) return known;
      if (!g.picture) {
        const d = new Uint8Array(N * N * 4);
        g.real.forEach((r, i) => (d[i * 4] = r * 255));
        g.picture = new T.DataTexture(d, N, N);
        g.picture.needsUpdate = true;
      }
      const made = paint(g.picture, leafy);
      g.coats.set(leafy, made);
      return made;
    },
    // Whether the tree at this spot of the page is a real one.
    real(t: Tile, k: Known, x: number, y: number) {
      const g = of(t, k),
        a = Math.floor((x - t.i * S) / 2),
        b = Math.floor((y - t.j * S) / 2);
      return g.real?.[b * N + a] === 1;
    },
    kind(t: Tile, k: Known, x: number, y: number): Kind {
      return treeOf(k, this.real(t, k, x, y));
    },
    tidy(gone: (t: Tile) => boolean) {
      for (const g of all.values())
        if (gone(g.t)) {
          wash(g);
          all.delete(g.t);
        }
    },
    clear() {
      for (const g of all.values()) wash(g);
      all.clear();
    },
  };
}
