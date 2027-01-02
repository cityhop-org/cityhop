// Saved homes in words: the rows that compare them, and the whole list as plain text. Only words, so it can be tested without a browser.
// No score and no winner. What is not known says so, because next to another home a gap matters. What is known of none of them has no row.
import type { SavedFacts, SavedHome } from './saved.ts';
import { QUICK, timeTo } from './nearby.ts';
import { wayOf } from './walks.ts';
import type { Walk } from './walks.ts';
import type { Trip } from './drive-words.ts';
import { wordsOf } from './drive-words.ts';
import { isOld } from './home-words.ts';
export const UNKNOWN = 'Unknown',
  SALE = 'Last sale';
// A place that matters to someone, and the trips by car to it, one for each home.
export interface Drives {
  name: string;
  trips: Trip[];
}
// best: the lowest price or the closest of its row. unsure: an estimate or a best match, see the card of that home.
export interface Cell {
  text: string; // '' when it is not known
  more: string;
  unsure: boolean;
  best: boolean;
}
export interface Line {
  label: string;
  best: string; // what it means to be the best here
  first: boolean; // of its group
  cells: Cell[];
}
const cell = (text: string, more = '', unsure = false): Cell => ({ text, more, unsure, best: false });
// "$1.5M" and "$2,100/mo" as numbers. null when it is no price.
export function amount(text: string) {
  const m = /^\$([\d,]*\.?\d+)([KM]?)/.exec(text),
    times: Record<string, number | undefined> = { K: 1e3, M: 1e6 };
  return m ? +m[1].replaceAll(',', '') * (times[m[2]] ?? 1) : null;
}
// Marks the lowest, and every cell that reads the same. Not when one of them is unsure, when only one is known, or when all are alike.
function mark(cells: Cell[], values: (number | null)[]) {
  const known = values.filter((v) => v !== null),
    lowest = cells.at(values.indexOf(Math.min(...known)));
  if (known.length < 2 || cells.some((c) => c.unsure) || !lowest) return cells;
  const same = cells.filter((c) => c.text === lowest.text).length;
  return same === known.length ? cells : cells.map((c) => ({ ...c, best: c.text === lowest.text }));
}
// "$412K, 2026": the year stands below. None is marked as the lowest, since each county counts in its own way.
const dated = (text: string) => {
  const [, much = '', year = ''] = /^(.+), (\d{4})$/.exec(text) ?? [];
  return cell(much, year && isOld(+year) ? `${year}, old number` : year);
};
const sale = ({ sale: s }: SavedFacts) => {
  if (!s) return cell('');
  const when = [s.month, s.unit].filter(Boolean).join(', ');
  return s.price ? cell(s.price, when, s.doubt) : cell('Not clear', `sold ${when}`, true);
};
const NEAR: [kind: string, label: string][] = [...QUICK, ['train', 'Train']];
// As the card said it: metres in a straight line, and the walk when it was known. null: there is none on the map.
function wayTo({ near, walks }: SavedFacts, kind: string): [far: number, walk?: Walk | null] | null {
  if (!near || !Object.hasOwn(near, kind)) return null;
  const w = walks && Object.hasOwn(walks, kind) ? walks[kind] : undefined;
  return [near[kind], w && { seconds: w[0], metres: w[1] }];
}
// … while it is on its way, and nothing where there is no answer: then the line below says why.
const byCar = ({ name, trips }: Drives): Line => ({
  label: `${name}, by car`,
  best: 'quickest',
  first: false,
  cells: mark(
    trips.map((t) => {
      const { big, more } = wordsOf(t);
      return cell(big === '–' ? '' : big, more);
    }),
    trips.map(({ drive }) => drive?.seconds ?? null),
  ),
});
// The same rows in the same order for every home. Each group is a line of its own, and its first row that is left begins it.
export function compare(homes: readonly SavedHome[], drives: readonly Drives[] = []): Line[] {
  const row = (label: string, of: (f: SavedFacts) => Cell): Line => ({
      label,
      best: '',
      first: false,
      cells: homes.map((h) => of(h.facts)),
    }),
    price = (label: string, of: (f: SavedFacts) => Cell): Line => {
      const r = row(label, of);
      return {
        ...r,
        best: 'lowest',
        cells: mark(
          r.cells,
          r.cells.map((c) => amount(c.text)),
        ),
      };
    },
    near = ([kind, label]: [string, string]): Line => {
      const ways = homes.map(({ facts }) => wayTo(facts, kind));
      return {
        label,
        best: 'closest',
        first: false,
        cells: mark(
          ways.map((w) => cell(w ? timeTo(...w) : '')),
          ways.map((w) => w && wayOf(...w)),
        ),
      };
    };
  const groups: Line[][] = [
    [price(SALE, sale), price('Zip typical', (f) => cell(f.typical)), price('Zip rent', (f) => cell(f.rent))],
    [
      row('Type', (f) => cell(f.kind, '', !!f.kind && f.guess)),
      row('Built', (f) => cell(f.built)),
      row('Size', (f) => cell(f.size)),
      row('Bedrooms', (f) => cell(f.beds)),
      row('Bathrooms', (f) => cell(f.baths)),
      row('Lot', (f) => cell(f.lot)),
      row('Value for tax', (f) => dated(f.worth)),
      row('Property tax', (f) => dated(f.tax)),
    ],
    drives.map(byCar),
    NEAR.map(near),
    [
      {
        label: 'County',
        best: '',
        first: false,
        cells: homes.map((h) => cell(h.county, h.facts.zip && `zip ${h.facts.zip}`)),
      },
    ],
  ];
  return groups.flatMap((g) =>
    g.filter(({ cells }) => cells.some((c) => c.text || c.more)).map((line, i) => ({ ...line, first: !i })),
  );
}
// The one line under a home in the list.
export function glance({ sale: s, typical }: SavedFacts) {
  if (s?.price) return `${s.price}${s.doubt ? ' ~' : ''}, sold ${s.month}`;
  if (typical) return `${typical} typical in this zip`;
  return 'Price unknown';
}
export const day = (ms: number) =>
  ms ? new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'an unknown day';
export const nameOf = ({ facts: f }: SavedHome) => f.title || `${f.kind || 'Home'} without an address`;
// For an email or a message. It has the same rows, and no link: that would hold the address.
export function asText(homes: readonly SavedHome[], drives: readonly Drives[] = []) {
  const rows = compare(homes, drives),
    one = (h: SavedHome, i: number) =>
      [
        nameOf(h) + (h.facts.about ? ' (estimated address)' : ''),
        ...rows.map(({ label, cells }) => {
          const { text, more, unsure } = cells[i];
          return `${label}: ${text || UNKNOWN}${more && ` (${more})`}${unsure ? ', not certain' : ''}`;
        }),
        ...(h.note ? [`Note: ${h.note}`] : []),
        `Facts from ${day(h.seen)}`,
      ].join('\n');
  return `Saved homes, from Cityhop. A time with ~ is a guess.${drives.length ? ' Times by car are without traffic.' : ''}\n\n${homes.map(one).join('\n\n')}\n`;
}
