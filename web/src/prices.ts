// Typical home values and rents where the rider is. These describe an area; they are not prices of actual homes.
import { gz } from './net.ts';
import { around } from './files.ts';
import { DATA, county } from './town.ts';
import { world } from './world.ts';
import { on } from './sources.ts';
import { unpack } from './minimap.ts';
export const inRing = (p, x, y) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0])
      c = !c;
  return c;
};
export const dollars = (n) =>
  n == null
    ? '\u2013'
    : n >= 1e6
      ? `$${(n / 1e6).toFixed(2)}M`
      : n >= 1e4
        ? `$${Math.round(n / 1e3)}K`
        : `$${n.toLocaleString('en-US')}`;
export let prices = null;
export async function loadPrices() {
  if (county) world.idx.zips = (await around()).zips || {};
  if (!on('prices') || prices) return prices;
  const d = county ? (await around()).prices : await gz(DATA + 'prices.json.gz').catch(() => null);
  if (d) prices = { ...d, areas: d.areas.map(([value, rent, rings]) => ({ value, rent, rings: rings.map(unpack) })) };
  return prices;
}
export const areaAt = (x, y) => prices?.areas.find((a) => a.rings.filter((r) => inRing(r, x, y)).length % 2 === 1);
