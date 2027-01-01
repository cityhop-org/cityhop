// Where planting and small things stand that no map has: hedges, flowering trees, pines, car park islands, lamp posts, parked cars.
// They are estimated. Rules place them, always in the same spot, and keep them off roads, driveways, paths and doors. Worked out with the
// rest of a square, in a worker. garden.js draws what is close by.
import {at} from './buildings/kit.js';
import {nearest, inside} from './buildings/footprint.js';
import {here} from './buildings/region.js';
import {paved} from './materials.js';
const SIZE = 512, UNIT = 1.2;
const dice = (x, y, n = 0) => { const v = Math.sin(Math.round(x * 2) * 12.9898 + Math.round(y * 2) * 78.233 + n * 37.719) * 43758.5453; return v - Math.floor(v); };

// Townhouses are kept as rows and not outlines, so their footprint comes from the row.
export const row = s => s.homes && s.F ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const x = a * s.reach, y = b * s.F; return [s.x + x * s.u[0] - y * s.u[1], s.y + x * s.u[1] + y * s.u[0]]; }) : null;
// What stands where in one tile: {kind: [[x, y, turn, size, tint], ...]} in tile metres. c is what tile-mesh.js knows about the tile.
export function plan(c, specs, {south = true, city = false} = {}) {
  const out = {bed: [], hedge: [], shrub: [], island: [], lamp: [], sedan: [], suv: [], bloom: [], pine: []}, drives = pieces(c.drives);
  const rows = specs.map(row).filter(Boolean), solid = (x, y, me) => c.solid(x, y, me) || rows.some(P => inside(P, x, y));
  const ways = [...c.streets, ...c.lanes, ...drives, ...c.paths], off = (x, y, r) => !ways.some(s => { const f = Math.max(0, Math.min(1, ((x - s.x) * s.dx + (y - s.y) * s.dy) / s.l2)), a = x - s.x - s.dx * f, b = y - s.y - s.dy * f; return a * a + b * b < (s.w / 2 + r) ** 2; });
  // Free ground: inside the tile, r metres from every way and building, and off the car parks.
  const free = (x, y, r, me) => x > 1 && y > 1 && x < SIZE - 1 && y < SIZE - 1 && !solid(x, y, me) && (r < 1 || ![0, 1, 2, 3].some(i => solid(x + [r, 0, -r, 0][i], y + [0, r, 0, -r][i], me))) && off(x, y, r) && !(c.aisles.length && nearest(c.aisles, x, y, 8.7 + r));
  const stalls = (c.stalls || []).filter(([x, y, ox, oy]) => [-1.7, 0, 1.7].every(d => off(x + ox * d, y + oy * d, .7))), tree = (kind, x, y, r) => { if (!free(x, y, r) || out[kind].some(q => Math.hypot(q[0] - x, q[1] - y) < 4)) return false; out[kind].push([x, y, dice(x, y, 3) * 6.28, dice(x, y, 4), dice(x, y, 5)]); return true; };
  if (!city) for (const s of specs) {
    const cx = s.cx ?? s.x, cy = s.cy ?? s.y, beds = s.beds || (s.edges && !s.shop && s.P && s.H < 16 ? s.edges.filter(e => e.front && e.l > 6).map(e => ({W: e.W, l: e.l, front: true, no: e.ops.filter(o => o.t !== 'window').map(o => [o.s0 - 1, o.s1 + 1])})) : []);
    for (const {W, l, front, no} of beds) {
      const n = Math.floor((l - .6) / UNIT), turn = Math.atan2(W.dy, W.dx);
      for (let i = 0; i < n; i++) {
        const a = (l - n * UNIT) / 2 + (i + .5) * UNIT, [x, y] = at(W, a, 0, .75); if (no.some(([p, q]) => a > p - .6 && a < q + .6) || !free(x, y, .6)) continue;
        // Long runs of hedge with round shrubs between them. The back gets less.
        const run = dice(W.x + Math.floor(i / 5) * 7, W.y, 1); if (!front && run < .45) continue;
        out.bed.push([x, y, turn, 1, 0]); if (run < .78) out.hedge.push([x, y, turn, .85 + .2 * dice(W.x, W.y), dice(W.x, W.y, 2)]); else out.shrub.push([x, y, dice(x, y) * 6, .8 + .4 * dice(x, y, 1), dice(x, y, 2)]);
      }
      if (front && s.beds) for (const a of [1, l - 1, ...(l > 30 ? [l / 2] : [])]) { const [x, y] = at(W, a, 0, 6.6); if (dice(x, y, 7) < .75) tree('bloom', x, y, 1); }
    }
    // A house: sometimes a flowering tree in front and, in the South, tall pines behind it.
    const home = s.u && s.reach, fx = home ? s.u[1] * (s.F ? -1 : 1) : 0, fy = home ? -s.u[0] * (s.F ? -1 : 1) : 0, d = s.F ? s.F : s.reach;
    if (home && dice(cx, cy, 8) < .3) tree('bloom', cx + fx * (d + 3) - fy * 4, cy + fy * (d + 3) + fx * 4, 1.2);
    if (south && (home || s.beds)) { const N = s.N, bx = home ? -fx : -N.uy, by = home ? -fy : N.ux, b = home ? d : N.D / 2, w = home ? s.reach : N.L / 2, n = Math.round(dice(cx, cy, 9) * (s.beds ? 6 : 3)); for (let i = 0; i < n; i++) { const o = (dice(cx, cy, 10 + i) * 2 - 1) * w, q = b + 3 + dice(cx, cy, 20 + i) * 7; tree('pine', cx + bx * q - by * o, cy + by * q + bx * o, 1.5); } }
    // Lamp posts along the lanes beside small offices.
    if (s.beds) for (const e of c.lanes) { const l = Math.sqrt(e.l2); for (let a = 12; a < l; a += 26) { const x = e.x + e.dx * a / l - e.dy / l * (e.w / 2 + .9), y = e.y + e.dy * a / l + e.dx / l * (e.w / 2 + .9); if (Math.hypot(x - cx, y - cy) < s.reach + 30 && free(x, y, .35) && !out.lamp.some(q => Math.hypot(q[0] - x, q[1] - y) < 18)) out.lamp.push([x, y, 0, 1, 0]); } }
  }
  // Car parks: a planted island at the end of a row, cars in about four stalls of ten.
  const taken = [], room = (x, y, ox, oy) => !taken.some(q => { const a = x - q[0], b = y - q[1], d = Math.hypot(a, b); return d < 2.5 || d < 4.9 && Math.abs(a * ox + b * oy) > Math.abs(a * oy - b * ox); });
  for (const [x, y, ox, oy, end] of stalls) if (end && !city && room(x, y, ox, oy)) { taken.push([x, y]); out.island.push([x, y, Math.atan2(oy, ox), 1, 0]); const k = dice(x, y, 1); if (k < .3) out.lamp.push([x, y, 0, 1.25, 0]); else if (k < .75) out.bloom.push([x, y, k * 9, .1 + k * .5, dice(x, y, 5)]); else out.shrub.push([x, y, 0, 1.2, k]); }
  for (const [x, y, ox, oy, end] of stalls) if ((!end || city) && dice(x, y, 6) < .42 && room(x, y, ox, oy)) { taken.push([x, y]); const k = dice(x, y, 2), back = dice(x, y, 3) < .2 ? Math.PI : 0; out[k < .5 ? 'sedan' : 'suv'].push([x, y, Math.atan2(oy, ox) + back, 1, dice(x, y, 4)]); }
  return out;
}

// The same as rows of six numbers for each kind, x, y, ground, turn, size and tint, which pass between threads without a copy.
const pieces = list => list.flatMap(([P, w]) => P.slice(1).map((q, i) => ({x: P[i][0], y: P[i][1], dx: q[0] - P[i][0], dy: q[1] - P[i][1], l2: (q[0] - P[i][0]) ** 2 + (q[1] - P[i][1]) ** 2, w}))).filter(s => s.l2 > .01);
export function planted(ctx, specs, paths) {
  const all = plan({...ctx, paths: pieces(paths)}, specs, {south: here === null, city: !!paved.value}), out = {};
  for (const [kind, list] of Object.entries(all)) if (list.length) out[kind] = Float32Array.from(list.flatMap(([x, y, a, size, tint]) => [x, y, ctx.ground(x, y), a, size, tint]));
  return out;
}
