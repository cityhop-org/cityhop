// Schools on the small map. They come from the list of the whole county (pipeline/us_schools.py), asked for once the map shows schools, and
// take the place of those of OpenStreetMap, which are a name only. Where a county has no such list, or it did not come, those stay.
import type { Label, Place } from './types.ts';
import type { School, SchoolsFile } from './formats.ts';
import { schools } from './files.ts';
import { counties, countyAt } from './county.ts';
import { shorten } from './place-types.ts';
// Metres within which a kindergarten of OpenStreetMap is the one in a school that has a dot already.
const SAME = 150;
// The mark of one that is all or mostly online. Its position is an office.
export const isOnline = (s: School) => s[7].includes('v');
let all: Label[] = [],
  have = new Set<string>(),
  asked: string | null = null,
  said = new WeakMap<Place, boolean>();
export const mapSchools = (): readonly Label[] => all;
// Those of another county are left to the list of that county, so no school is there twice.
export const labelsOf = (d: SchoolsFile): Label[] =>
  d.schools.flatMap((s): Label[] => {
    const [x, y, name, , grades] = s;
    if (s[10] || isOnline(s)) return [];
    const full = shorten(name, 40) + (grades && `, ${grades}`);
    return [{ kind: 'civic', x, y, text: shorten(name), full }];
  });
// done is called once there is something new to draw.
export function askSchools(done: () => void) {
  const codes = counties(),
    key = codes.join();
  if (key === asked) return;
  asked = key;
  void Promise.all(codes.map(async (code) => ({ code, d: await schools(code) }))).then((found) => {
    if (key !== asked) return;
    const here = found.flatMap(({ code, d }) => (d ? [{ code, d }] : []));
    have = new Set(here.map((f) => f.code));
    all = here.flatMap((f) => labelsOf(f.d));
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
      have.has(countyAt(p.x, p.y)) &&
      (p.cat === 'school' || p.cat === 'prep_school' || (p.cat === 'kindergarten' && close()));
    said.set(p, yes);
  }
  return yes;
}
