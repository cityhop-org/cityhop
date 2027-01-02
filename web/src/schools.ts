// The schools closest to a home: one for the youngest, one in the middle and a high school, in the words of the card. Which of them serves
// the home nobody here knows, so none is ever called that.
import type { School, SchoolsFile } from './formats.ts';
// Letters in the marks of a school, see docs/tile-format.md. Those in OTHER are not what someone means by "the nearest school": pupils are
// sent there, or go for a part of the day.
const PRIVATE = 'p',
  CHARTER = 'c',
  ONLINE = 'v', // its position is an office
  OTHER = ['s', 'a', 't'];
const has = (s: School, mark: string) => s[7].includes(mark);
// A level, and the grades that show a school has it. One from kindergarten to 12 has all three.
const LEVELS: [name: string, low: number, high: number][] = [
  ['Elementary', 1, 3],
  ['Middle', 7, 7],
  ['High', 10, 10],
];
const EARLY = ['PK', 'K'],
  grade = (g: string) => (EARLY.includes(g) ? EARLY.indexOf(g) - 1 : Number(g));
function teaches(d: SchoolsFile, s: School, [name, low, high]: (typeof LEVELS)[number]) {
  if (d.levels[s[3]] === name.toLowerCase()) return true;
  const [from, to = from] = s[4].split('-');
  return from !== '' && grade(from) <= high && grade(to) >= low;
}
export interface Close {
  level: string;
  grades: string; // 'K-5'
  name: string;
  x: number;
  y: number;
  far: number; // metres as the crow flies
  county: string;
  facts: string;
  more: string[]; // who runs it, and of which school year all this is
}
const count = (n: number, one: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : one + 's'}`;
const factsOf = (s: School) => {
  const [, , , , , pupils, ratio] = s;
  return [
    has(s, PRIVATE) && 'Private',
    pupils !== null && count(pupils, 'student'),
    ratio !== null && `${Math.round(ratio)} per teacher`,
  ]
    .filter((t) => t)
    .join(' \u00b7 ');
};
// The source puts an article at the end: "Oak School (the)".
const named = (name: string) => name.replace(/^(.+) \(the\)$/i, 'The $1');
// Who runs it. That is not the district a home beside it is in, and the words should not sound like it.
function runBy(d: SchoolsFile, s: School) {
  const by = s[8] === null ? '' : d.districts[s[8]][1].replace(/# (?=\d)/, '#');
  if (has(s, PRIVATE)) return 'Private school';
  const alone = by === s[2];
  if (has(s, CHARTER)) return by && !alone ? `Charter school, run by ${by}` : 'Charter school';
  return by && !alone ? `Run by ${by}` : '';
}
// "Elementary and middle"
const levelOf = (levels: string[]) =>
  levels.length === LEVELS.length ? 'All grades' : levels.join(' and ').replace(/ and ./g, (w) => w.toLowerCase());
// The closest of each level. A private one only where no public one is known. One school that is the closest for two levels is there once.
export function closestSchools(d: SchoolsFile, x: number, y: number): Close[] {
  const usual = d.schools.filter((s) => !has(s, ONLINE) && !OTHER.some((m) => has(s, m))),
    far = (s: School) => Math.hypot(s[0] - x, s[1] - y),
    first = (all: School[]) => all.reduce<School | null>((best, s) => (best && far(best) <= far(s) ? best : s), null);
  const found = new Map<School, string[]>();
  for (const level of LEVELS) {
    const all = usual.filter((s) => teaches(d, s, level)),
      s = first(all.filter((s) => !has(s, PRIVATE))) ?? first(all);
    if (s) found.set(s, [...(found.get(s) ?? []), level[0]]);
  }
  return [...found].map(([s, levels]) => ({
    level: levelOf(levels),
    grades: s[4].replace('-', '\u2013'),
    name: named(s[2]),
    x: s[0],
    y: s[1],
    far: far(s),
    county: s[10] ?? '',
    facts: factsOf(s),
    more: [runBy(d, s), `School year ${has(s, PRIVATE) ? d.years.private : d.years.public}`].filter((t) => t),
  }));
}
// What is said below them.
export const ASK = 'Ask the district which one is yours.',
  ASK_ANY = 'Ask the district which one serves an address.';
