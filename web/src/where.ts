// Where the rider is: county and state, city, zip code, school district and school zones. The one place that decides it, so that what says it
// in words and what shows it at a border can never disagree. The names of cities and zip codes are in files that the small map and the readout
// need anyway. School districts and zones are files of their own, for each county that has them in its list, and only asked for when somebody
// wants them. So a place shows the schools of a spot as soon as its data is there, and nobody has to name the place here.
// Neighborhoods are left out: our files have at most the middle of one, and nobody draws the border of most.
import type { Area } from './areas.ts';
import type { Districts } from './districts.ts';
import type { Zone, Zones } from './school-zones.ts';
import type { Rider } from './types.ts';
import { areaAt, countiesNear, gather, joined, toBorder } from './areas.ts';
import { now } from './county.ts';
import { districts } from './districts.ts';
import { LEVELS, zones } from './school-zones.ts';
import { smallMap } from './files.ts';
import { STATES } from './states.ts';
import { FIRST, TOWNS, town } from './town.ts';
import { index } from './world.ts';
const OVER = 12, // metres past a border. Else a street along it would change the place again and again
  JUMP = 250, // metres between two looks, which nobody rides
  FASTEST = 600; // metres a second, for a computer that looks rarely
interface Spot {
  x: number;
  y: number;
}
// The area of a kind that the rider is in, which changes only some metres past a border. null outside all of them, undefined while nobody
// knows them.
export function settled<A extends Area>() {
  let now: A | null | undefined;
  return ({ x, y }: Spot, list: A[] | undefined, jumped: boolean) => {
    if (!list) return (now = undefined);
    const found = areaAt(list, x, y),
      a = list.find((o) => o === found) ?? null,
      edge = a ?? now;
    if (now === undefined || jumped || !edge || a?.name === now?.name || toBorder(edge, x, y) >= OVER) now = a;
    return now;
  };
}
// Whether the rider was put somewhere else since the last look.
export function jumps(clock = () => performance.now()) {
  let last: (Spot & { t: number }) | null = null;
  return ({ x, y }: Spot) => {
    const t = clock(),
      far = !last || Math.hypot(x - last.x, y - last.y) > Math.max(JUMP, ((t - last.t) / 1000) * FASTEST);
    last = { x, y, t };
    return far;
  };
}
// "Hudson County, NJ" in its parts, and the state's whole name. New York's own map has another title.
export function countyAndState(code: string | null, title: string) {
  const own = !code && town === FIRST,
    [, county = '', short = ''] = /^(.+), ([A-Z]{2})$/.exec(own ? 'New York County, NY' : title) ?? [];
  return { county, short, state: STATES[own ? '36' : (code ?? '').slice(0, 2)] ?? short };
}
// What is known of the schools around: districts of every place, and zones where somebody publishes them.
interface Taught {
  first: Area[] | undefined;
  later: Area[] | undefined;
  year: string;
  zones: Zones[];
  levels: Zone[][] | undefined; // of each level
}
const NOTHING: Taught = { first: undefined, later: undefined, year: '', zones: [], levels: undefined };
async function schoolsOf(codes: string[]): Promise<Taught> {
  const [all, zoned] = await Promise.all([
      Promise.all(codes.map((c) => districts(c))),
      Promise.all(codes.map((c) => zones(c))),
    ]),
    got = all.filter((d): d is Districts => d !== null),
    own = zoned.filter((z): z is Zones => z !== null);
  return {
    first: got.length ? joined(got.map((d) => d.first)) : undefined,
    later: got.length ? joined(got.map((d) => d.later)) : undefined,
    year: got.at(0)?.year ?? '',
    zones: own,
    levels: own.length ? LEVELS.map((_, n) => own.flatMap((z) => z.all.filter((a) => a.level === n))) : undefined,
  };
}
export type Here = ReturnType<ReturnType<typeof whereabouts>>;
export function whereabouts() {
  const jumped = jumps(),
    city = settled(),
    zip = settled(),
    first = settled(),
    later = settled(),
    levels = LEVELS.map(() => settled<Zone>());
  let cities: Area[] | undefined,
    zips: Area[] | undefined,
    taught = NOTHING,
    known = '',
    learned: string | null = null;
  // The names and borders around the rider, again when another county comes close.
  const learn = async (codes: string[]) => {
    const count = Object.keys(index().zips).length,
      key = `${codes.join()} ${count}`;
    if (key === known) return;
    known = key;
    const maps = (await Promise.all(codes.map((c) => smallMap(c)))).filter((m) => m !== null);
    if (key !== known) return;
    const all = gather(maps, index().zips, (k) => k === 'cities' || k === 'zips');
    cities = maps.length ? all.cities : undefined;
    zips = count ? all.zips : undefined;
  };
  const learnSchools = async (codes: string[]) => {
    const key = codes.join();
    if (key === learned) return;
    learned = key;
    const got = await schoolsOf(codes);
    if (key === learned) taught = got;
  };
  // A few times a second. schools: whether somebody wants to know the school district and the zones.
  return (me: Rider, schools: boolean) => {
    const put = jumped(me),
      codes = countiesNear(me);
    void learn(codes);
    if (schools) void learnSchools(codes);
    const zoned = levels.map((l, n) => l(me, taught.levels?.[n], put) ?? null);
    return {
      jumped: put,
      // The county changes where the page calls it another one, see lines.ts.
      ...countyAndState(now.county, now.name || TOWNS[town].name),
      city: city(me, cities, put),
      zip: zip(me, zips, put),
      district: first(me, taught.first, put),
      high: later(me, taught.later, put), // the district for the higher grades, where that is another one
      year: taught.year,
      zoned,
      about: taught.zones.find((z) => z.all.some((a) => zoned.includes(a))) ?? null, // their year, and what else has to be said
    };
  };
}
