// The second line of the home card: "Solana Beach, CA 92075". From the borders of towns that the small map has too, of the county the home
// stands in, which need not be the one this page was opened with. Outside any town it names the county.
import type { Box } from './map-labels.ts';
import type { Point } from './types.ts';
import { listOf, smallMap } from './files.ts';
import { countyAt, unpack } from './county.ts';
import { townAt } from './minimap.ts';
import { zipAt } from './geo.ts';
import { town } from './town.ts';
const STATES: Record<string, string | undefined> = { nyc: 'NY' }; // of a town that has its own map, without a list of a county
function boxOf(lines: Point[][]): Box {
  const xs = lines.flatMap((l) => l.map((p) => p[0])),
    ys = lines.flatMap((l) => l.map((p) => p[1]));
  const low = (v: number[]) => v.reduce((a, b) => Math.min(a, b), Infinity),
    high = (v: number[]) => v.reduce((a, b) => Math.max(a, b), -Infinity);
  return [low(xs), low(ys), high(xs), high(ys)];
}
export const line = (name: string, state: string, zip: string) =>
  [name && state ? `${name}, ${state}` : name, zip].filter((t) => t).join(' ');
export async function placeOf([x, y]: Point) {
  const code = countyAt(x, y),
    zip = zipAt(x, y),
    [map, land] = await Promise.all([smallMap(code), code ? listOf(code).catch(() => null) : null]),
    towns = (map?.cities ?? []).map(([n, , rings]) => {
      const l = rings.map(unpack);
      return { n, l, b: boxOf(l) };
    });
  return line(townAt(towns, x, y)?.n ?? land?.name ?? '', land?.state ?? STATES[town] ?? '', zip);
}
