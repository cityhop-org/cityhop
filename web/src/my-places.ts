// The places that matter to someone, such as work or family: one or two, in this browser only. Nothing of them is in a link, a request or a
// count. Small, because the home card asks for it each time. What is done with them is in drive-part.ts and my-places-panel.ts.
import {
  between,
  fields,
  isNumber,
  isString,
  list as listOf,
  mending,
  mendFields,
  parsed,
  saved,
  sift,
  tuple,
} from './read.ts';
import type { Check, Of } from './read.ts';
export const KEY = 'cityhop-places',
  MOST = 2;
const VERSION = 1,
  isText: Check<string> = (x): x is string => isString(x) && x.length > 0 && x.length <= 160,
  isCounty: Check<string> = (x): x is string => isString(x) && /^(\d{5})?$/.test(x),
  isPlace = fields({
    name: isText, // "Work"
    title: isText, // "12 Main St"
    sub: isString, // "30000, DeKalb County, GA"
    at: tuple(between(-85, 85), between(-180, 180)),
    county: isCounty,
  }),
  isKept = mending(fields({ v: isNumber, places: listOf(isPlace) }), mendFields({ places: sift(isPlace) }));
export type MyPlace = Of<typeof isPlace>;
let now: MyPlace[] | null = null;
const told: (() => void)[] = [];
const read = (): MyPlace[] => {
  try {
    const d = saved(isKept, parsed(localStorage.getItem(KEY)));
    return d?.v === VERSION ? d.places.slice(0, MOST) : [];
  } catch {
    return []; // storage is switched off
  }
};
export const myPlaces = (): readonly MyPlace[] => (now ??= read());
// Says whether they are kept when the page is closed.
function write(places: MyPlace[]) {
  now = places;
  let kept = true;
  try {
    if (places.length) localStorage.setItem(KEY, JSON.stringify({ v: VERSION, places }));
    else localStorage.removeItem(KEY);
  } catch {
    kept = false;
  }
  for (const f of told) f();
  return kept;
}
// One with the same name takes the place of the old one.
export function keep(p: MyPlace) {
  const had = myPlaces().findIndex((o) => o.name === p.name);
  return write(had < 0 ? [...myPlaces(), p].slice(-MOST) : myPlaces().map((o, n) => (n === had ? p : o)));
}
export const forget = (name: string) => write(myPlaces().filter((p) => p.name !== name));
// f is called after each change, also one from another tab.
export const onMine = (f: () => void) => {
  told.push(f);
};
// Another tab wrote them.
export function reread() {
  now = null;
  for (const f of told) f();
}
if ('addEventListener' in globalThis)
  addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) reread();
  });
