// Which records are shown, and the one colour scale for how long ago a home was sold. No drawing here: the 3D view, the price pins and
// the small map all ask passes(record) and colourOf(month). A new filter, or a field of a new source, is one more line in FILTERS.
// A record is a plain object: {of: 'sold', price in $1000, month: '2026-07', home: 0 house, 1 condo, 2 two to four homes}. A field that its
// source never has is left out, and filters on it then let the record through. null means this one record does not say, and is not let through.
import { ui, onConfig } from './config.ts';
import type { Chosen } from './config.ts';
import type { Sale, SaleRecord } from './formats.ts';
export const money = (k: number) =>
  k >= 1000 ? '$' + (k / 1000).toFixed(k < 10000 ? 2 : 1).replace(/\.?0+$/, '') + 'M' : `$${k}K`;
export const months = (a: string, b: string) =>
  (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
// Newest to oldest: the green of Cityhop at its brightest, which loses light and colour until it is a quiet grey. So a sale of last month
// stands out and old ones step back. Each step is darker than the one before, which people who are colour-blind can tell apart too. Other
// colours are taken: food, coffee, shops and schools on the map, and yellow for the chosen home.
// Months before the newest record, colour, colour of text on it.
export const AGES: [months: number, colour: string, ink: string][] = [
  [1, '#74f7b8', '#0a0a0a'],
  [3, '#35c795', '#0a0a0a'],
  [6, '#2b9a82', '#0a0a0a'],
  [12, '#466f73', '#fff'],
  [Infinity, '#4b5660', '#fff'],
];
// The newest sale known here. "Within 3 months" counts back from it and not from today, since some records come out a year late.
let newest = '',
  stamp = 0;
const hear: (() => void)[] = [];
const told = () => {
  stamp++;
  for (const f of hear) f();
};
export const newestSale = () => newest;
export function learn(month: string) {
  if (month && month.slice(0, 7) > newest) {
    newest = month.slice(0, 7);
    told();
  }
}
export const forgetNewest = () => {
  newest = '';
  told();
};
export const ageOf = (month: string | null | undefined, from = newest) =>
  month && from ? Math.max(0, months(month, from)) : 0;
const step = (month: string | null | undefined, from?: string) =>
  AGES.find(([top]) => ageOf(month, from) < top) ?? AGES[AGES.length - 1];
export const colourOf = (month: string | null | undefined, from?: string) => step(month, from)[1];
export const inkOf = (month: string | null | undefined, from?: string) => step(month, from)[2];
// read takes the value from a record. A choice is one value, by default the same one; a range is [from, to], null for no limit.
interface Base {
  id: string;
  label: string;
  of: string;
  read: (r: SaleRecord) => number | null | undefined;
}
export interface Choice extends Base {
  kind: 'choice';
  options: [value: number, label: string][];
  fits?: (value: number, want: number) => boolean;
}
export interface Range extends Base {
  kind: 'range';
  steps: number[];
  show: (v: number) => string;
}
export type Filter = Choice | Range;
export const FILTERS: Filter[] = [
  {
    id: 'within',
    label: 'Sold within',
    of: 'sold',
    kind: 'choice',
    options: [
      [1, '1 month'],
      [3, '3 months'],
      [6, '6 months'],
      [12, '12 months'],
    ],
    read: (r) => (r.month == null ? r.month : ageOf(r.month)),
    fits: (age, most) => age < most,
  },
  {
    id: 'price',
    label: 'Price',
    of: 'sold',
    kind: 'range',
    steps: [250, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000],
    show: money,
    read: (r) => r.price,
  },
  {
    id: 'home',
    label: 'Kind of home',
    of: 'sold',
    kind: 'choice',
    options: [
      [0, 'House'],
      [1, 'Condo'],
      [2, '2 to 4 homes'],
    ],
    read: (r) => r.home,
  },
];
const inChoice = (f: Choice, value: number, want: number) => (f.fits ? f.fits(value, want) : value === want);
const fits = (f: Filter, value: number, want: Chosen[string]) => {
  if (f.kind === 'range')
    return Array.isArray(want) && (want[0] === null || value >= want[0]) && (want[1] === null || value <= want[1]);
  return !Array.isArray(want) && inChoice(f, value, want);
};
export const active = (chosen = ui.filter) =>
  FILTERS.filter((f) => {
    const want = Object.hasOwn(chosen, f.id) ? chosen[f.id] : undefined;
    return f.kind === 'range' ? Array.isArray(want) && want.some((v) => v !== null) : typeof want === 'number';
  });
let on: Filter[] = [];
export const passes = (r: SaleRecord, list = on, chosen = ui.filter) =>
  list.every((f) => {
    if (f.of !== r.of) return true;
    const v = f.read(r);
    return v === undefined || (v !== null && fits(f, v, chosen[f.id]));
  });
// The filters that can do something here: at least two different values, and for a choice only the options that
// keep some records and leave some out.
export function offered(records: SaleRecord[]) {
  const out: Filter[] = [];
  for (const f of FILTERS) {
    const seen = new Set<number>();
    for (const r of records)
      if (r.of === f.of) {
        const v = f.read(r);
        if (v != null) seen.add(v);
      }
    if (seen.size < 2) continue;
    const all = [...seen];
    out.push(
      f.kind === 'choice'
        ? {
            ...f,
            options: f.options.filter(
              ([o]) => all.some((v) => inChoice(f, v, o)) && !all.every((v) => inChoice(f, v, o)),
            ),
          }
        : f,
    );
  }
  return out;
}
export const choose = (chosen: Chosen, id: string, value: Chosen[string] | null): Chosen => {
  const next = Object.fromEntries(Object.entries(chosen).filter(([k]) => k !== id));
  if (value !== null && !(Array.isArray(value) && value.every((v) => v === null))) next[id] = value;
  return next;
};
// Changes with every new choice, so others know when to work something out again. onFilter tells them at once.
export const version = () => stamp;
export const onFilter = (f: () => void) => hear.push(f);
let last = '{}';
onConfig((u) => {
  const now = JSON.stringify(u.filter);
  if (now === last) return;
  last = now;
  on = active(u.filter);
  told();
});
// Sales as they come from a county file, [x, y, price, month, kind, address], as records. The same price and month three times or more at one
// address may be one deal written down for each home, so the price of each is not known.
const made = new WeakMap<Sale, SaleRecord>();
export function record(sale: Sale): SaleRecord {
  let r = made.get(sale);
  if (!r) made.set(sale, (r = { of: 'sold', price: sale[2], month: sale[3], home: sale[4] }));
  return r;
}
export function records(sales: Sale[], many = 3) {
  const n = new Map<string, number>(),
    key = (s: Sale) => [s[0], s[1], s[2], s[3]].join();
  for (const s of sales) n.set(key(s), (n.get(key(s)) ?? 0) + 1);
  return sales.map((s) => {
    const r = record(s);
    if ((n.get(key(s)) ?? 0) >= many) r.price = null;
    return r;
  });
}
