// Typical home values and rents where the rider is. These describe an area; they are not prices of actual homes.
import { isPrices } from './formats.ts';
import type { AroundFile, PricesFile } from './formats.ts';
import type { Point } from './types.ts';
import { gz } from './net.ts';
import { DATA } from './town.ts';
import { now } from './county.ts';
import { around } from './files.ts';
import { index } from './world.ts';
import { on } from './sources.ts';
import { unpack } from './minimap.ts';
export const inRing = (p: Point[], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0])
      c = !c;
  return c;
};
export function dollars(n: number | null | undefined) {
  if (n == null) return '\u2013';
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  return n >= 1e4 ? `$${Math.round(n / 1e3)}K` : `$${n.toLocaleString('en-US')}`;
}
export interface Area {
  value: number | null;
  rent: number | null;
  rings: Point[][];
}
export interface Prices extends Omit<PricesFile, 'areas'> {
  areas: Area[];
}
export let prices: Prices | null = null;
let from: string | null = null; // the county they are of
export async function loadPrices() {
  const code = now.county,
    a = code ? await around(code) : null;
  if (a) learnAround(a);
  if (!on('prices') || (prices && from === code)) return prices;
  const d = a ? a.prices : await gz(DATA + 'prices.json.gz', isPrices).catch(() => null);
  if (code !== now.county) return prices; // they rode on in the meantime
  from = code;
  if (!d) prices = null;
  else
    prices = {
      ...d,
      zips: { ...prices?.zips, ...d.zips },
      areas: d.areas.map(([value, rent, rings]) => ({ value, rent, rings: rings.map(unpack) })),
    };
  return prices;
}
// Zip codes of a county beside this one too: both sides of a line can be looked at from either.
export function learnAround({ zips, prices: more }: AroundFile) {
  Object.assign(index().zips, zips);
  if (prices && more) prices = { ...prices, zips: { ...more.zips, ...prices.zips } };
}
export const areaAt = (x: number, y: number) =>
  prices?.areas.find((a) => a.rings.filter((r) => inRing(r, x, y)).length % 2 === 1);
