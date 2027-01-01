// Places people recognise by shape (kind 4 in the tiles). One file per family; each has plan() and draw() like buildings/.
import { T, accent, mainRect, loc } from './common.js';
import * as canopy from './canopy.js';
import * as shops from './shops.js';
import * as church from './church.js';
import * as parking from './parking.js';
import * as civic from './civic.js';
import * as rooms from './rooms.js';
import * as tower from './tower.js';
import * as offices from './offices.js';

const FILE = {
  canopy,
  roof: canopy,
  store: shops,
  fast_food: shops,
  bank: shops,
  market: shops,
  church,
  worship: church,
  parking,
  school: civic,
  fire_station: civic,
  hotel: rooms,
  flats: rooms,
  tower,
  brick_office: offices,
};
export const PLACE = 4;

// entry: [height, 4, roof, outline, type, name, signs, drive-through]. P: the outline in tile metres. tile: see tile-mesh.js.
// Returns null for a type this viewer does not know, so the caller can draw a plain block.
export function plan(P, entry, n, tile) {
  const kit = FILE[entry[4]];
  if (!kit) return null;
  const S = kit.plan(P, entry, n, { ...tile, canopy: (Q) => nearCanopy(Q, tile) });
  if (S) {
    S.kit = kit;
    S.place = entry[4];
  }
  return S;
}
export const draw = (k, S, near) => S.kit.draw(k, S, near);

function nearCanopy(P, tile) {
  // the pump roof a station's store belongs to
  let best = null,
    bd = 60;
  tile.entries.forEach((b, i) => {
    if (b[1] !== PLACE || b[4] !== 'canopy') return;
    const R = mainRect(tile.outlines[i]),
      d = R && Math.hypot(R.cx - P[0][0], R.cy - P[0][1]),
      Q = tile.outlines[i],
      c = [0, 1].map((j) => Q.reduce((s, q) => s + q[j], 0) / Q.length);
    if (R && d < bd) {
      bd = d;
      best = { x: R.cx, y: R.cy, accent: accent(...c) };
    }
  });
  return best;
}

// The shape of the light under its lit roofs. A spec asks for it with pool: {R, L, D}, a rectangle in tile metres.
export function pools(specs, ground) {
  const pos = [],
    col = [],
    idx = [];
  for (const { pool } of specs)
    if (pool) {
      const nx = Math.ceil(pool.L / 3),
        ny = Math.ceil(pool.D / 3),
        n0 = pos.length / 3;
      for (let j = 0; j <= ny; j++)
        for (let i = 0; i <= nx; i++) {
          const a = (i / nx) * 2 - 1,
            b = (j / ny) * 2 - 1,
            p = loc(pool.R, (a * pool.L) / 2, (b * pool.D) / 2),
            v = Math.min(1, ((1 - Math.abs(a)) * pool.L) / 14) * Math.min(1, ((1 - Math.abs(b)) * pool.D) / 14) * 0.3;
          pos.push(p[0], ground(...p) + 0.24, -p[1]);
          col.push(v, v * 0.97, v * 0.88);
          if (i < nx && j < ny) {
            const m = n0 + j * (nx + 1) + i;
            idx.push(m, m + 1, m + nx + 2, m, m + nx + 2, m + nx + 1);
          }
        }
    }
  if (!idx.length) return null;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
