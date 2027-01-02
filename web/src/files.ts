// Where each kind of file lives, and the loaders for the ones that come whole. Each asks once, and not at all while its source is off.
import { ask, gz, part, unzip } from './net.ts';
import { here, notHere, on, SOURCES } from './sources.ts';
import { counties, now } from './county.ts';
import type { Mover } from './county.ts';
import { COUNTIES, county, DATA, town, TOWNS } from './town.ts';
import {
  isAround,
  isCounty,
  isExactPiece,
  isFind,
  isGates,
  isHouses,
  isIndex,
  isMap,
  isNamePiece,
  isNear,
  isObjects,
  isPhotosFile,
  isPlaces,
  isPointsFile,
  isRoofsFile,
  isScanFile,
  isSchools,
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
  MapFile,
  Measured,
  NamePiece,
  NearFile,
  ObjectsFile,
  PointsFile,
  PointsSource,
  RoofsFile,
  Sale,
  ScanFile,
  SchoolsFile,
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
const places = new Map<string, Promise<Address>>(),
  have = new Map<string, SoldFile>(); // the homes sold that are here, by county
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
// What is kept of a county, by its code: one answer per county and kind, asked for once, or again when it did not come. '' is a town of its own, such as New York. Called
// without a code it is about the county the rider is in.
const drops: ((code: string) => void)[] = [(code) => places.delete(code)];
function each<D>(load: (code: string) => Promise<D>) {
  const kept = new Map<string, Promise<D>>();
  drops.push((code) => kept.delete(code));
  return (code = now.county ?? ''): Promise<D> => {
    const known = kept.get(code);
    if (known) return known;
    const made = load(code);
    kept.set(code, made);
    made.catch(() => {
      if (kept.get(code) === made) kept.delete(code);
    });
    return made;
  };
}
// For what other files keep of a county: f is called when it goes.
export const onRelease = (f: (code: string) => void) => {
  drops.push(f);
};
// Forgets a county: it is far away now, or its files did not come and are to be asked for again.
export const release = (code: string) => {
  for (const drop of drops) drop(code);
  have.delete(code);
};
// Where a file is: a county's goes by kind and ending, a town has a folder of its own. null when there is none.
const find = (code: string, kind: string, end: string, ofTown: string | null = null) =>
  code ? placeOf(code).then((f) => f(kind, end)) : Promise.resolve(ofTown);
export const fileOf = async (kind: string, end: string, code = county ?? '') => {
  const u = await find(code, kind, end);
  if (!u) throw Error(`This county has no ${kind}`);
  return u;
};
// What a file of another county says, in the metres of this page.
const ours = <D>(code: string, d: D, move: (m: Mover) => (code: string, d: D) => D): D =>
  now.beyond && code && code !== county ? move(now.beyond.move)(code, d) : d;
// Homes sold only add a glow, so they wait until the ride has begun: world.ts calls begin(), and adds them to the squares with sales(k).
let go: () => void;
export const started = new Promise<void>((ok) => (go = ok));
export const begin = () => {
  go();
};
// {square: shapes} of water and beaches. Loaded beside the first squares.
const sea = each((code) =>
  find(code, 'water', 'water.json.gz', DATA + 'water.json.gz')
    .then((u) => (u ? gz(u, isWaterFile) : { squares: undefined }))
    .then((w): Record<string, Water[] | undefined> => w.squares ?? {})
    .catch(() => ({})),
);
export const water = (code = county ?? ''): Promise<Record<string, Water[] | undefined>> =>
  on('water') ? sea(code) : Promise.resolve({});
// Homes sold in a county, where public records allow it: {source, newest, squares}. {} when there are none.
const sold = each((code) =>
  (code ? started.then(() => find(code, 'sold', 'sold.json.gz')) : Promise.resolve(null))
    .then((u): Promise<SoldFile> | SoldFile => (u ? gz(u, isSoldFile) : {}))
    .catch((): SoldFile => ({}))
    .then((d) => {
      const o = ours(code, d, (m) => m.sold);
      have.set(code, o);
      return o;
    }),
);
export const homes = (code?: string): Promise<SoldFile> => (on('sold') ? sold(code) : Promise.resolve({}));
// Those in a square, from every county that is here.
export const sales = (k: string): { sales: Sale[]; newest: string } | null => {
  if (!on('sold')) return null;
  const all: Sale[] = [];
  let newest = '';
  for (const d of have.values()) {
    if (!d.squares || !Object.hasOwn(d.squares, k)) continue;
    all.push(...d.squares[k]);
    if (d.newest && d.newest > newest) newest = d.newest;
  }
  return all.length ? { sales: all, newest } : null;
};
// {square: [buildings, wall heights, roofs]} from laser scans, see pipeline/laser.py. {} where nobody measured, which is nearly everywhere.
const tops = each((code) =>
  find(code, 'roofs', 'roofs.json.gz')
    .then((u): Promise<RoofsFile> | RoofsFile => (u ? gz(u, isRoofsFile) : {}))
    .catch((): RoofsFile => ({})),
);
export const roofs = (code = county ?? ''): Promise<Record<string, Measured | undefined>> =>
  on('roofs') ? tops(code).then((r) => r.squares ?? {}) : Promise.resolve({});
// The year that scan was made. Only asked where the heights are in use.
export const scanYear = async (code = county ?? '') => {
  const { flown } = await tops(code);
  return typeof flown === 'string' && /^\d{4}$/.test(flown) ? flown : undefined;
};
// Where the real trees of each square are, for the few places with a laser scan that was looked through for them. null elsewhere.
const scan = each((code) =>
  find(code, 'trees', 'trees.json.gz')
    .then((u) => (u ? gz(u, isScanFile) : null))
    .catch(() => null),
);
export const scans = (code = county ?? ''): Promise<ScanFile | null> =>
  on('scan') ? scan(code) : Promise.resolve(null);
// {square: [where, colours, picture]} for the squares of a county that have an aerial photo.
const shot = each((code) =>
  find(code, 'photo', 'photo.json.gz')
    .then((u) => (u ? gz(u, isPhotosFile) : { squares: undefined }))
    .then((p): Record<string, Shot | undefined> => p.squares ?? {})
    .catch(() => ({})),
);
export const photos = (code = county ?? ''): Promise<Record<string, Shot | undefined>> =>
  on('photo') ? shot(code) : Promise.resolve({});
// A county's own list of squares, in its own metres.
export const listOf = each((code) => fileOf('map', 'json.gz', code).then((u) => gz(u, isCounty)));
let size = 0; // squares of a town of its own
export async function openIndex(): Promise<Index> {
  const sets = (tiles: string[], sharp: string[] = []) => ({ set: new Set(tiles), sharpSet: new Set(sharp) });
  if (!county) {
    const i = await gz(DATA + 'index.json.gz', isIndex);
    size = i.tiles.length;
    return { ...i, ...sets(i.tiles, i.sharp) };
  }
  const [i, shots] = await Promise.all([listOf(county), photos()]);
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
// What the search box can find in a town or a county: {places, streets}.
export async function findable(id: string): Promise<FindFile & { index?: IndexFile }> {
  if (!Object.hasOwn(TOWNS, id) || TOWNS[id].county)
    return ours(id, await gz(await fileOf('find', 'find.json.gz', id), isFind), (m) => m.find);
  const d = TOWNS[id].data,
    [places, index] = await Promise.all([
      gz(d + 'destinations.json.gz', isPlaces).catch((): Record<string, Spot> => ({})),
      gz(d + 'index.json.gz', isIndex),
    ]);
  return { places, streets: index.streets, index };
}
// House numbers of a county, a few hundred KB, fetched when someone types one. In that county's own metres, which is what links go by.
const houses = each((code) =>
  (code ? find(code, 'addr', 'addr.json.gz') : Promise.resolve(null))
    .then((u) => (u ? gz(u, isHouses) : []))
    .catch((): Houses[] => []),
);
export const numbersOf = (code: string): Promise<Houses[]> => houses(code);
// The [lat, lon] another county's metres are counted from. null when it cannot be had.
export const originOf = (code: string): Promise<Point | null> =>
  listOf(code)
    .then((i) => i.origin)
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
drops.push((code) => {
  lists.delete(code);
  for (const k of slices.keys()) if (k.startsWith(code)) slices.delete(k);
});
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
// The same in the metres of this page.
export const numbers = each((code) => houses(code).then((d) => ours(code, d, (m) => m.houses)));
// Things on the street, see street-objects.ts: {types, squares, source, url, licence}. null where nobody made the file, which is nearly everywhere.
const found = each((code) =>
  find(code, 'objects', 'objects.json.gz', town === 'local' ? null : DATA + 'objects.json.gz')
    .then((u) => (u ? gz(u, isObjects) : null))
    .then((d) => d && ours(code, d, (m) => m.objects))
    .catch(() => null),
);
// Those of every county that is here, as one.
const ofEvery = async (get: typeof found): Promise<ObjectsFile | null> => {
  const codes = counties();
  if (codes.length < 2) return get(codes.at(0));
  const all = (await Promise.all(codes.map((c) => get(c)))).filter((d) => d !== null);
  return all.length ? joinedObjects(all) : null;
};
export const objects = (): Promise<ObjectsFile | null> => (on('objects') ? ofEvery(found) : Promise.resolve(null));
// Gates and bollards, see gates.ts, in the same way.
const gated = each((code) =>
  find(code, 'gates', 'gates.json.gz')
    .then((u) => (u ? gz(u, isGates) : null))
    .then((d) => d && ours(code, d, (m) => m.objects))
    .catch(() => null),
);
export const gates = (): Promise<ObjectsFile | null> => (on('gates') ? ofEvery(gated) : Promise.resolve(null));
// Everyday places for "What's nearby", see nearby.ts: {updated, kinds}. null where nobody made the file. Asked again after a failure.
const everyday = each((code) =>
  find(code, 'near', 'near.json.gz', town === 'local' ? null : DATA + 'near.json.gz')
    .then((u) => (u ? gz(u, isNear) : null))
    .then((d) => d && ours(code, d, (m) => m.near)),
);
export const nearby = (code = now.county ?? ''): Promise<NearFile | null> => everyday(code).catch(() => null);
// Public and private schools, see schools.ts. Asked for when a card opens or the small map shows schools. null where there is no such file.
const taught = each((code) =>
  find(code, 'schools', 'schools.json.gz', town === 'local' ? null : DATA + 'schools.json.gz')
    .then((u) => (u ? gz(u, isSchools) : null))
    .then((d) => d && ours(code, d, (m) => m.schools)),
);
export const schools = (code = now.county ?? ''): Promise<SchoolsFile | null> => taught(code).catch(() => null);
// Zip borders, typical prices and the small map of a county, from national data. {} when there is none.
export const around = each((code) =>
  find(code, 'around', 'around.json.gz')
    .then((u): Promise<AroundFile> | AroundFile => (u ? gz(u, isAround) : {}))
    .then((d) => ours(code, d, (m) => m.around))
    .catch((): AroundFile => ({})),
);
// The small map of a county or of a town of its own. null when there is none. Browsers keep files for a day. With the number of squares in its
// address, a town that grew never comes with the small map from before.
export const smallMap = each(async (code): Promise<MapFile | null> =>
  code ? ((await around(code)).map ?? null) : gz(`${DATA}minimap.json.gz?${size}`, isMap).catch(() => null),
);
// Several counties' things on the street as one list. Each file has its own list of types.
export function joinedObjects(all: ObjectsFile[]): ObjectsFile {
  const types = [...new Set(all.flatMap((d) => d.types))],
    squares: ObjectsFile['squares'] = {};
  for (const d of all)
    for (const [k, list] of Object.entries(d.squares))
      (squares[k] ??= []).push(...list.map(([n, ...rest]) => [types.indexOf(d.types[n]), ...rest]));
  return { ...all[0], types, squares };
}
// The sources this place has, for the switches: those of every county that is here. Asks for nothing but the list of files.
const ofAll = async (list: typeof here) => {
  const all = await Promise.all(
    counties().map(async (c) => (c ? list(await placeOf(c), c, false) : list(null, null, town === 'local'))),
  );
  return new Set(all.flat());
};
export const sourcesHere = async () => {
  const all = await ofAll(here);
  return SOURCES.filter((s) => all.has(s));
};
// And those none of them has.
export const sourcesMissing = async () => {
  const [all, some] = await Promise.all([ofAll(notHere), ofAll(here)]);
  return SOURCES.filter((s) => all.has(s) && !some.has(s));
};
