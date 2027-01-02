// When to say "Now in Hoboken, Hudson County, NJ": once for everything that changed at a border, and not when a search or a click on the map
// puts the rider somewhere else. No page and no map here: new-place.ts tells it the names, and shows what comes back.
const QUIET = 3000, // ms after such a jump: the county of the new spot is known a little later
  SETTLE = 900, // ms. Borders that were meant to be one are crossed one after the other, and are one message
  HOLD = 3800, // ms before the next one, so that each can be read
  AGAIN = 5 * 60e3; // ms. Someone who was just there knows it
// Names of where the rider is. '' where there is none, such as outside any city, and null while it is not known.
export interface Names {
  state: string | null;
  county: string | null;
  city: string | null;
  school: string | null; // a zone or a district
}
export interface Message {
  name: string;
  place: string; // what it lies in
  large: boolean; // a city, a county or a state, and not only another school
  text: string; // all of it as one sentence
}
const KINDS = ['state', 'county', 'city', 'school'] as const;
type Kind = (typeof KINDS)[number];
// From small to large, as in an address. short: the state's two letters, which do unless the state is new too.
export function message(names: Names, short: string, news: ReadonlySet<Kind>): Message {
  const { city, county, school, state } = names,
    large = news.has('state') || news.has('county') || news.has('city'),
    full = news.has('state') || !news.has('city') ? state : short,
    all = large ? [news.has('city') ? city : '', county, full] : [school],
    [name = '', ...rest] = all.flatMap((n) => n || []);
  return { name, place: rest.join(', '), large, text: `Now in ${[name, ...rest].join(', ')}` };
}
// Called a few times a second. Gives a message back when it is time to say it.
export function crossing(clock = () => performance.now()) {
  const here: Names = { state: null, county: null, city: null, school: null },
    left = new Map<string, number>(), // when the rider left a place they know
    news = new Set<Kind>();
  let quiet = 0,
    since = 0,
    said = -Infinity;
  const change = (k: Kind, to: string | null, t: number) => {
    const was = here[k];
    if (to === was) return;
    here[k] = to;
    // One that was not said yet is as new as before.
    if (was && !news.has(k)) left.set(`${k} ${was}`, t);
    news.delete(k);
    if (!to || was === null || t < quiet || t - (left.get(`${k} ${to}`) ?? -Infinity) < AGAIN) return;
    if (!news.size) since = t;
    news.add(k);
  };
  return (names: Names, short: string, jumped: boolean): Message | null => {
    const t = clock();
    if (jumped) {
      quiet = t + QUIET;
      news.clear();
    }
    for (const k of KINDS) change(k, names[k], t);
    if (!news.size || t - since < SETTLE || t - said < HOLD) return null;
    const m = message(here, short, news);
    news.clear();
    said = t;
    return m;
  };
}
