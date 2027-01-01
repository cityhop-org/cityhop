// What is shown over the 3D view. Defaults come from ui.json, which anyone running their own copy can edit;
// each person's own choices are kept in their browser and win over the defaults.
const KEY = 'city-ride-ui',
  listeners = [];
export const FALLBACK = {
  theme: 'simple',
  hud: 'full',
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
  float: true,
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
  filter: {},
  off: [],
};
// What can be laid over the small map.
export const OVER = ['prices', 'sold', 'food', 'coffee', 'shop', 'civic'];
export const PRESETS = {
  Everything: {
    hud: 'full',
    markers: 'names',
    distance: 400,
    types: {
      food: true,
      coffee: true,
      shop: true,
      fuel: true,
      bank: true,
      health: true,
      civic: true,
      home: true,
      building: true,
    },
    listings: true,
    links: true,
    traffic: true,
    pedestrians: true,
    minimap: true,
    compass: true,
    position: true,
    speed: true,
    data: true,
  },
  'House hunting': {
    hud: 'full',
    prices: true,
    minimap: true,
    compass: true,
    markers: 'near',
    distance: 250,
    types: {
      food: true,
      coffee: true,
      shop: true,
      fuel: false,
      bank: false,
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
    speed: false,
    data: false,
  },
  'Just ride': {
    hud: 'off',
    minimap: false,
    compass: false,
    markers: 'off',
    listings: false,
    links: false,
    traffic: true,
    pedestrians: true,
    position: false,
    speed: true,
    data: false,
  },
};
// What is chosen in the filter panel: a number, or [from, to] with null for no limit. filter.js knows what each one means.
const number = (v) => typeof v === 'number' && Number.isFinite(v),
  limit = (v) => v === null || number(v);
export const tidy = (f) =>
  Object.fromEntries(
    Object.entries(f && typeof f === 'object' && !Array.isArray(f) ? f : {})
      .filter(
        ([k, v]) => /^[a-z]{1,20}$/.test(k) && (number(v) || (Array.isArray(v) && v.length === 2 && v.every(limit))),
      )
      .slice(0, 20),
  );
// Keep only known keys with values of the right type, so an old or hand-edited setup can't break the page.
export function merge(base, extra) {
  const out = { ...base, types: { ...base.types } };
  if (!extra || typeof extra !== 'object') return out;
  for (const k in base) {
    const v = extra[k];
    if (k === 'types') {
      for (const t in base.types) if (typeof v?.[t] === 'boolean') out.types[t] = v[t];
    } else if (typeof v === typeof base[k]) out[k] = v;
  }
  if (!['near', 'icons', 'names', 'off'].includes(out.markers)) out.markers = base.markers;
  if (!['compact', 'full', 'off'].includes(out.hud)) out.hud = base.hud;
  if (!['terminal', 'simple'].includes(out.theme)) out.theme = base.theme;
  if (!['mph', 'km/h'].includes(out.units)) out.units = base.units;
  if (![0.85, 1, 1.25].includes(out.build)) out.build = 1;
  out.distance = Math.min(600, Math.max(50, out.distance || base.distance));
  out.climb = Math.min(80, Math.max(5, out.climb || 25));
  out.fast = Math.min(900, Math.max(40, out.fast || 447));
  out.air = Math.min(600, Math.max(40, out.air || 268));
  out.gravity = Math.min(5, Math.max(0.1, out.gravity || 2.5));
  out.turn = Math.min(2, Math.max(0.4, out.turn || 1));
  out.layers = Array.isArray(out.layers) ? out.layers.filter((c) => /^[+-][\w-]{1,40}$/.test(c)).slice(0, 60) : [];
  out.over = out.over.filter((k) => OVER.includes(k));
  out.filter = tidy(out.filter);
  out.off = Array.isArray(out.off) ? [...new Set(out.off.filter((id) => /^[a-z]{1,20}$/.test(id)))].slice(0, 40) : [];
  out.scale = Math.min(1.6, Math.max(0.8, out.scale || 1));
  return out;
}
// v marks saved choices made since the faster rocket; older ones move up to newer defaults.
const saved = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && !s.v && s.air <= 134) s.air = 268;
    if (s && !(s.v >= 3)) delete s.hud;
    return s;
  } catch {
    return null;
  }
};
// Which sources are off (sources.js) is known at once, before ui.json: they must not be asked for. Only a person's own choice counts.
let defaults = FALLBACK;
export let ui = merge(FALLBACK, { off: saved()?.off || [] });
const tell = () => listeners.forEach((f) => f(ui));
export async function loadConfig() {
  const file = await (globalThis.early?.['ui.json'] || fetch('ui.json'))
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  defaults = merge(FALLBACK, file && { ...file, off: [] });
  if (innerWidth < 800 || innerHeight < 780) defaults.bigMap = false;
  if (innerWidth <= 700) defaults.hud = 'compact'; // small screens start with small panels
  ui = merge(defaults, saved());
  tell();
}
export function setConfig(change) {
  ui = merge(ui, change);
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...ui, v: 3 }));
  } catch {}
  tell();
}
export function resetConfig() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
  ui = defaults;
  tell();
}
export const onConfig = (f) => {
  listeners.push(f);
  f(ui);
};
