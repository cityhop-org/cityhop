// Where each kind of file lives, and the loaders for the ones that come whole. Each asks once, and not at all while its source is off.
import { ask, gz } from './net.ts';
import { here, on } from './sources.ts';
import { COUNTIES, county, DATA, town, TOWNS } from './town.ts';
// Where this county's files are, as a function of the kind and the ending.
const places = new Map();
export const placeOf = (code) => {
  if (!places.has(code))
    places.set(
      code,
      ask(`us/versions/${code.slice(0, 2)}.json`)
        .then(async (r) => {
          if (code === county) await globalThis.early?.more;
          return r;
        })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((v) => {
          const f = v?.[code];
          return (kind, end) =>
            f ? (f[kind] ? `us/${kind}/${code}/${f[kind]}.${end}` : null) : `${COUNTIES}${code}.${end}`;
        }),
    );
  return places.get(code);
};
export const place = () => placeOf(county);
// Homes sold only add a glow, so they wait until the ride has begun: world.ts calls begin(), and adds them to the squares with sales(k).
let begin;
export const started = new Promise((ok) => (begin = ok));
export { begin };
// {square: shapes} of water and beaches. Loaded beside the first squares.
let sea = null;
export const water = () =>
  !on('water')
    ? Promise.resolve({})
    : (sea ??= (county ? place().then((f) => f('water', 'water.json.gz')) : Promise.resolve(DATA + 'water.json.gz'))
        .then((u) => (u ? gz(u) : {}))
        .then((w) => w.squares || {})
        .catch(() => ({})));
// Homes sold in this county, where public records allow it: {source, newest, squares}. {} when there are none.
let sold = null,
  have = null;
export const homes = () =>
  !on('sold')
    ? Promise.resolve({})
    : (sold ??= (county ? started.then(place).then((f) => f('sold', 'sold.json.gz')) : Promise.resolve(null))
        .then((u) => (u ? gz(u) : {}))
        .catch(() => ({}))
        .then((d) => (have = d)));
export const sales = (k) => (on('sold') && have?.squares?.[k] ? { sales: have.squares[k], newest: have.newest } : null);
// {square: [buildings, wall heights, roofs]} from laser scans, see pipeline/laser.py. {} where nobody measured, which is nearly everywhere.
let tops = null;
export const roofs = () =>
  !on('roofs')
    ? Promise.resolve({})
    : (tops ??= (county ? place().then((f) => f('roofs', 'roofs.json.gz')) : Promise.resolve(null))
        .then((u) => (u ? gz(u) : {}))
        .then((r) => r.squares || {})
        .catch(() => ({})));
// {square: [where, colours, picture]} for the squares of this county that have an aerial photo.
let shot = null;
export const photos = () =>
  !on('photo')
    ? Promise.resolve({})
    : (shot ??= place()
        .then((f) => f('photo', 'photo.json.gz'))
        .then((u) => (u ? gz(u) : {}))
        .then((p) => p.squares || {})
        .catch(() => ({})));
export async function openIndex() {
  if (!county) return gz(DATA + 'index.json.gz');
  const [i, shots] = await Promise.all([place().then((f) => gz(f('map', 'json.gz'))), photos()]);
  TOWNS[county].name = `${i.name}, ${i.state}`;
  return {
    ...i,
    shots,
    tiles: Object.keys(i.squares),
    streets: {},
    zips: {},
    bytes: { shapes: i.bytes, photos: 0, sharp: 0 },
  };
}
// What the search box can find in a town: {places, streets}.
export async function findable(id) {
  if (TOWNS[id].county) return gz((await place())('find', 'find.json.gz'));
  const d = TOWNS[id].data,
    [places, index] = await Promise.all([gz(d + 'destinations.json.gz').catch(() => ({})), gz(d + 'index.json.gz')]);
  return { places, streets: index.streets, index };
}
// House numbers of a county, a few hundred KB, fetched when someone types one.
const houses = new Map();
export const numbersOf = (code) => {
  if (!houses.has(code))
    houses.set(
      code,
      placeOf(code)
        .then((f) => f('addr', 'addr.json.gz'))
        .then((u) => (u ? gz(u) : []))
        .catch(() => []),
    );
  return houses.get(code);
};
// The [lat, lon] another county's metres are counted from. null when it cannot be had.
export const originOf = (code) =>
  placeOf(code)
    .then((f) => gz(f('map', 'json.gz')))
    .then((i) => i.origin)
    .catch(() => null);
// On your own computer the lists are where they were built. Online there is one place, so a missing piece is asked for once.
const AT_HOME = !globalThis.location || /^(localhost|127\.|\[::1\]|$)/.test(location.hostname || '');
// One piece of the list of US streets, {} when no street starts that way. Kept, so typing on asks for nothing twice.
const pieces = new Map();
export const streetPiece = (mark, start, folder = 'streets') => {
  const k = `${folder}/${mark}/${start}.json.gz`;
  if (!pieces.has(k))
    pieces.set(
      k,
      gz('us/' + k)
        .catch((e) => {
          if (AT_HOME && / 404$/.test(e.message)) return gz(COUNTIES + k);
          throw e;
        })
        .catch((e) => {
          if (/ 404$/.test(e.message)) return {};
          pieces.delete(k);
          throw e;
        }),
    );
  return pieces.get(k);
};
export const numbers = () => (county ? numbersOf(county) : Promise.resolve([]));
// Things on the street, see street-objects.ts: {types, squares, source, url, licence}. null where nobody made the file, which is nearly everywhere.
let found = null;
export const objects = () =>
  !on('objects')
    ? Promise.resolve(null)
    : (found ??= (
        county
          ? place().then((f) => f('objects', 'objects.json.gz'))
          : Promise.resolve(town === 'local' ? null : DATA + 'objects.json.gz')
      )
        .then((u) => (u ? gz(u) : null))
        .catch(() => null));
// Everyday places for "What's nearby", see nearby.ts: {updated, kinds}. null where nobody made the file. Asked again after a failure.
let everyday = null;
export const nearby = () =>
  (everyday ??= (
    county
      ? place().then((f) => f('near', 'near.json.gz'))
      : Promise.resolve(town === 'local' ? null : DATA + 'near.json.gz')
  )
    .then((u) => (u ? gz(u) : null))
    .catch(() => {
      everyday = null;
      return null;
    }));
// Zip borders, typical prices and the small map of a county, from national data. {} when there is none.
let near = null;
export const around = () =>
  (near ??= place()
    .then((f) => f('around', 'around.json.gz'))
    .then((u) => (u ? gz(u) : {}))
    .catch(() => ({})));
// The sources this place has, for the switches. Asks for nothing but the list of files.
export const sourcesHere = async () => here(county ? await place() : null, county, town === 'local');
