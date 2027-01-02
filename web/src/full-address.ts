// Whether what someone types is a full address in the US, and where to look for it. Small, because the search box asks it with every letter.
// Finding the address is in anywhere.ts, which comes with the first one.
import type { PointsSource, UsPlaces, Zip } from './formats.ts';
import type { Found } from './search.ts';
import type { Address, Asked } from './addresses.ts';
import { parse } from './addresses.ts';
import { normalize } from './search.ts';
// Where to start looking: {number, street, zip, at: [county, lat, lon]}. null when this is not a full address, or not one we can place.
export interface Full extends Asked {
  at: Zip;
  like?: string;
}
export function fullAddress(q: string, { zips = {}, towns = [] }: UsPlaces): Full | null {
  const a = parse(q);
  if (!a) return null;
  const known: Record<string, Zip | undefined> = zips,
    here = known[a.zip];
  if (here) return { ...a, at: here };
  // No zip, or one that belongs to a single large building and is on no map: go by the town.
  const m = /^\s*\d+\s+[^,]+(?:,[^,]+)*?,\s*([^,]+?)[,\s]+([a-z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/i.exec(q);
  if (!m) return null;
  const name = normalize(m[1]),
    t = towns.find(([n, s]) => s === m[2].toUpperCase() && normalize(n) === name);
  if (!t) return null;
  const at: Zip = (name === 'new york' && known[10001]) || [t[2], t[3], t[4]];
  return { ...a, zip: '', like: a.zip, at };
} // mail to "New York, NY" goes to Manhattan
// What a row says about how sure its place is, and for an exact one who published it.
export const certainty = (h: Address, from?: PointsSource): Pick<Found, 'how' | 'twin' | 'from'> =>
  h.exact ? { how: h.twin ? `exact, ${h.twin}` : 'exact', twin: !!h.twin, from } : { how: 'about here' };
