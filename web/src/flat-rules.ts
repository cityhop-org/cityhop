// What the name of a flat, such as 12C, says about where it is: its floors and its line. Flats of one line are usually above each other.
// Only rules, no walls: flat-walls.ts gives each line its place. Clerks write these names by hand, so what does not clearly fit stays
// unknown: a sale then lights a line around its floor, or only counts for the building.
export interface Named {
  floor: number; // the lowest one
  storeys: number;
  lines: string[]; // 'C', or '4' for a building that numbers them. More than one: joined flats. None: the name does not say
  top: boolean; // a penthouse
}
const A = 65,
  ALPHABET = 26,
  code = (s: string) => s.charCodeAt(0) - A,
  follow = (s: string) => Array.from(s).every((c, i) => !i || code(c) === code(s[i - 1]) + 1),
  twin = (s: string) => s.length === 2 && s[0] === s[1];
// The place of a line among the others: A and 1 come first, and AA comes after Z. -1 when it has none.
export function indexOf(line: string) {
  if (/^\d+$/.test(line)) return +line - 1;
  return twin(line) ? ALPHABET + code(line) : code(line);
}
// DE is D and E made into one, and BB is a line of its own. NS, FW or REW may be a side, a name or a typing error.
function linesIn(letters: string) {
  if (letters.length === 1 || twin(letters)) return [letters];
  return follow(letters) ? Array.from(letters) : [];
}
// 12C, 12-C, 12CD, 12C/D, 12C/12D. floors: the one or two that the name says itself.
function lettered(s: string): { floors: number[]; lines: string[] } | null {
  const m =
    /^(\d{1,2})([A-Z]{1,3})$/.exec(s) ??
    /^(\d{1,2})([A-Z])\/(?:\1)?([A-Z])$/.exec(s) ??
    /^(\d{1,2})([A-Z])\1([A-Z])$/.exec(s);
  if (!m) return null;
  return { floors: [+m[1]], lines: m[3] ? [...new Set([m[2], m[3]])] : linesIn(m[2]) };
}
// 4/5B, 4B5B, 4B/5B and 1415B: one flat on two floors, which have to follow each other. 30/31 only when the sale says floor 30, since it may
// also be flats 30 and 31.
function twoStorey(s: string, floor: number): { floors: number[]; lines: string[] } | null {
  const bare = /^(\d{1,2})\/(\d{1,2})$/.exec(s);
  if (bare) return +bare[1] === floor && +bare[2] === floor + 1 ? { floors: [floor, floor + 1], lines: [] } : null;
  const m =
    /^(\d{1,2})\/(\d{1,2})([A-Z]{1,3})$/.exec(s) ??
    /^(\d\d)(\d\d)([A-Z])$/.exec(s) ??
    /^(\d{1,2})[A-Z]\/?(\d{1,2})([A-Z])$/.exec(s);
  if (!m || +m[2] !== +m[1] + 1) return null;
  const first = /^\d{1,2}([A-Z])/.exec(s)?.[1];
  return { floors: [+m[1], +m[2]], lines: first && first !== m[3] ? [] : linesIn(m[3]) };
}
// PH, PHB, PH2 and PH12B. A bare PH12 may be the twelfth penthouse or one on floor 12.
function penthouse(s: string) {
  const m = /^(?:PH|PENTHOUSE)(?:\d{1,2}([A-Z])|([A-Z])|(\d))?/.exec(s),
    line = m && m[0] === s ? m[1] || m[2] || m[3] : undefined;
  return m && { lines: line && line !== '0' ? [line] : [] };
}
// 1204 is flat 4 on floor 12, when the sale says floor 12 too.
function numbered(s: string, floor: number) {
  const m = /^(\d{1,2})(\d\d)$/.exec(s);
  return m && +m[1] === floor && +m[2] > 0 ? [String(+m[2])] : [];
}
// floor: as pipeline/sales.py read it, 0 when it could not. levels: the floors of the building. null when the floor stays unknown.
export function named(unit: string, floor: number, levels: number): Named | null {
  const s = unit
    .toUpperCase()
    .replace(/[\s\-.#]/g, '')
    .replace(/^(APT|UNIT)(?=\d)/, '');
  if (floor) {
    const ph = penthouse(s);
    if (ph) return { floor, storeys: 1, lines: ph.lines, top: true };
  }
  const two = twoStorey(s, floor);
  if (two && two.floors[1] <= levels) return { floor: two.floors[0], storeys: 2, lines: two.lines, top: false };
  const one = lettered(s),
    own = floor || (one && one.floors[0] <= levels ? one.floors[0] : 0);
  if (!own) return null;
  return { floor: own, storeys: 1, lines: one ? one.lines : numbered(s, floor), top: false };
}
// In a building with few flats, letters far down the alphabet are not the sixth or the twentieth flat but a side: front and rear, or a
// point of the compass.
const SIDES = { F: 'front', R: 'rear', N: 'north', S: 'south', E: 'east', W: 'west' } as const;
export type Side = (typeof SIDES)[keyof typeof SIDES];
const isSide = (line: string): line is keyof typeof SIDES => line in SIDES;
export const sideOf = (line: string, perFloor: number): Side | undefined =>
  isSide(line) && indexOf(line) >= 2 * perFloor ? SIDES[line] : undefined;
