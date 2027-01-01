// Schools on the small map. They come from the list of the whole county (pipeline/us_schools.py), asked for once the map shows schools, and
// take the place of those of OpenStreetMap, which are a name only. Where a county has no such list, or it did not come, those stay.
import type { Place } from './types.ts';
import type { School, SchoolsFile } from './formats.ts';
import { town } from './town.ts';
// What it needs of files.ts and county.ts is handed over. Imported here, those would be cut into one more file for the first visit to fetch.
export interface Needs {
  schools: (code: string) => Promise<SchoolsFile | null>;
  counties: () => string[];
  countyAt: (x: number, y: number) => string;
}
export interface Dot {
  x: number;
  y: number;
  name: string;
  grades: string;
}
// Metres within which a kindergarten of OpenStreetMap is the one in a school that has a dot already.
const SAME = 150;
// The mark of one that is all or mostly online, as in schools.ts.
const isOnline = (s: School) => s[7].includes('v');
let all: Dot[] = [],
  countyOf: Needs['countyAt'] = () => '',
  have = new Set<string>(),
  asked: string | null = null,
  said = new WeakMap<Place, boolean>();
export const mapSchools = (): readonly Dot[] => all;
// Those of another county are left to the list of that county, so no school is there twice.
export const shownOf = (d: SchoolsFile): Dot[] =>
  d.schools.flatMap((s) => (s[10] || isOnline(s) ? [] : [{ x: s[0], y: s[1], name: s[2], grades: s[4] }]));
// done is called once there is something new to draw.
export function askSchools(done: () => void, { schools, counties, countyAt }: Needs) {
  const codes = counties(),
    // town is in it because every packed file shares town.ts. One that does not costs each visit a request, see tools/perf.mjs.
    key = [town, ...codes].join();
  if (key === asked) return;
  asked = key;
  countyOf = countyAt;
  void Promise.all(codes.map(async (code) => ({ code, d: await schools(code) }))).then((found) => {
    if (key !== asked) return;
    const here = found.flatMap(({ code, d }) => (d ? [{ code, d }] : []));
    have = new Set(here.map((f) => f.code));
    all = here.flatMap((f) => shownOf(f.d));
    said = new WeakMap();
    done();
  });
}
// Whether the list has a dot of its own for this place.
export function inList(p: Place) {
  if (!have.size) return false;
  let yes = said.get(p);
  if (yes === undefined) {
    const close = () => all.some((s) => Math.hypot(s.x - p.x, s.y - p.y) < SAME);
    yes =
      have.has(countyOf(p.x, p.y)) &&
      (p.cat === 'school' || p.cat === 'prep_school' || (p.cat === 'kindergarten' && close()));
    said.set(p, yes);
  }
  return yes;
}
