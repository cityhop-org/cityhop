import type { PointsSource } from './formats.ts';
import type { Point, Spot } from './types.ts';
// A row in the list of the search box. A click goes to `point`, or does `go`, or opens `href`, or asks for `ask`. county: for rows from streets.ts.
export interface Found {
  name: string;
  title: string;
  sub: string;
  kind: string;
  point?: Spot;
  go?: () => string | undefined; // what went wrong, if anything
  href?: string;
  ask?: string;
  county?: string;
  here?: boolean; // a zip code of the town you are in
  fit?: number; // how well an address fits, see fit() in addresses.ts
  without?: number | boolean; // a street whose house number is not on record
  how?: string; // of an address: 'exact', or 'about here' when it is worked out from a range
  twin?: boolean; // the same address is in two places, so a person has to choose
  from?: PointsSource; // who published an exact one
  similar?: boolean; // only a name that looks like it
}
const words: Record<string, string | undefined> = {
  rd: 'road',
  ave: 'avenue',
  ln: 'lane',
  ct: 'court',
  cir: 'circle',
  st: 'street',
  dr: 'drive',
  pl: 'place',
  trl: 'trail',
  pkwy: 'parkway',
  blvd: 'boulevard',
  ter: 'terrace',
  sq: 'square',
  way: 'way',
};
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => words[w] || w)
    .join(' ');
export function searchIndex(destinations: Record<string, Spot>, streets: Record<string, Spot>) {
  const entries = Object.entries({ ...destinations, ...streets }).map(([name, point]) => ({
    name,
    point,
    key: normalize(name),
  }));
  return (query: string) => {
    const q = normalize(query);
    if (!q) return [];
    const exact: typeof entries = [],
      prefix: typeof entries = [],
      other: typeof entries = [];
    for (const row of entries) {
      if (row.key === q) exact.push(row);
      else if (row.key.startsWith(q)) prefix.push(row);
      else if (!/^\d/.test(q) && row.key.includes(q)) other.push(row);
    }
    return [...exact, ...prefix, ...other].slice(0, 12);
  };
}
export function insideTown(x: number, y: number, rings: Point[][]) {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[i],
        [c, d] = ring[j];
      if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) inside = !inside;
    }
  return inside;
}
// '3003 Carlsbad Bl' to 'Carlsbad Bl': most places have no house numbers yet, so take people to the street.
export const withoutNumber = (q: string) => (/^\d+\s+\S/.test(q) ? q.replace(/^\d+\s+/, '') : '');
