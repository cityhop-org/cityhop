// Finds an address, a town or a place anywhere in the US and says where it is, for someone's own places. The search box goes to what it finds,
// this only gives its spot. It asks for the same lists.
import type { UsPlaces } from './formats.ts';
import { isUsPlaces } from './formats.ts';
import type { Found } from './search.ts';
import type { Point } from './types.ts';
import { lookFor } from './anywhere.ts';
import { parse } from './addresses.ts';
import { landing, nationwide, nearSpot } from './cities.ts';
import { exactOf, namePiece, numbersOf, originOf, streetPiece } from './files.ts';
import { fullAddress } from './full-address.ts';
import { toLatLon } from './geo.ts';
import { gz } from './net.ts';
import { blend, everywhere } from './names.ts';
import { suggest } from './streets.ts';
export interface Hit {
  title: string;
  sub: string;
  ask?: string; // look for this instead
  at: Point;
  county: string;
}
const MANY = 6;
let us: Promise<UsPlaces> | null = null;
const lists = () =>
  (us ??= gz('us-places.json.gz', isUsPlaces).catch((e: unknown) => {
    us = null;
    throw e;
  }));
// Where a row of the search leads. null when it is no spot.
export async function hitOf(
  r: Found,
  origin: (county: string) => Promise<Point | null> = originOf,
): Promise<Hit | null> {
  const text = { title: r.title, sub: [r.sub, r.how].filter(Boolean).join(', ') };
  if (r.ask) return { ...text, ask: r.ask, at: [0, 0], county: '' };
  const link = r.href?.slice(Math.max(0, r.href.indexOf('?'))) ?? '',
    county = new URLSearchParams(link).get('town') ?? '';
  if (!/^\d{5}$/.test(county)) return null;
  const near = nearSpot(link);
  if (near) return { ...text, at: near, county };
  const spot = landing(link),
    from = spot && (await origin(county));
  return spot && from ? { ...text, at: toLatLon(spot[0], spot[1], from), county } : null;
}
async function rowsFor(q: string, d: UsPlaces, here: string): Promise<{ rows: Found[]; say: string }> {
  const streets = (s: string) => streetPiece(d.streets ?? '', s);
  if (fullAddress(q, d)) {
    const r = await lookFor(q, d, numbersOf, d.streets ? streets : undefined, exactOf);
    if (r?.found) return { rows: [r.found], say: '' };
    return { rows: r?.missing ?? [], say: 'That number is not on record. The closest we have:' };
  }
  if (parse(q)) {
    const r = d.streets ? await suggest(q, d, streets, here) : null;
    return { rows: r?.rows ?? [], say: r?.rows.length ? '' : 'Add the town or the zip code.' };
  }
  const towns = nationwide(d, q),
    found = /^\d+$/.test(q)
      ? null
      : await everywhere(
          q,
          d,
          { names: (m) => (s) => namePiece(m, s), streets: (m) => (s) => streetPiece(m, s) },
          here,
        );
  return { rows: blend(q, [], towns, found, MANY), say: '' };
}
// say: what stands above the list, or in place of it.
export async function lookup(q: string, here: string): Promise<{ hits: Hit[]; say: string }> {
  const { rows, say } = await rowsFor(q, await lists(), here),
    hits = (await Promise.all(rows.slice(0, MANY).map((r) => hitOf(r)))).filter((h) => h !== null);
  return { hits, say: hits.length || say ? say : 'Nothing by that name. Try the full address.' };
}
