// origins.json.gz: where the height and the type of each building come from, and which trees are real. pipeline/origins.py writes it, and
// docs/tile-format.md describes it. Only the X-ray view needs it, so its check and its loader stand apart from formats.ts and files.ts.
import { fields, isCount, isNumber, isString, mendFields, mending, sift, table, tuple } from './read.ts';
import type { Check } from './read.ts';
import { placeOf } from './files.ts';
import { gz } from './net.ts';
import { county, DATA, town } from './town.ts';
// How a letter says it: A plus four times the height plus the type.
export const HEIGHT = { unknown: 0, map: 1, city: 2, laser: 3, floors: 4, rule: 5 } as const,
  TYPE = { unknown: 0, map: 1, rule: 2, added: 3 } as const;
// letters: one for each building. real: how many trees at the start of the square's list are on the map or on the city's list.
export type Origins = [letters: string, real: number, print: number];
export interface OriginsFile {
  trees: [real: string, rest: string];
  squares: Record<string, Origins | undefined>;
}
const isLetters = (x: unknown): x is string => isString(x) && /^[A-X]*$/.test(x),
  isOrigins: Check<Origins> = tuple(isLetters, isCount, isNumber);
export const isOriginsFile: Check<OriginsFile> = mending(
  fields({ trees: tuple(isString, isString), squares: table(isOrigins) }),
  mendFields({ squares: sift(isOrigins) }),
);
export const heightIn = (o: Origins, n: number) => (o[0].charCodeAt(n) - 65) >> 2,
  typeIn = (o: Origins, n: number) => (o[0].charCodeAt(n) - 65) & 3;
let asked: Promise<OriginsFile | null> | null = null;
// Of the place this page was opened with. null where nobody made the file yet: then all stays unknown. Asked again after a failure.
export const origins = (): Promise<OriginsFile | null> =>
  (asked ??= (async () => {
    if (!county && town === 'local') return null;
    const u = county ? (await placeOf(county))('origins', 'origins.json.gz') : `${DATA}origins.json.gz`;
    return u ? gz(u, isOriginsFile) : null;
  })().catch((e: unknown) => {
    if (!(e instanceof Error && / 404$/.test(e.message))) asked = null;
    return null;
  }));
