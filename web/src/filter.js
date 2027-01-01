// Which records are shown, and the one colour scale for how long ago a home was sold. No drawing here: the 3D view, the price pins and
// the small map all ask passes(record) and colourOf(month). A new filter, or a field of a new source, is one more line in FILTERS.
// A record is a plain object: {of: 'sold', price in $1000, month: '2026-07', home: 0 house, 1 condo, 2 two to four homes}. A field that its
// source never has is left out, and filters on it then let the record through. null means this one record does not say, and is not let through.
import { ui, onConfig } from './config.js';
export const money = (k) =>
  k >= 1000 ? '$' + (k / 1000).toFixed(k < 10000 ? 2 : 1).replace(/\.?0+$/, '') + 'M' : '$' + k + 'K';
export const months = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
// Newest to oldest: one green that gets darker, in steps people can tell apart, also when colour-blind and on light and dark panels.
// Months before the newest record, colour, colour of text on it.
export const AGES = [
  [1, '#22c795', '#0a0a0a'],
  [3, '#12a583', '#0a0a0a'],
  [6, '#0f8a70', '#0a0a0a'],
  [12, '#136e5e', '#fff'],
  [Infinity, '#1a554c', '#fff'],
];
// The newest sale known here. "Within 3 months" counts back from it and not from today, since some records come out a year late.
let newest = '',
  stamp = 0;
const hear = [];
const told = () => {
  stamp++;
  hear.forEach((f) => f());
};
export const newestSale = () => newest;
export function learn(month) {
  if (month && month.slice(0, 7) > newest) {
    newest = month.slice(0, 7);
    told();
  }
}
export const forgetNewest = () => {
  newest = '';
  told();
};
export const ageOf = (month, from = newest) => (month && from ? Math.max(0, months(month, from)) : 0);
const step = (month, from) => AGES.find(([top]) => ageOf(month, from) < top);
export const colourOf = (month, from) => step(month, from)[1];
export const inkOf = (month, from) => step(month, from)[2];
// read takes the value from a record. A choice is one value, by default the same one; a range is [from, to], null for no limit.
export const FILTERS = [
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
    read: (r) => r.month && ageOf(r.month),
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
const fits = (f, value, want) =>
  f.kind === 'range'
    ? (want[0] === null || value >= want[0]) && (want[1] === null || value <= want[1])
    : f.fits
      ? f.fits(value, want)
      : value === want;
export const active = (chosen = ui.filter) =>
  FILTERS.filter((f) =>
    f.kind === 'range'
      ? Array.isArray(chosen[f.id]) && chosen[f.id].some((v) => v !== null)
      : typeof chosen[f.id] === 'number',
  );
let on = [];
export const passes = (r, list = on, chosen = ui.filter) =>
  list.every((f) => {
    if (f.of !== r.of) return true;
    const v = f.read(r);
    return v === undefined || (v !== null && fits(f, v, chosen[f.id]));
  });
// The filters that can do something here: at least two different values, and for a choice only the options that
// keep some records and leave some out.
export function offered(records) {
  const out = [];
  for (const f of FILTERS) {
    const seen = new Set();
    for (const r of records)
      if (r.of === f.of) {
        const v = f.read(r);
        if (v != null) seen.add(v);
      }
    if (seen.size < 2) continue;
    out.push(
      f.kind === 'choice'
        ? {
            ...f,
            options: f.options.filter(
              ([o]) => [...seen].some((v) => fits(f, v, o)) && [...seen].some((v) => !fits(f, v, o)),
            ),
          }
        : f,
    );
  }
  return out;
}
export const choose = (chosen, id, value) => {
  const next = { ...chosen };
  value === null || (Array.isArray(value) && value.every((v) => v === null)) ? delete next[id] : (next[id] = value);
  return next;
};
// Changes with every new choice, so others know when to work something out again. onFilter tells them at once.
export const version = () => stamp;
export const onFilter = (f) => hear.push(f);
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
const made = new WeakMap();
export function record(sale) {
  let r = made.get(sale);
  if (!r) made.set(sale, (r = { of: 'sold', price: sale[2], month: sale[3], home: sale[4] }));
  return r;
}
export function records(sales, many = 3) {
  const n = new Map(),
    key = (s) => [s[0], s[1], s[2], s[3]].join();
  for (const s of sales) n.set(key(s), (n.get(key(s)) || 0) + 1);
  return sales.map((s) => {
    const r = record(s);
    if (n.get(key(s)) >= many) r.price = null;
    return r;
  });
}
