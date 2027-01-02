// What is shown over the 3D view. Defaults come from ui.json, which anyone running their own copy can edit;
// each person's own choices are kept in their browser and win over the defaults.
import { isBoolean, isNumber, isObject, isString, oneOf, orNull, parsed, tuple } from './read.ts';
import type { Check, Of } from './read.ts';
const KEY = 'city-ride-ui',
  listeners: ((ui: Config) => void)[] = [];
const isTheme = oneOf('simple', 'terminal'),
  isHud = oneOf('compact', 'full', 'off'),
  isMarkers = oneOf('near', 'icons', 'names', 'off'),
  isUnits = oneOf('mph', 'km/h'),
  isWeather = oneOf('clear', 'cloudy', 'rain', 'snow', 'fog'),
  isOver = oneOf('prices', 'sold', 'food', 'coffee', 'shop', 'civic'),
  isShow = oneOf(
    'sold',
    'year',
    'size',
    'typical',
    'firsts',
    'middles',
    'uppers',
    'districts',
    'work',
    'second',
    'none',
  );
// What colors and labels the homes, one at a time. lenses.ts knows what each one means.
export type Show = Of<typeof isShow>;
// What can be laid over the small map.
export type Over = Of<typeof isOver>;
export type Weather = Of<typeof isWeather>;
export const WEATHERS: Weather[] = ['clear', 'cloudy', 'rain', 'snow', 'fog'];
// What is chosen in the filter panel: a number, or [from, to] with null for no limit. filter.ts knows what each one means.
export type Chosen = Record<string, number | [from: number | null, to: number | null]>;
export interface Config {
  theme: Of<typeof isTheme>;
  hud: Of<typeof isHud>;
  prices: boolean;
  bigMap: boolean;
  graph: boolean;
  minimap: boolean;
  compass: boolean;
  build: number;
  climb: number;
  air: number;
  gravity: number;
  hover: boolean;
  float: boolean; // the bunny flies without gravity
  walls: boolean;
  fast: number;
  turn: number;
  photos: boolean;
  markers: Of<typeof isMarkers>;
  distance: number;
  types: Record<string, boolean>;
  listings: boolean;
  links: boolean;
  traffic: boolean;
  pedestrians: boolean;
  position: boolean;
  speed: boolean;
  data: boolean;
  units: Of<typeof isUnits>;
  scale: number;
  layers: string[]; // '+id' or '-id': switched on or off by hand
  off: string[]; // sources that are switched off, see sources.ts
  over: Over[];
  show: Show;
  filter: Chosen;
  hour: number; // of the day, 13.5 is half past one
  weather: Weather;
  sound: boolean;
  volume: number; // 0 to 1
  clicks: boolean; // the small sounds of the interface
  real: boolean; // the time and the weather there now, until someone picks their own
  ethnicity: boolean; // on a home card, see people-part.ts. Off until somebody turns it on
}
export const FALLBACK: Config = {
  theme: 'simple',
  hud: 'compact',
  prices: true,
  bigMap: false,
  graph: false,
  minimap: true,
  compass: true,
  build: 1,
  climb: 25,
  air: 268,
  gravity: 2.5,
  hover: false,
  float: false,
  walls: true,
  fast: 447,
  turn: 1,
  photos: false,
  markers: 'near',
  distance: 250,
  types: {
    food: true,
    coffee: true,
    shop: true,
    fuel: true,
    bank: true,
    health: true,
    civic: true,
    home: true,
    building: false,
  },
  listings: true,
  links: true,
  traffic: true,
  pedestrians: true,
  position: true,
  speed: true,
  data: true,
  units: 'mph',
  scale: 1,
  layers: [],
  over: ['sold'],
  show: 'sold',
  filter: {},
  off: ['districts', 'zones', 'cities', 'zips', 'flood', 'fire'], // too many lines hide the city
  hour: 13,
  weather: 'clear',
  sound: false,
  volume: 0.6,
  clicks: true,
  real: true,
  ethnicity: false,
};
export const OVER: Over[] = ['prices', 'sold', 'food', 'coffee', 'shop', 'civic'];
const isLimit = (x: unknown): x is number | null => orNull(isNumber)(x) && (x === null || Number.isFinite(x)),
  isRange = tuple(isLimit, isLimit);
export function tidy(f: unknown): Chosen {
  const out: Chosen = {};
  if (!isObject(f)) return out;
  for (const [k, v] of Object.entries(f)) {
    if (Object.keys(out).length === 20) break;
    if (!/^[a-z]{1,20}$/.test(k)) continue;
    if (isNumber(v) && Number.isFinite(v)) out[k] = v;
    else if (Array.isArray(v) && v.length === 2 && isRange(v)) out[k] = v;
  }
  return out;
}
// The right ones of a list, `or` when there is none, and `bad` when it is no list at all.
function only<V>(is: Check<V>, v: unknown, or: V[], bad: V[] = []): V[] {
  if (v === undefined) return or;
  return Array.isArray(v) ? v.filter((k) => is(k)) : bad;
}
// Keep only known keys with values of the right type, so an old or hand-edited setup can't break the page.
export function merge(base: Config, extra: unknown): Config {
  const x = isObject(extra) ? extra : {},
    own = <V>(is: Check<V>, v: unknown, or: V) => (is(v) ? v : or),
    yes = (k: string, or: boolean) => own(isBoolean, x[k], or),
    within = (k: string, or: number, low: number, high: number, usual: number) =>
      Math.min(high, Math.max(low, own(isNumber, x[k], or) || usual)),
    types = { ...base.types };
  for (const t in types) if (isObject(x.types)) types[t] = own(isBoolean, x.types[t], types[t]);
  const build = own(isNumber, x.build, base.build);
  return {
    theme: own(isTheme, x.theme, base.theme),
    hud: own(isHud, x.hud, base.hud),
    prices: yes('prices', base.prices),
    bigMap: yes('bigMap', base.bigMap),
    graph: yes('graph', base.graph),
    minimap: yes('minimap', base.minimap),
    compass: yes('compass', base.compass),
    build: [0.85, 1, 1.25].includes(build) ? build : 1,
    climb: within('climb', base.climb, 5, 80, 25),
    air: within('air', base.air, 40, 600, 268),
    gravity: within('gravity', base.gravity, 0.1, 5, 2.5),
    hover: yes('hover', base.hover),
    float: yes('float', base.float),
    walls: yes('walls', base.walls),
    fast: within('fast', base.fast, 40, 900, 447),
    turn: within('turn', base.turn, 0.4, 2, 1),
    photos: yes('photos', base.photos),
    markers: own(isMarkers, x.markers, base.markers),
    distance: within('distance', base.distance, 50, 600, base.distance),
    types,
    listings: yes('listings', base.listings),
    links: yes('links', base.links),
    traffic: yes('traffic', base.traffic),
    pedestrians: yes('pedestrians', base.pedestrians),
    position: yes('position', base.position),
    speed: yes('speed', base.speed),
    data: yes('data', base.data),
    units: own(isUnits, x.units, base.units),
    scale: within('scale', base.scale, 0.8, 1.6, 1),
    layers: only(isString, x.layers, base.layers)
      .filter((c) => /^[+-][\w-]{1,40}$/.test(c))
      .slice(0, 60),
    over: only(isOver, x.over, base.over, base.over),
    show: own(isShow, x.show, base.show),
    filter: tidy(isObject(x.filter) ? x.filter : base.filter),
    hour: within('hour', base.hour, 0, 23.99, 0),
    weather: own(isWeather, x.weather, base.weather),
    sound: yes('sound', base.sound),
    volume: within('volume', base.volume, 0.1, 1, 0.6),
    clicks: yes('clicks', base.clicks),
    real: yes('real', base.real),
    ethnicity: yes('ethnicity', base.ethnicity),
    off: [...new Set(only(isString, x.off, base.off).filter((id) => /^[a-z]{1,20}$/.test(id)))].slice(0, 40),
  };
}
// Whether a time or a weather was picked by hand, from before there was a real one.
const picked = ({ hour, weather }: Record<string, unknown>) =>
  (hour !== undefined && hour !== 13) || (weather !== undefined && weather !== 'clear');
// What was not there yet when someone chose, and is off at first.
const since = (v: number) => [
  ...(v < 4 ? ['cities', 'zips'] : []),
  ...(v < 5 ? ['districts'] : []),
  ...(v < 6 ? ['zones'] : []),
  ...(v < 7 ? ['flood', 'fire'] : []),
];
// v marks saved choices made since the faster rocket; older ones move up to newer defaults. Since 4 there are lines, and since 5 those of school
// districts, since 6 of school zones, and since 7 flood zones and wildfire, most of them off at first. Since 8 the readout and the small map start
// small. Everything is saved with the first choice, so before 8 a large one may just be what was usual then, and nobody can tell. It counts as a
// choice only where the usual size was the small one: see unchosen().
// `float` once let the bunny through buildings as well, and was on from the start. What is saved does not say who chose it, so it keeps its
// gravity off for everyone who has it, and `walls`, which was on all along, now makes buildings solid for the bunny too.
// The size that the readout and the map had by themselves before 8, which was no choice. index.html goes by the same rule.
const unchosen = (s: Record<string, unknown>, v: number) => {
  if (v >= 8) return;
  if (s.hud === 'full' && innerWidth > 700) delete s.hud;
  if (s.bigMap === true && innerWidth >= 800 && innerHeight >= 780) delete s.bigMap;
};
const saved = (): unknown => {
  let text: string | null = null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    return null; // storage may be switched off
  }
  const s = parsed(text);
  if (!isObject(s)) return s;
  if (!s.v && isNumber(s.air) && s.air <= 134) s.air = 268;
  if (!(isNumber(s.v) && s.v >= 3)) delete s.hud;
  if (s.real === undefined && picked(s)) s.real = false;
  const v = isNumber(s.v) ? s.v : 0;
  unchosen(s, v);
  if (Array.isArray(s.off)) s.off.push(...since(v));
  return s;
};
// Which sources are off (sources.ts) is known at once, before ui.json: they must not be asked for. Only a person's own choice counts.
let defaults = FALLBACK;
const kept = saved();
export let ui = merge(FALLBACK, { off: isObject(kept) ? kept.off : undefined });
const tell = () => {
  for (const f of listeners) f(ui);
};
export async function loadConfig() {
  const file: unknown = await (globalThis.early?.['ui.json'] ?? fetch('ui.json'))
    .then((r): unknown => (r.ok ? r.json() : null))
    .catch(() => null);
  defaults = merge(FALLBACK, isObject(file) ? { ...file, off: FALLBACK.off } : null);
  ui = merge(defaults, saved());
  tell();
}
// What a shared link chose for this visit, in place of the own choice, which comes back with the next one. Who chooses here keeps that instead.
type Lent = Pick<Config, 'show' | 'filter' | 'listings'>;
let own: Lent | null = null;
export function lend(change: { show: unknown; filter: unknown }) {
  const { show, filter, listings } = ui;
  own ??= { show, filter, listings };
  ui = merge({ ...ui, show: 'sold' }, { ...change, listings: true });
  tell();
}
// What shows over homes at the start, before anybody chose.
export const firstChoice = (): Lent => ({ show: defaults.show, filter: defaults.filter, listings: defaults.listings });
export function setConfig(change: Partial<Config>) {
  if ('show' in change || 'filter' in change || 'listings' in change) own = null;
  ui = merge(ui, change);
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...ui, ...own, v: 8 }));
  } catch {
    // storage may be full or switched off: the choice then lasts for this visit
  }
  tell();
}
export function resetConfig() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // storage may be full or switched off: the choice then lasts for this visit
  }
  ui = defaults;
  own = null;
  tell();
}
export const onConfig = (f: (ui: Config) => void) => {
  listeners.push(f);
  f(ui);
};
