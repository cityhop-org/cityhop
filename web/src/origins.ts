// Where each thing in the city comes from, as far as the map files say. Only rules and words, no drawing: xray.ts colours by it and
// debug-panel.ts shows it. What a file does not record is unknown here too. It is never worked out from how a value looks.
import type { Building, Looks, Measured, Shot } from './formats.ts';
import type { ByHand } from './types.ts';
import { printOf } from './square.ts';
import type { Origins } from './origins-file.ts';
import { HEIGHT, TYPE, heightIn, typeIn } from './origins-file.ts';
// The places of these in KINDS are the numbers that the drawing works with.
export const MEASURED = 0,
  SEEN = 1,
  GUESS = 2,
  UNKNOWN = 3;
export type Kind = typeof MEASURED | typeof SEEN | typeof GUESS | typeof UNKNOWN;
// These four put together the words of docs/world.md: SEEN is recorded, mapped and seen. The colours differ in brightness too, so they can
// be told apart without seeing red or green.
export const KINDS: { kind: Kind; name: string; about: string; colour: string }[] = [
  { kind: MEASURED, name: 'Measured', about: 'An instrument was there, such as a laser scan', colour: '#00a878' },
  {
    kind: SEEN,
    name: 'Map, photo or record',
    about: 'Someone drew it, a photo shows it, or a city lists it',
    colour: '#56b4e9',
  },
  { kind: GUESS, name: 'Guess', about: 'Made up by our rules', colour: '#f0930a' },
  { kind: UNKNOWN, name: 'Unknown', about: 'The map file does not say which of these it is', colour: '#a3a3a8' },
];
// What is known about a square. laser: only when it was made for these very buildings.
export interface Known {
  own: boolean; // made from the files of one place only, the one this page was opened with
  listed: boolean; // a town of its own, whose trees are all from a list or a photo
  nyc: boolean;
  photo: 'yes' | 'no' | 'unclear'; // whether the ground here is an aerial photo
  roofs: 'yes' | 'no' | 'unclear'; // and the roof colours
  laser?: Measured;
  flown?: string; // the year of that scan
  origins?: Origins; // what the builder wrote down about these very buildings and trees
}
// What the page has of a square. parts: the codes of the counties it is made of, and first: that of the place this page was opened with, ''
// for a town of its own. listed: whether that place has this square. used: the sources in it. shot: where its aerial photo lies.
export interface Found {
  parts: string[];
  first: string;
  nyc: boolean;
  listed: boolean;
  used: string[];
  buildings: Building[];
  shot?: Shot;
  laser?: Measured;
  flown?: string;
  origins?: Origins;
}
// The same question that square.ts asks before it believes a file: was it made for these very buildings?
const fits = (b: Building[], n: number, print?: number) =>
  n === b.length && (print === undefined || print === printOf(b));
// Whether the ground is a photo, and whether the roof colours are. A photo is laid over the whole square, colours come building by building.
function ofPhotos(q: Found, own: boolean): Pick<Known, 'photo' | 'roofs'> {
  if (!q.used.includes('photo')) return { photo: 'no', roofs: 'no' };
  const mine = q.parts.includes(q.first) && q.listed,
    town = !q.first;
  return {
    photo: mine && (town || q.shot) ? 'yes' : 'unclear',
    roofs: own && (town || (q.shot && fits(q.buildings, q.shot[1] / 3, q.shot[3]))) ? 'yes' : 'unclear',
  };
}
// null while the heights that are in a square are not here yet.
export function knownOf(q: Found): Known | null {
  const own = q.parts.length === 1 && q.parts[0] === q.first,
    scan = own && q.used.includes('roofs');
  if (scan && !q.laser) return null;
  const k: Known = { own, listed: !q.first, nyc: q.nyc, ...ofPhotos(q, own) },
    o = q.origins;
  if (own && o && fits(q.buildings, o[0].length, o[2])) k.origins = o;
  if (scan && q.laser && fits(q.buildings, q.laser[0], q.laser[3])) return { ...k, laser: q.laser, flown: q.flown };
  return k;
}
export interface Fact {
  what: string;
  value: string;
  kind: Kind;
  by: string;
  date?: string; // when the data is from, in words
  row?: string; // or the source in coverage.json.gz that knows
}
const PLACE = 4,
  ROW = 2,
  HOUSE = 1,
  SHOP = 3;
// docs/tile-format.md: a canopy is always 5 m high and an open roof 4 m.
const FIXED: Record<string, number | undefined> = { canopy: 50, roof: 40 };
const fixed = (b: Building) => b[1] === PLACE && FIXED[b[4]] === b[0];
const scanned = (k: Known, n: number) => (k.laser?.[1][n] ?? 0) > 0;
const OF_HEIGHT: Kind[] = [UNKNOWN, SEEN, MEASURED, MEASURED, GUESS, GUESS],
  OF_TYPE: Kind[] = [UNKNOWN, SEEN, GUESS, GUESS];
const heightCode = (k: Known, n: number) => (k.origins ? heightIn(k.origins, n) : HEIGHT.unknown),
  typeCode = (k: Known, n: number) => (k.origins ? typeIn(k.origins, n) : TYPE.unknown);
export function heightOf(b: Building, n: number, k: Known): Kind {
  if (scanned(k, n)) return MEASURED;
  const code = heightCode(k, n);
  if (code) return OF_HEIGHT[code];
  return fixed(b) ? GUESS : UNKNOWN;
}
// Of a square that two counties share, each planted its own side.
export const treesOf = (k: Known): Kind => (k.own && k.listed ? SEEN : UNKNOWN);
// The same of one tree. real: it is on the map or on the city's list.
export function treeOf(k: Known, real: boolean): Kind {
  if (!k.origins || k.listed) return treesOf(k);
  return real ? SEEN : GUESS;
}
const ofPhoto = { yes: SEEN, no: GUESS, unclear: UNKNOWN } as const;
export const groundOf = (k: Known): Kind => ofPhoto[k.photo];
// Strips on the ground lie at heights of their own, see Paint in tile-shape.ts: lawns, drives and painted lines are ours, streets and paths are on the map.
export function stripOf(up: number): Kind {
  const cm = Math.round(up * 1000) / 10;
  return [7, 8, 11, 11.5, 20].includes(cm) ? GUESS : SEEN;
}
const length = (m: number, feet: boolean) => (feet ? `${Math.round(m * 3.281)} ft` : `${m.toFixed(1)} m`);
const SCAN = 'USGS laser scan',
  MAP = 'OpenStreetMap',
  RULE = 'Our rules';
const HEIGHTS: Record<number, Pick<Fact, 'by' | 'row'> | undefined> = {
  [HEIGHT.map]: { by: MAP, row: 'map' },
  [HEIGHT.city]: { by: 'The city’s list of buildings, measured from the air', row: 'towers' },
  [HEIGHT.laser]: { by: SCAN },
  [HEIGHT.floors]: { by: 'The floors on the map, times what is usual for one' },
  [HEIGHT.rule]: { by: `${RULE}, from its size and type` },
};
const OF_TYPES: Pick<Fact, 'by' | 'row'>[] = [
  { by: 'Tags on the map or our rules. The file does not say which' },
  { by: MAP, row: 'map' },
  { by: `${RULE}, from its size and what stands around it` },
  { by: RULE },
];
function heightFact(b: Building, n: number, k: Known, feet: boolean): Fact {
  const kind = heightOf(b, n, k),
    fact = { what: 'Height', value: length(b[0] / 10, feet), kind },
    said = scanned(k, n) ? undefined : HEIGHTS[heightCode(k, n)];
  if (said) return { ...fact, ...said };
  if (kind === MEASURED) return { ...fact, by: SCAN, date: k.flown && `Scanned in ${k.flown}` };
  if (kind === GUESS) return { ...fact, by: `${RULE}: open roofs like this all get the same height` };
  if (!k.own)
    return { ...fact, by: 'This square joins the maps of several counties, and that loses where a height is from' };
  const from = k.nyc ? 'The map, the city’s own list, or our estimate' : 'The map or our estimate';
  return { ...fact, by: `${from}. The file does not say which` };
}
// A roof as laser.py writes it: 1 is flat, else 16 times the rise, 8 when hipped, and the direction of the ridge.
function roofShape(n: number, k: Known): Fact {
  const code = k.laser?.[2][n] ?? 0;
  if (!code)
    return {
      what: 'Roof shape',
      value: 'Drawn as is usual',
      kind: k.own ? GUESS : UNKNOWN,
      by: k.own ? RULE : 'Not kept where counties meet',
    };
  const sloped = code & 8 ? 'Hipped' : 'Gabled';
  return {
    what: 'Roof shape',
    value: code === 1 ? 'Flat' : sloped,
    kind: MEASURED,
    by: SCAN,
    date: k.flown && `Scanned in ${k.flown}`,
  };
}
const ROOFS: Record<Known['roofs'], Omit<Fact, 'what'>> = {
  yes: { value: 'As in the photo', kind: SEEN, by: 'USGS aerial photo', row: 'photo' },
  no: { value: 'Made up', kind: GUESS, by: RULE },
  unclear: { value: 'From a photo or made up', kind: UNKNOWN, by: 'The file does not say which' },
};
const WALLS = ['', 'Siding', 'Brick', 'Brick and siding', 'Block', 'Stucco', 'Vinyl', 'Stone'],
  TYPES: Record<number, string | undefined> = { [HOUSE]: 'House', [ROW]: 'Row of townhouses', [SHOP]: 'Shop' };
function wallFact(wall: number, looks?: Looks): Fact {
  if (wall) return { what: 'Walls', value: WALLS[wall] ?? 'On record', kind: SEEN, by: 'Tax records' };
  if (looks && (looks[1] >= 0 || looks[2]))
    return { what: 'Walls', value: looks[2] ? 'Glass' : 'In this color', kind: SEEN, by: MAP, row: 'map' };
  return { what: 'Walls, windows, doors', value: 'Made up', kind: GUESS, by: RULE };
}
export const typeName = (b: Building) =>
  b[1] === PLACE
    ? b[4].charAt(0).toUpperCase() + b[4].slice(1).replaceAll('_', ' ')
    : (TYPES[b[1]] ?? 'Apartments, offices or other');
const blockFacts = (b: Building, n: number, k: Known, feet: boolean, wall: number, looks?: Looks): Fact[] => [
  heightFact(b, n, k, feet),
  roofShape(n, k),
  { what: 'Roof color', ...ROOFS[k.roofs] },
  wallFact(wall, looks),
];
// A building that is drawn in parts.
export interface Parts {
  count: number;
  guessed: boolean; // a roof of it comes from a rule
  made?: ByHand; // or it is a landmark made by hand
}
// A landmark made by hand: our own model, in the size that was measured or is on the map.
export function handFacts({ name, size, guess }: ByHand): Fact[] {
  const from: Record<ByHand['size']['from'], Fact> = {
    scan: { what: 'Size', value: 'As in the scan', kind: MEASURED, by: SCAN },
    map: { what: 'Size', value: 'As on the map', kind: SEEN, by: MAP, row: 'map' },
    guess: { what: 'Size', value: 'Made up', kind: GUESS, by: RULE },
  };
  const unknown: Fact = { what: guess ?? '', value: 'Made up', kind: GUESS, by: RULE };
  return [
    { what: 'Shape', value: `Made by hand: ${name}, in a simple form`, kind: GUESS, by: 'Our own model' },
    { ...from[size.from], date: size.from === 'scan' ? `Scanned in ${size.year}` : undefined },
    ...(guess ? [unknown] : []),
    { what: 'Colors and lights', value: 'Ours. The real ones change', kind: GUESS, by: 'Our own model' },
  ];
}
// One that is drawn in parts: what the map says of it, in place of the height, the roof and the walls of a block.
function partFacts({ count, guessed, made }: Parts): Fact[] {
  if (made) return handFacts(made);
  const seen: Pick<Fact, 'kind' | 'by' | 'row'> = { kind: SEEN, by: MAP, row: 'map' },
    tip: Fact = { what: 'Point of the roof', value: 'Usual for an obelisk', kind: GUESS, by: RULE };
  return [
    { what: 'Shape', value: count > 1 ? `Drawn in ${count} parts` : 'Its outline and height', ...seen },
    { what: 'Heights and roofs', value: 'As mapped for each part', ...seen },
    ...(guessed ? [tip] : []),
    {
      what: 'Colors',
      value: 'From the map where it has them, or else made up',
      kind: UNKNOWN,
      by: 'The file does not say which',
    },
    { what: 'Windows', value: 'Made up', kind: GUESS, by: RULE },
  ];
}
// Everything we draw of one building, and where we have it from. wall: its digit in the square's w.
export function buildingFacts(
  b: Building,
  n: number,
  k: Known,
  {
    year = 0,
    wall = 0,
    feet = true,
    parts,
    looks,
  }: { year?: number; wall?: number; feet?: boolean; parts?: Parts; looks?: Looks } = {},
): Fact[] {
  const out: Fact[] = [
    typeCode(k, n) === TYPE.added
      ? { what: 'Outline', value: 'Put here by us', kind: GUESS, by: 'The map has the pumps, and no roof over them' }
      : { what: 'Outline', value: 'Drawn by hand or traced', kind: SEEN, by: MAP, row: 'map' },
    ...(parts ? partFacts(parts) : blockFacts(b, n, k, feet, wall, looks)),
    { what: 'Type', value: typeName(b), kind: OF_TYPE[typeCode(k, n)], ...OF_TYPES[typeCode(k, n)] },
  ];
  if (b[1] === PLACE && b[5]) out.unshift({ what: 'Name', value: b[5], kind: SEEN, by: MAP, row: 'map' });
  if (year) out.push({ what: 'Built', value: String(year), kind: SEEN, by: 'NYC Open Data', row: 'towers' });
  return out;
}
// A tree of a laser scan. flown: the year of the scan.
export const scanTreeFacts = (flown?: string): Fact[] => {
  const by = { kind: MEASURED, by: SCAN, date: flown && `Scanned in ${flown}` } as const;
  return [
    { what: 'Where it stands', value: 'Below its crown, beside a street or wall when one is there', ...by },
    { what: 'Height and width', value: 'As in the scan', ...by },
    { what: 'Kind of tree', value: 'Tall, slender ones are drawn as pines', kind: GUESS, by: RULE },
  ];
};
// A county whose builder wrote nothing down yet.
const treesUnclear = (k: Known): Fact =>
  treesOf(k) === SEEN
    ? {
        what: 'Where it stands',
        value: 'About here',
        kind: SEEN,
        by: k.nyc
          ? 'The city’s list of trees, or an aerial photo in parks. The file does not say which'
          : 'A list of trees or an aerial photo',
        row: k.nyc ? 'trees' : undefined,
      }
    : {
        what: 'Where it stands',
        value: 'About here',
        kind: UNKNOWN,
        by: 'Trees on the map, woods we fill in, and yards we plant. The file does not say which',
      };
// real: as for treeOf.
function treeSpot(k: Known, real: boolean): Fact {
  const at = { what: 'Where it stands', value: 'About here', kind: treeOf(k, real) };
  if (k.listed)
    return real
      ? { ...at, by: 'The city’s list of trees', row: 'trees' }
      : { ...at, by: 'An aerial photo that is dark green here, inside a park', row: 'photo' };
  if (real) return { ...at, by: MAP, row: 'map' };
  return { ...at, value: 'Filled in', by: `${RULE}, for woods on the map and the yards of houses` };
}
export const treeFacts = (k: Known, real = false): Fact[] => [
  k.origins ? treeSpot(k, real) : treesUnclear(k),
  { what: 'Size and kind', value: 'Made up', kind: GUESS, by: RULE },
];
const GROUND: Record<Known['photo'], Fact> = {
  yes: {
    what: 'Ground',
    value: 'Aerial photo, with grass and grain painted over it',
    kind: SEEN,
    by: 'USGS',
    row: 'photo',
  },
  no: { what: 'Ground', value: 'Painted', kind: GUESS, by: 'Our colors for what the map says is there' },
  unclear: {
    what: 'Ground',
    value: 'Partly photo, partly painted',
    kind: UNKNOWN,
    by: 'Two counties meet here, and the picture does not say which part is which',
  },
};
// wet: water at that spot. street: '' for one without a name, null when it is none.
export function groundFacts(k: Known, wet: boolean, street: string | null): Fact[] {
  const hills: Fact = {
    what: 'Height of the land',
    value: 'A point every 16 m',
    kind: MEASURED,
    by: 'USGS and AWS Terrain Tiles, from public surveys',
    row: 'hills',
  };
  if (wet)
    return [
      { what: 'Water', value: 'Its outline', kind: SEEN, by: 'US Census and OpenStreetMap', row: 'water' },
      hills,
    ];
  if (street === null) return [GROUND[k.photo], hills];
  return [
    { what: 'Street', value: street || 'Without a name', kind: SEEN, by: MAP, row: 'map' },
    { what: 'Width and markings', value: 'Usual for this kind of street', kind: GUESS, by: RULE },
    hills,
  ];
}
export const seenFacts = (word: string): Fact[] => [
  { what: word, value: 'Can be a few meters off', kind: SEEN, by: 'Mapillary, found in street photos', row: 'objects' },
  { what: 'Shape', value: 'The same model for all of them', kind: GUESS, by: RULE },
];
// A jet of a fountain, see fountains.ts.
export const fountainFacts = (): Fact[] => [
  { what: 'Fountain', value: 'Where its jets are', kind: SEEN, by: MAP, row: 'water' },
  { what: 'Height and movement', value: 'Ours, not the real show', kind: GUESS, by: RULE },
];
// A gate or a row of bollards, see gates.ts.
export const gateFacts = (type: string): Fact[] => [
  {
    what: type === 'bollard' ? 'Bollard' : 'Gate',
    value: 'Its place and direction',
    kind: SEEN,
    by: MAP,
    row: 'map',
  },
  {
    what: 'Width',
    value: 'As on the map, or as wide as its street',
    kind: UNKNOWN,
    by: 'The file does not say which',
  },
  { what: 'Shape', value: 'Made up, unless the map names its type', kind: GUESS, by: RULE },
];
const WORDS: Record<string, string | undefined> = {
  bed: 'Flower bed',
  hedge: 'Hedge',
  shrub: 'Shrub',
  island: 'Planted island',
  lamp: 'Lamp',
  sedan: 'Parked car',
  suv: 'Parked car',
  bloom: 'Flowering tree',
  pine: 'Pine',
  palm: 'Palm',
  blockwall: 'Wall around a yard',
  streetlight: 'Street light',
  stopsign: 'Stop sign',
  car: 'Car',
  people: 'People',
};
export const guessedWord = (type: string) => WORDS[type.replace(/Far$/, '')] ?? 'Small detail';
export const guessFacts = (type: string): Fact[] => [
  {
    what: guessedWord(type),
    value: 'Not really there, or not exactly here',
    kind: GUESS,
    by: type === 'car' || type === 'people' ? 'Simulated' : RULE,
  },
];
// The name that garden.ts, traffic.ts and the others give to what they draw: 'seen light', 'mapped gate', 'measured tree', 'estimated hedge'.
export function named(name: string): { kind: Kind; type: string } | null {
  const [how, type = ''] = name.split(/ (.*)/);
  if (how === 'seen' || how === 'mapped') return { kind: SEEN, type };
  if (how === 'measured') return { kind: MEASURED, type };
  return how === 'estimated' ? { kind: GUESS, type } : null;
}
// In which line of the panel such a thing counts. Cars that drive and people are left out: they are a simulation, not the place. A gate is made
// of many parts, so xray.ts counts those itself.
export function groupOf(type: string): 'trees' | 'things' | null {
  if (['car', 'people', 'gate', 'bollard'].includes(type)) return null;
  return /^(bloom|pine|palm|hedge|shrub|bed|island)/.test(type) ? 'trees' : 'things';
}
export type Tally = [number, number, number, number];
export const none = (): Tally => [0, 0, 0, 0];
// '80% measured, 20% unknown', the largest first. A share that rounds to nothing is still named, and only all of them is 100%.
export function shares(t: Tally) {
  const all = t.reduce((a, b) => a + b, 0);
  const percent = (n: number) => {
    if (n === all) return '100%';
    const p = Math.round((n / all) * 100);
    if (p < 1) return 'under 1%';
    return p > 99 ? 'over 99%' : `${p}%`;
  };
  return KINDS.filter((k) => t[k.kind])
    .sort((a, b) => t[b.kind] - t[a.kind])
    .map((k) => `${percent(t[k.kind])} ${k.name.toLowerCase()}`)
    .join(', ');
}
