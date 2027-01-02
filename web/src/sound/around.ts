// What is near the rider that makes a sound, and what is under their feet. Looked up a few times a second, one kind at a time, in the squares
// that are loaded. Everything is written into the same few objects.
import type { Tile } from '../types.ts';
import type { World } from './ears.ts';
const S = 512, // metres along a square
  CELLS = 256, // trees stand on a grid of so many
  WET = 32; // and water is known for so many spots, see water.ts
export const TREES = 90, // metres
  WATER = 260,
  SHOPS = 90;
export type Under = 'street' | 'grass' | 'sand' | 'snow' | 'roof' | 'water';
export interface Near {
  trees: number; // how many
  perches: Float64Array; // x and y of some of them, chosen at random
  water: { x: number; y: number; d: number; sea: boolean }; // the closest. d: metres to it, Infinity for none
  shops: { n: number; x: number; y: number }; // how many, and the middle of them
  under: Under;
}
export const PERCHES = 6;
// The places where people stand about, by their kind in the map.
const OPEN = new Set(['shop', 'restaurant', 'fast_food', 'cafe', 'bar', 'pub', 'ice_cream']);
// How far a spot is from a street of a square, squared, as long as it is less than `best`.
function offStreet(t: Tile, x: number, y: number, best: number) {
  let least = best;
  for (const [, path] of t.roads ?? [])
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1],
        dx = path[i][0] - ax,
        dy = path[i][1] - ay,
        l = dx * dx + dy * dy,
        u = l ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l)) : 0,
        ex = x - ax - dx * u,
        ey = y - ay - dy * u;
      least = Math.min(least, ex * ex + ey * ey);
    }
  return least;
}
export function around({ me, tiles, shown, city }: World, rand = Math.random) {
  const near: Near = {
    trees: 0,
    perches: new Float64Array(PERCHES * 2),
    water: { x: 0, y: 0, d: Infinity, sea: false },
    shops: { n: 0, x: 0, y: 0 },
    under: 'street',
  };
  const gap = (t: Tile) => Math.max(t.i * S - me.x, me.x - t.i * S - S, t.j * S - me.y, me.y - t.j * S - S, 0);
  // Each tree has the same chance to be one of the perches, however many there are.
  function trees() {
    let n = 0;
    for (const t of tiles.values()) {
      const cells = t.cells;
      if (!cells || !t.g || gap(t) > TREES) continue;
      const x0 = t.i * S - me.x + 1,
        y0 = t.j * S - me.y + 1;
      for (let i = 0; i + 1 < cells.length; i += 2) {
        const dx = x0 + (cells[i] * S) / CELLS,
          dy = y0 + (cells[i + 1] * S) / CELLS;
        if (dx * dx + dy * dy > TREES * TREES) continue;
        const k = n < PERCHES ? n : Math.floor(rand() * (n + 1));
        n++;
        if (k >= PERCHES) continue;
        near.perches[k * 2] = me.x + dx;
        near.perches[k * 2 + 1] = me.y + dy;
      }
    }
    near.trees = n;
  }
  function water() {
    const { water: w } = near;
    let best = WATER * WATER;
    w.d = Infinity;
    for (const t of tiles.values()) {
      if (!t.wet || !t.g || gap(t) > WATER) continue;
      const step = S / WET,
        x0 = t.i * S + step / 2 - me.x,
        y0 = t.j * S + step / 2 - me.y;
      for (let n = 0; n < t.wet.length; n++) {
        if (!t.wet[n]) continue;
        const dx = x0 + (n % WET) * step,
          dy = y0 + Math.floor(n / WET) * step,
          d = dx * dx + dy * dy;
        if (d >= best) continue;
        best = d;
        w.x = me.x + dx;
        w.y = me.y + dy;
        w.sea = !!t.sea;
      }
    }
    if (best < WATER * WATER) w.d = Math.sqrt(best);
  }
  function shops() {
    const { shops: s } = near;
    let n = 0,
      x = 0,
      y = 0;
    for (const t of tiles.values()) {
      if (!t.places || !t.g || gap(t) > SHOPS) continue;
      for (const p of t.places) {
        if (!OPEN.has(p.cat ?? '')) continue;
        const dx = p.x - me.x,
          dy = p.y - me.y;
        if (dx * dx + dy * dy > SHOPS * SHOPS) continue;
        n++;
        x += dx;
        y += dy;
      }
    }
    s.n = n;
    s.x = me.x + (n ? x / n : 0);
    s.y = me.y + (n ? y / n : 0);
  }
  // Streets come first: a bridge is one too. Sand and grass are a guess from what is close.
  function under(): Under {
    if (me.floor > 0) return 'roof';
    const t = tiles.get(`${Math.floor(me.x / S)}_${Math.floor(me.y / S)}`);
    if (shown().weather === 'snow') return 'snow';
    if (!t) return 'grass';
    const x = me.x - t.i * S,
      y = me.y - t.j * S;
    if (offStreet(t, x, y, 100) < 64) return 'street';
    if (t.wet?.[Math.floor((y / S) * WET) * WET + Math.floor((x / S) * WET)]) return 'water';
    if (near.water.sea && near.water.d < 45) return 'sand';
    return city() && near.trees < 25 ? 'street' : 'grass';
  }
  const turns = [
    trees,
    water,
    shops,
    () => {
      near.under = under();
    },
  ];
  let turn = 0;
  return {
    near,
    // One kind at a time. Four calls see everything.
    look: () => {
      turns[turn++ % turns.length]();
    },
  };
}
