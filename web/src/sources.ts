// Every source of the city, one line each: the loaders (files.ts, square.ts), the switches (sourcepanel.ts) and the P key all go
// by this list. What is off is never asked for.
//   file    its kind and ending among a county's files, as in docs/storage.md. Without one it comes inside the squares or is made here.
//   town    its file in a town of its own, such as New York. No town: towns have none, or have it inside the squares.
//   first   the first picture waits for it, because it changes what buildings or ground look like. The rest comes after.
//   square  it is part of a square, so a switch builds the squares again, nearest first.
//   without what to take out of a square's numbers when it is off, where it comes inside them.
//   extra   P switches these together.
//   needs   it only makes sense where this other one is.
//   line    a border, see border-lines.ts. Has a part of its own among the switches.
import { ui, setConfig, onConfig } from './config.ts';
import type { Square } from './formats.ts';
import type { Address } from './files.ts';
export interface Source {
  id: string;
  name: string;
  by: string;
  base?: boolean;
  file?: [kind: string, end: string];
  town?: string;
  first?: boolean;
  square?: boolean;
  without?: (o: Square) => void;
  extra?: boolean;
  needs?: string;
  own?: boolean;
  line?: boolean;
  shade?: boolean; // colours the land, see risk-layer.ts
}
export const SOURCES: Source[] = [
  { id: 'osm', name: 'Streets and buildings', by: 'OpenStreetMap', base: true },
  {
    id: 'roofs',
    name: 'Measured heights and roofs',
    by: 'USGS laser scans',
    file: ['roofs', 'roofs.json.gz'],
    first: true,
    square: true,
  },
  {
    id: 'parts',
    name: 'Domes, towers and spires',
    by: 'OpenStreetMap, for buildings that someone drew in parts',
    file: ['parts', 'parts.json.gz'],
    town: 'parts.json.gz',
  },
  {
    id: 'landmarks',
    name: 'Landmarks made by hand',
    by: 'Our own models, as large as a laser scan or the map says. Colors and lights are ours',
  },
  {
    id: 'photo',
    name: 'Aerial photos',
    by: 'USGS',
    file: ['photo', 'photo.json.gz'],
    town: 'photo',
    first: true,
    square: true,
  },
  {
    id: 'water',
    name: 'Water and beaches',
    by: 'US Census, OpenStreetMap',
    file: ['water', 'water.json.gz'],
    town: 'water.json.gz',
    first: true,
    square: true,
  },
  {
    id: 'trees',
    name: 'Trees',
    by: 'City records, photos and estimates',
    square: true,
    without: (o) => {
      o.t = [];
    },
  },
  {
    id: 'scan',
    name: 'Measured trees',
    by: 'USGS laser scans, in a few test areas. Place, height and width are measured, the kind is a guess',
    file: ['trees', 'trees.json.gz'],
    first: true,
    square: true,
  },
  {
    id: 'places',
    name: 'Shops and places',
    by: 'OpenStreetMap',
    square: true,
    without: (o) => {
      o.p = [];
    },
  },
  { id: 'prices', name: 'Typical prices', by: 'Zillow Research, US Census', town: 'prices.json.gz' },
  {
    id: 'sold',
    name: 'Homes sold',
    by: 'Public sale records',
    file: ['sold', 'sold.json.gz'],
    town: 'sold',
    square: true,
    without: (o) => {
      delete o.s;
    },
  },
  {
    id: 'objects',
    name: 'Street lights, signs and bins',
    by: 'Mapillary',
    file: ['objects', 'objects.json.gz'],
    town: 'objects.json.gz',
    extra: true,
  },
  {
    id: 'gates',
    name: 'Gates and bollards',
    by: 'OpenStreetMap. Where they are is real, what they look like is mostly a guess',
    file: ['gates', 'gates.json.gz'],
    extra: true,
  },
  { id: 'wires', name: 'Wires between poles', by: 'Estimated', extra: true, needs: 'objects' },
  { id: 'plants', name: 'Hedges, trees, parked cars, lights', by: 'Estimated', extra: true },
  { id: 'surfaces', name: 'Worn brick and asphalt', by: 'Estimated', extra: true },
  { id: 'layers', name: 'Schools and restrooms', by: 'NYC Open Data', town: 'layers.json.gz', own: true },
  { id: 'counties', name: 'County lines', by: 'US Census', line: true },
  {
    id: 'districts', // off, a home card still asks for the county's file when it opens: it is about that home
    name: 'School district lines',
    by: 'National Center for Education Statistics',
    file: ['districts', 'districts.json.gz'],
    town: 'districts.json.gz',
    line: true,
  },
  {
    id: 'zones',
    name: 'School zone lines',
    by: 'States, cities and school districts',
    file: ['zones', 'zones.json.gz'],
    town: 'zones.json.gz',
    line: true,
  },
  {
    id: 'flood', // as with the districts, a home card asks for the file even when this is off
    name: 'Flood zones',
    by: 'FEMA. Land without a pattern can flood too',
    file: ['flood', 'flood.json.gz'],
    shade: true,
  },
  {
    id: 'fire',
    name: 'Wildfire risk',
    by: 'US Forest Service, for the area and not for one home',
    file: ['fire', 'fire.json.gz'],
    shade: true,
  },
  { id: 'cities', name: 'City and town lines', by: 'US Census', line: true },
  { id: 'zips', name: 'Zip code lines', by: 'US Census', line: true },
];
export const LINES = SOURCES.filter((s) => s.line).map((s) => s.id);
export const SHADES = SOURCES.filter((s) => s.shade).map((s) => s.id);
const switched = SOURCES.filter((s) => !s.base);
export const on = (id: string) => !ui.off.includes(id);
export const turn = (id: string, yes: boolean) => {
  setConfig({ off: yes ? ui.off.filter((o) => o !== id) : [...new Set([...ui.off, id])] });
};
export const bones = () => {
    setConfig({ off: switched.map((s) => s.id) });
  },
  everything = () => {
    setConfig({ off: [] });
  };
// P: everything extra away, or all of it back.
export function quick() {
  const extra = SOURCES.filter((s) => s.extra).map((s) => s.id),
    show = !extra.some(on);
  setConfig({ off: show ? ui.off.filter((o) => !extra.includes(o)) : [...new Set([...ui.off, ...extra])] });
  return show;
}
// Calls f(true or false) each time a source is switched, not at the start.
export function onSource(id: string, f: (on: boolean) => void) {
  let was = on(id);
  onConfig(() => {
    const now = on(id);
    if (now !== was) {
      was = now;
      f(now);
    }
  });
}
// Which source a downloaded file belongs to. 'more' is what no switch is about: search, house numbers, the small map.
const KIND: [id: string, file: RegExp][] = [
  ['photo', /photo|\.webp$/],
  ['water', /water\.json/],
  ['sold', /sold\.json/],
  ['parts', /parts\.json/],
  ['roofs', /roofs\.json/],
  ['scan', /trees\.(json|pack)|\/trees\//],
  ['gates', /gates\.json/],
  ['objects', /objects\.json/],
  ['layers', /layers\.json/],
  ['districts', /districts\.json/],
  ['zones', /zones\.json/],
  ['flood', /flood\.json/],
  ['fire', /fire\.json/],
  ['prices', /prices\.json/],
  [
    'more',
    /find|addr|ways|points|facts|people|ethnicity|schools|around|beside|streets\/|places|destinations|minimap|coverage|dates/,
  ],
];
export const sourceOf = (u: string) => KIND.find(([, r]) => r.test(u))?.[0] ?? 'osm';
// The sources this place has, in order. file(kind, ending) is null for a file that is not there.
export function here(file: Address | null, county: string | null, local: boolean) {
  const inCounty = (s: Source) => !s.own && (!s.file || file?.(...s.file) !== null),
    inTown = (s: Source) => (!s.file && !s.own) || (!!s.town && !(local && ['objects', 'layers'].includes(s.id)));
  return SOURCES.filter((s) => s.base || (county ? inCounty(s) : inTown(s))).filter(
    (s, _, all) => !s.needs || all.some((o) => o.id === s.needs),
  );
}
// The other ones: what we have somewhere, and not in this place. So nobody has to wonder whether it was forgotten.
export function notHere(file: Address | null, county: string | null, local: boolean) {
  const have = new Set(here(file, county, local));
  return SOURCES.filter((s) => !have.has(s));
}
