// What trips by car need to know of the whole US: where each county is, and how much longer the rush hour makes a trip. One small file for the
// whole site, written by pipeline/commute.py. See docs/tile-format.md.
import { between, fields, isCount, isNumber, isString, list, table, tuple } from './read.ts';
import type { Check, Of } from './read.ts';
const isBox = tuple(isNumber, isNumber, isNumber, isNumber); // west, south, east, north in hundredths of a degree
export type Box = Of<typeof isBox>;
const isParts = fields({
  boxes: table(isBox),
  rush: fields({
    when: isString, // "July to September 2026"
    url: isString,
    // The name, and how many times longer a trip takes in the rush hour on a usual day and on a bad one.
    areas: list(tuple(isString, between(1, 9), between(1, 9))),
    counties: table(isCount), // the position of their area
  }),
});
export type Commute = Of<typeof isParts>;
export const isCommute: Check<Commute> = (x): x is Commute =>
  isParts(x) && Object.values(x.rush.counties).every((n) => n < x.rush.areas.length);
