// Where each kind of file lives, and the loaders for the ones that come whole. Each asks once, and not at all while its source is off.
import { ask, gz, part, unzip } from './net.ts';
import { here, notHere, on } from './sources.ts';
import { COUNTIES, county, DATA, town, TOWNS } from './town.ts';
import {
  isAround,
  isCounty,
  isExactPiece,
  isFind,
  isHouses,
  isIndex,
  isNamePiece,
  isNear,
  isObjects,
  isPhotosFile,
  isPlaces,
  isPointsFile,
  isRoofsFile,
  isSoldFile,
  isStreetPiece,
  isVersions,
  isWaterFile,
} from './formats.ts';
import type {
  AroundFile,
  FindFile,
  Houses,
  Index,
  IndexFile,
  Measured,
  NamePiece,
  NearFile,
  ObjectsFile,
  PointsFile,
  PointsSource,
  Sale,
  Shot,
  SoldFile,
  StreetPiece,
  Water,
} from './formats.ts';
import { exactStreet, pieceKey } from './addresses.ts';
import type { ExactStreet } from './addresses.ts';
import type { Check } from './read.ts';
import type { Point, Spot } from './types.ts';
// Where this county's files are, as a function of the kind and the ending.
export type Address = (kind: string, end: string) => string | null;
const places = new Map<string, Promise<Address>>();
export const placeOf = (code: string): Promise<Address> => {
  const known = places.get(code);
  if (known) return known;
  const made = ask(`us/versions/${code.slice(0, 2)}.json`)
    .then(async (r) => {
      if (code === county) await globalThis.earlyList;
      return r;
    })
    .then(async (r) => {
      const v: unknown = r.ok ? await r.json() : null;
      return isVersions(v) ? v : null;
    })
    .catch(() => null)
    .then((v): Address => {
      const f = v && Object.hasOwn(v, code) ? v[code] : null;
      if (!f) return (kind, end) => `${COUNTIES}${code}.${end}`;
      return (kind, end) => (f[kind] ? `us/${kind}/${code}/${f[kind]}.${end}` : null);
    });
  places.set(code, made);
  return made;
};
// Only asked in a county.
export const place = () => (county ? placeOf(county) : Promise.reject(Error('This town is not a county')));
export const fileOf = async (kind: string, end: string) => {
  const u = (await place())(kind, end);
  if (!u) throw Error(`This county has no ${kind}`);
  return u;
};
// Homes sold only add a glow, so they wait until the ride has begun: world.ts calls begin(), and adds them to the squares with sales(k).
let go: () => void;
export const started = new Promise<void>((ok) => (go = ok));
export const begin = () => {
  go();
};
// {square: shapes} of water and beaches. Loaded beside the first squares.
let sea: Promise<Record<string, Water[] | undefined>> | null = null;
export const water = (): Promise<Record<string, Water[] | undefined>> =>
  !on('water')
    ? Promise.resolve({})
    : (sea ??= (county ? place().then((f) => f('water', 'water.json.gz')) : Promise.resolve(DATA + 'water.json.gz'))
        .then((u) => (u ? gz(u, isWaterFile) : { squares: undefined }))
        .then((w) => w.squares ?? {})
        .catch(() => ({})));
// Homes sold in this county, where public records allow it: {source, newest, squares}. {} when there are none.
let sold: Promise<SoldFile> | null = null,
  have: SoldFile | null = null;
export const homes = (): Promise<SoldFile> =>
  !on('sold')
    ? Promise.resolve({})
    : (sold ??= (county ? started.then(place).then((f) => f('sold', 'sold.json.gz')) : Promise.resolve(null))
        .then((u): Promise<SoldFile> | SoldFile => (u ? gz(u, isSoldFile) : {}))
        .catch((): SoldFile => ({}))
        .then((d) => (have = d)));
export const sales = (k: string): { sales: Sale[]; newest: string } | null => {
  const all = on('sold') ? have?.squares : undefined;
  return all && Object.hasOwn(all, k) ? { sales: all[k], newest: have?.newest ?? '' } : null;
};
// {square: [buildings, wall heights, roofs]} from laser scans, see pipeline/laser.py. {} where nobody measured, which is nearly everywhere.
let tops: Promise<Record<string, Measured | undefined>> | null = null;
export const roofs = (): Promise<Record<string, Measured | undefined>> =>
  !on('roofs')
    ? Promise.resolve({})
    : (tops ??= (county ? place().then((f) => f('roofs', 'roofs.json.gz')) : Promise.resolve(null))
        .then((u) => (u ? gz(u, isRoofsFile) : { squares: undefined }))
        .then((r) => r.squares ?? {})
        .catch(() => ({})));
// {square: [where, colours, picture]} for the squares of this county that have an aerial photo.
let shot: Promise<Record<string, Shot | undefined>> | null = null;
export const photos = (): Promise<Record<string, Shot | undefined>> =>
  !on('photo')
    ? Promise.resolve({})
    : (shot ??= place()
        .then((f) => f('photo', 'photo.json.gz'))
        .then((u) => (u ? gz(u, isPhotosFile) : { squares: undefined }))
        .then((p) => p.squares ?? {})
        .catch(() => ({})));
export async function openIndex(): Promise<Index> {
  const sets = (tiles: string[], sharp: string[] = []) => ({ set: new Set(tiles), sharpSet: new Set(sharp) });
  if (!county) {
    const i = await gz(DATA + 'index.json.gz', isIndex);
    return { ...i, ...sets(i.tiles, i.sharp) };
  }
  const [i, shots] = await Promise.all([fileOf('map', 'json.gz').then((u) => gz(u, isCounty)), photos()]);
  TOWNS[county].name = `${i.name}, ${i.state}`;
  const tiles = Object.keys(i.squares);
  return {
    ...i,
    ...sets(tiles),
    shots,
    tiles,
    streets: {},
    zips: {},
    bytes: { shapes: i.bytes, photos: 0, sharp: 0 },
  };
}
// What the search box can find in a town: {places, streets}.
export async function findable(id: string): Promise<FindFile & { index?: IndexFile }> {
  if (TOWNS[id].county) return gz(await fileOf('find', 'find.json.gz'), isFind);
  const d = TOWNS[id].data,
    [places, index] = await Promise.all([
      gz(d + 'destinations.json.gz', isPlaces).catch((): Record<string, Spot> => ({})),
      gz(d + 'index.json.gz', isIndex),
    ]);
  return { places, streets: index.streets, index };
}
// House numbers of a county, a few hundred KB, fetched when someone types one.
const houses = new Map<string, Promise<Houses[]>>();
export const numbersOf = (code: string): Promise<Houses[]> => {
  const known = houses.get(code);
  if (known) return known;
  const made = placeOf(code)
    .then((f) => f('addr', 'addr.json.gz'))
    .then((u) => (u ? gz(u, isHouses) : []))
    .catch((): Houses[] => []);
  houses.set(code, made);
  return made;
};
// The [lat, lon] another county's metres are counted from. null when it cannot be had.
export const originOf = (code: string): Promise<Point | null> =>
  placeOf(code)
    .then((f) => f('map', 'json.gz'))
    .then((u) => (u ? gz(u, isCounty) : null))
    .then((i) => i && i.origin)
    .catch(() => null);
// On your own computer the lists are where they were built. Online there is one place, so a missing piece is asked for once.
const spot: Partial<Location> | undefined = 'location' in globalThis ? location : undefined,
  AT_HOME = !spot || /^(localhost|127\.|\[::1\]|$)/.test(spot.hostname ?? '');
const gone = (e: unknown) => e instanceof Error && / 404$/.test(e.message);
// Exact house numbers, for the few counties that publish them: first a small list of where each street is, then only the piece with the
// street that was typed. null when there are none, or when they did not come: then the ranges of numbersOf have to do.
export interface ExactPiece {
  source: PointsSource;
  streets: ExactStreet[];
}
const lists = new Map<string, Promise<PointsFile | null>>(),
  slices = new Map<string, Promise<ExactPiece | null>>();
// Kept, but a failure of the network is not: the next question asks again.
const kept = <V>(all: Map<string, Promise<V | null>>, k: string, get: () => Promise<V | null>) => {
  const known = all.get(k);
  if (known) return known;
  const made = get().catch((e: unknown) => {
    if (!gone(e)) {
      all.delete(k);
      console.warn('Exact house numbers did not come', e);
    }
    return null;
  });
  all.set(k, made);
  return made;
};
export const pointsOf = (code: string) =>
  kept(lists, code, async () => {
    const u = (await placeOf(code))('points', 'points.json.gz');
    return u ? gz(u, isPointsFile) : null;
  });
// street: as streetKey spells it.
export const exactOf = async (code: string, street: string): Promise<ExactPiece | null> => {
  const list = await pointsOf(code),
    key = pieceKey(street);
  if (!list || !Object.hasOwn(list.pieces, key)) return null;
  const [at, bytes] = list.pieces[key];
  return kept(slices, `${code}/${key}`, async () => {
    const u = (await placeOf(code))('points', 'points.pack');
    if (!u) return null;
    const streets = await unzip(await part(u, at, bytes), isExactPiece, `${u} ${key}`);
    return { source: list.source, streets: streets.map(exactStreet) };
  });
};
// One piece of a list that is cut up by first letters, {} when nothing starts that way. Kept, so typing on asks for nothing twice.
const keeper = <P extends object>(folder: string, is: Check<P>, none: P) => {
  const pieces = new Map<string, Promise<P>>();
  return (mark: string, start: string): Promise<P> => {
    const k = `${folder}/${mark}/${start}.json.gz`,
      known = pieces.get(k);
    if (known) return known;
    const made = gz('us/' + k, is)
      .catch((e: unknown) => {
        if (AT_HOME && gone(e)) return gz(COUNTIES + k, is);
        throw e;
      })
      .catch((e: unknown) => {
        if (gone(e)) return none;
        pieces.delete(k);
        throw e;
      });
    pieces.set(k, made);
    return made;
  };
};
const noStreets: StreetPiece = {},
  noNames: NamePiece = {};
export const streetPiece = keeper('streets', isStreetPiece, noStreets),
  namePiece = keeper('names', isNamePiece, noNames);
export const numbers = (): Promise<Houses[]> => (county ? numbersOf(county) : Promise.resolve([]));
// Things on the street, see street-objects.ts: {types, squares, source, url, licence}. null where nobody made the file, which is nearly everywhere.
let found: Promise<ObjectsFile | null> | null = null;
export const objects = (): Promise<ObjectsFile | null> =>
  !on('objects')
    ? Promise.resolve(null)
    : (found ??= (
        county
          ? place().then((f) => f('objects', 'objects.json.gz'))
          : Promise.resolve(town === 'local' ? null : DATA + 'objects.json.gz')
      )
        .then((u) => (u ? gz(u, isObjects) : null))
        .catch(() => null));
// Everyday places for "What's nearby", see nearby.ts: {updated, kinds}. null where nobody made the file. Asked again after a failure.
let everyday: Promise<NearFile | null> | null = null;
export const nearby = (): Promise<NearFile | null> =>
  (everyday ??= (
    county
      ? place().then((f) => f('near', 'near.json.gz'))
      : Promise.resolve(town === 'local' ? null : DATA + 'near.json.gz')
  )
    .then((u) => (u ? gz(u, isNear) : null))
    .catch(() => {
      everyday = null;
      return null;
    }));
// Zip borders, typical prices and the small map of a county, from national data. {} when there is none.
let near: Promise<AroundFile> | null = null;
export const around = (): Promise<AroundFile> =>
  (near ??= place()
    .then((f) => f('around', 'around.json.gz'))
    .then((u): Promise<AroundFile> | AroundFile => (u ? gz(u, isAround) : {}))
    .catch(() => ({})));
// The sources this place has, for the switches. Asks for nothing but the list of files.
export const sourcesHere = async () => here(county ? await place() : null, county, town === 'local');
export const sourcesMissing = async () => notHere(county ? await place() : null, county, town === 'local');
