// The homes someone saved, in this browser only: what is kept, how it is read back, and how many. Nothing here knows about the page or the map.
// A home is kept by where it stands, as latitude and longitude. Numbers in our files change when a map is built again, so none is kept.
import {
  between,
  fields,
  isBoolean,
  isNumber,
  isObject,
  isString,
  list as listOf,
  mending,
  mendFields,
  orNull,
  parsed,
  saved as whole,
  table,
  tuple,
} from './read.ts';
import type { Check, Of } from './read.ts';
export const KEY = 'cityhop-homes',
  VERSION = 1,
  MOST = 50,
  NOTE = 500; // letters in a note
const LONG = 160;
const short =
  (most: number): Check<string> =>
  (x): x is string =>
    isString(x) && x.length <= most;
const isText = short(LONG),
  isLat = between(-85, 85),
  isLon = between(-180, 180),
  isTime = between(0, 8.64e15);
// What was known, as the card said it. '' and null: not known. near: metres to the closest of each kind, see nearby.ts.
const SALE = fields({ price: isText, month: isText, unit: isText, doubt: isBoolean }),
  PARTS = {
    title: isText,
    about: isBoolean, // the title is an estimate
    kind: isText,
    guess: isBoolean, // the kind is one
    sale: orNull(SALE),
    typical: isText,
    rent: isText,
    built: isText,
    beds: isText,
    baths: isText,
    size: isText,
    lot: isText,
    worth: isText, // for property tax, with its year: "$412K, 2026"
    tax: isText,
    zip: isText,
    near: orNull(table(between(0, 1e6))),
    // The walk to each of those along the streets, [seconds, metres], and null where there is none. A kind that is not in it is a guess.
    walks: orNull(table(orNull(tuple(between(0, 1e5), between(0, 1e6))))),
  };
const isSavedFacts = fields(PARTS);
export type SavedFacts = Of<typeof isSavedFacts>;
export const BLANK: SavedFacts = {
  title: '',
  about: false,
  kind: '',
  guess: false,
  sale: null,
  typical: '',
  rent: '',
  built: '',
  beds: '',
  baths: '',
  size: '',
  lot: '',
  worth: '',
  tax: '',
  zip: '',
  near: null,
  walks: null,
};
// One bad fact becomes one that is not known. The home and its note stay.
const good = (x: unknown) =>
  isObject(x)
    ? { ...BLANK, ...Object.fromEntries(Object.entries(PARTS).flatMap(([k, is]) => (is(x[k]) ? [[k, x[k]]] : []))) }
    : BLANK;
const isId: Check<string> = (x): x is string => isString(x) && /^[a-z0-9]{1,20}$/.test(x),
  isTown: Check<string> = (x): x is string => isString(x) && /^([a-z]{2,12}|\d{5})$/.test(x);
const isHome = mending(
  fields({
    id: isId,
    at: tuple(isLat, isLon),
    flat: isText, // which one of its building, '' for the building itself. See Piece in lit-flats.ts
    stand: orNull(tuple(isLat, isLon, between(-360, 360))), // on the street in front of it, and the way to look in degrees
    town: isTown,
    county: isText,
    saved: isTime,
    seen: isTime, // when the facts were looked up
    note: short(NOTE),
    facts: isSavedFacts,
  }),
  mendFields({
    flat: (x) => (isText(x) ? x : ''), // not there in lists from before
    stand: () => null,
    county: (x) => (isText(x) ? x : ''),
    saved: (x) => (isTime(x) ? x : 0),
    seen: (x) => (isTime(x) ? x : 0),
    note: (x) => (isString(x) ? x.slice(0, NOTE) : ''),
    facts: good,
  }),
);
export type SavedHome = Of<typeof isHome>;
const isFile = fields({ v: isNumber, homes: listOf((_x: unknown): _x is unknown => true) });
// What a text from storage holds. newer: a later version of the site wrote it, so it must be left alone.
export function opened(text: string | null): { homes: SavedHome[]; newer: boolean } {
  const x = parsed(text);
  if (!isFile(x)) return { homes: [], newer: false };
  if (x.v > VERSION) return { homes: [], newer: true };
  const seen = new Set<string>(),
    list = x.homes.flatMap((h) => whole(isHome, h) ?? []);
  return { homes: list.filter(({ id }) => !seen.has(id) && seen.add(id)).slice(0, MOST), newer: false };
}
let homes: SavedHome[] | null = null,
  newer = false,
  kept = true, // whether the browser takes what we give it
  gone: { home: SavedHome; n: number } | null = null;
const listeners: (() => void)[] = [];
function read() {
  let text: string | null = null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    kept = false; // storage may be switched off
  }
  const file = opened(text);
  newer = file.newer;
  homes = file.homes;
  return homes;
}
export const savedHomes = (): readonly SavedHome[] => homes ?? read();
export const stays = () => kept;
// Another tab may have changed the list, so it is read again before each change, unless it could not be kept in the first place.
function change(next: (list: SavedHome[]) => SavedHome[]) {
  const list = next(kept || !homes ? read() : homes);
  if (newer) return;
  homes = list;
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, homes }));
    kept = true;
  } catch {
    kept = false; // full or switched off: the list then lasts for this visit
  }
  for (const f of listeners) f();
}
export const onSaved = (f: () => void) => {
  listeners.push(f);
};
// After another tab changed the list.
export function reread() {
  read();
  for (const f of listeners) f();
}
// Says what went wrong, '' when nothing did.
export function add(home: Omit<SavedHome, 'id' | 'note' | 'saved' | 'seen'>, now = Date.now()) {
  let bad = '';
  change((list) => {
    if (list.length >= MOST) bad = `You can keep ${MOST} homes. Remove one first.`;
    if (bad || newer) return list;
    let n = now;
    while (list.some((h) => h.id === n.toString(36))) n++;
    return [{ ...home, id: n.toString(36), note: '', saved: now, seen: now }, ...list];
  });
  return newer ? 'A newer version of this page wrote your list. Reload to see it.' : bad;
}
const edit = (id: string, part: Partial<SavedHome>) => {
  change((list) => list.map((h) => (h.id === id ? { ...h, ...part } : h)));
};
export const write = (id: string, note: string) => {
  edit(id, { note: note.slice(0, NOTE) });
};
// A source may be switched off, or its file did not come. Then less is known than before, and the old facts stay, with their date.
export const poorer = (now: SavedFacts, before: SavedFacts) =>
  (!!before.sale && !now.sale) ||
  (!!before.typical && !now.typical) ||
  (!!before.rent && !now.rent) ||
  (!!before.size && !now.size) ||
  (!!before.near && !now.near);
export function refresh(id: string, facts: SavedFacts, now = Date.now()) {
  const old = savedHomes().find((h) => h.id === id);
  if (!old || poorer(facts, old.facts)) return false;
  edit(id, { facts, seen: now });
  return true;
}
// The last one that was removed can come back, to the same place in the list and with its note.
export function remove(id: string) {
  const n = savedHomes().findIndex((h) => h.id === id);
  if (n < 0) return;
  gone = { home: savedHomes()[n], n };
  change((list) => list.filter((h) => h.id !== id));
}
export const removed = () => gone?.home ?? null;
export function restore() {
  const back = gone;
  if (!back || newer || savedHomes().length >= MOST) return false;
  change((list) => (list.some((h) => h.id === back.home.id) ? list : list.toSpliced(back.n, 0, back.home)));
  gone = null;
  return true;
}
