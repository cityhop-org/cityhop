// Places people recognise by shape (kind 4 in the tiles). One file per family; each has plan() and draw() like buildings/.
import type { Draw, Kit } from '../buildings/kit.ts';
import type { PlaceBuilding } from '../formats.ts';
import type { Planned } from '../tile-shape.ts';
import type { Ground, Point, Site } from '../types.ts';
import { T, accent, mainRect, loc } from './common.ts';
import type { Frame, PlaceSite, Pumps } from './common.ts';
import * as canopy from './canopy.ts';
import * as shops from './shops.ts';
import * as church from './church.ts';
import * as parking from './parking.ts';
import * as civic from './civic.ts';
import * as rooms from './rooms.ts';
import * as tower from './tower.ts';
import * as offices from './offices.ts';

// A place that is planned: what its file decided, the type, and how to draw it.
export interface Placed extends Planned {
  place: string;
  draw: Draw;
}
// The light on the ground under a lit roof: L by D metres around the middle of R.
export interface Pool {
  R: Frame;
  L: number;
  D: number;
}
type Planner = (P: Point[], e: PlaceBuilding, n: number, tile: PlaceSite) => Placed | null;
// Each file has a plan of its own type, which only its own draw() can read, so the two are tied together here.
const file =
  <S extends Planned>(kit: {
    plan: (P: Point[], e: PlaceBuilding, n: number, tile: PlaceSite) => S | null;
    draw: (k: Kit, S: S, near: boolean) => void;
  }): Planner =>
  (P, e, n, tile) => {
    const S = kit.plan(P, e, n, tile);
    return (
      S && {
        ...S,
        place: e[4],
        draw: (k, near) => {
          kit.draw(k, S, near);
        },
      }
    );
  };
const FILE: Record<string, Planner | undefined> = {
  canopy: file(canopy),
  roof: file(canopy),
  store: file(shops),
  fast_food: file(shops),
  bank: file(shops),
  market: file(shops),
  church: file(church),
  worship: file(church),
  parking: file(parking),
  school: file(civic),
  fire_station: file(civic),
  hotel: file(rooms),
  flats: file(rooms),
  tower: file(tower),
  brick_office: file(offices),
};
export const PLACE = 4;

// entry: [height, 4, roof, outline, type, name, signs, drive-through]. P: the outline in tile metres. tile: see tile-mesh.ts.
// Returns null for a type this viewer does not know, so the caller can draw a plain block.
export function plan(P: Point[], entry: PlaceBuilding, n: number, tile: Site) {
  return FILE[entry[4]]?.(P, entry, n, { ...tile, canopy: (Q) => nearCanopy(Q, tile) }) ?? null;
}
export const draw = (k: Kit, S: Placed, near: boolean) => {
  S.draw(k, near);
};

function nearCanopy(P: Point[], tile: Site) {
  // the pump roof a station's store belongs to
  let best: Pumps | null = null,
    bd = 60;
  tile.entries.forEach((b, i) => {
    if (b[1] !== PLACE || b[4] !== 'canopy') return;
    const Q = tile.outlines[i],
      R = Q && mainRect(Q);
    if (!R) return;
    const d = Math.hypot(R.cx - P[0][0], R.cy - P[0][1]),
      mid = (j: 0 | 1) => Q.reduce((s, q) => s + q[j], 0) / Q.length;
    if (d < bd) {
      bd = d;
      best = { x: R.cx, y: R.cy, accent: accent(mid(0), mid(1)) };
    }
  });
  return best;
}

// One pool of light, as corners that fade out towards the edge.
function addPool({ R, L, D }: Pool, ground: Ground, pos: number[], col: number[], idx: number[]) {
  const nx = Math.ceil(L / 3),
    ny = Math.ceil(D / 3),
    n0 = pos.length / 3;
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const a = (i / nx) * 2 - 1,
        b = (j / ny) * 2 - 1,
        p = loc(R, (a * L) / 2, (b * D) / 2),
        v = Math.min(1, ((1 - Math.abs(a)) * L) / 14) * Math.min(1, ((1 - Math.abs(b)) * D) / 14) * 0.3;
      pos.push(p[0], ground(...p) + 0.24, -p[1]);
      col.push(v, v * 0.97, v * 0.88);
      if (i < nx && j < ny) {
        const m = n0 + j * (nx + 1) + i;
        idx.push(m, m + 1, m + nx + 2, m, m + nx + 2, m + nx + 1);
      }
    }
}
// The shape of the light under its lit roofs. A spec asks for it with pool: {R, L, D}, a rectangle in tile metres.
// more: adds light of its own, as corners, colours and triangles.
export function pools(specs: Planned[], ground: Ground, more?: (pos: number[], col: number[], idx: number[]) => void) {
  const pos: number[] = [],
    col: number[] = [],
    idx: number[] = [];
  for (const { pool } of specs) if (pool) addPool(pool, ground, pos, col, idx);
  more?.(pos, col, idx);
  if (!idx.length) return null;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
