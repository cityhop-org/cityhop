// What we know about a home, made short enough to read at a glance: for the card and for the label over its roof. Only words, so it can
// be tested without a browser. homes.ts finds the facts, home-card.ts and home-label.ts show this.
import type { Deal, Facts, OneSale } from './homes.ts';
import { TAX, WORTH } from './homes.ts';
// why: this is an estimate, and here is why. The card shows it behind a small mark.
export interface Said {
  text: string;
  why?: string;
}
// A number, with what it is above it. colour: of a sale, for how long ago it was.
export interface Price {
  label: string;
  big: string;
  colour?: string;
  why?: string;
}
export interface Source {
  what: string;
  from: string;
  url?: string;
  terms?: [text: string, href: string];
  credit?: string;
}
export interface Words {
  title: Said;
  prices: Price[]; // one or two
  note: string; // that they are not of this home
  facts: Said[]; // a new one only needs its place in factsOf
  more: string[]; // what has no room among the facts, such as the value for tax. A click opens it, see more-part.ts
  sidewalk: string; // of its street: yes or no, and '' where the map does not say
  sales: OneSale[]; // all those in the building, when there is more than one
  sources: Source[];
  label: [title: string, line: string];
}
const MARK = ' ~',
  MAP = 'OpenStreetMap',
  why = (...all: (string | undefined)[]) =>
    all
      .filter(Boolean)
      .map((s) => `${s}.`)
      .join(' ');
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function ownPrice({ price, month, colour, unit, doubt }: Deal, source: string): Price {
  return {
    label: `Sold ${month}${unit && ` \u00b7 ${unit}`}`,
    big: price || 'Price not clear',
    colour,
    why: doubt ? why(doubt, `Source: ${source}`) : undefined,
  };
}
// A building with many homes is not sold as one, so the label names the home or says it was the last one.
function ownLine({ price, month, unit, count, doubt }: Deal) {
  const mark = doubt && MARK;
  if (!price) return `Sold ${month}, price not clear`;
  if (/^Unit /.test(unit)) return `${unit} sold ${price}, ${month}${mark}`;
  return `${count > 1 ? 'Last sold' : 'Sold'} ${price}, ${month}${mark}`;
}
// The sale of this home and what is typical around it, or else only what is typical. Those of a whole zip code always say so.
function pricesOf(f: Facts, own: Price | null): Price[] {
  const { value = '', rent = '' } = f.typical ?? {};
  const all = own
    ? [own, { label: 'Typical here', big: value }]
    : [
        { label: 'Typical home', big: value },
        { label: 'Typical rent', big: rent },
      ];
  return all.filter((p) => p.big);
}
// What is known of the home itself, in the order people ask for it. What is not known is left out. Rooms of several homes together say so.
const all = (v: string, what: string) => v.replace(/^(\S+)/, `$1 ${what}`),
  SHORT: Record<string, (v: string) => string> = {
    'Year built': (v) => `Built ${v}`,
    Bedrooms: (v) => all(v, 'bed'),
    Bathrooms: (v) => all(v, 'bath'),
    Size: (v) => v,
    Lot: (v) => `${v.replace(/acres$/, 'acre')} lot`,
    Stories: (v) => `${v} ${v === '1' ? 'story' : 'stories'}`,
  };
const rowOf = (f: Facts, label: string) => f.rows.find((r) => r.label === label);
const shortOf = (f: Facts, labels: string[]) =>
  labels.flatMap((label) => {
    const row = rowOf(f, label);
    return row ? [SHORT[label](row.value)] : [];
  });
// Two lines have room for so many facts. The stories make place for the lot where "More" can have them.
const hidden = (f: Facts) => ((rowOf(f, WORTH) ?? rowOf(f, TAX)) ? ['Stories'] : []);
function factsOf(f: Facts): Said[] {
  const rest = f.rows.filter((r) => !r.deal && !r.year && !Object.hasOwn(SHORT, r.label)),
    later = hidden(f);
  return [
    ...shortOf(
      f,
      Object.keys(SHORT).filter((label) => !later.includes(label)),
    ).map((text) => ({ text })),
    ...rest.map((r) => ({ text: `${r.label}: ${r.value}`, why: why(r.more, `Source: ${r.source}`) })),
  ];
}
// Money with its year, called what it is: someone could take the value for a price.
// Said in plain words when it is more than three years back.
export const isOld = (year = 0) => new Date().getFullYear() - year > 3;
const aged = (year?: number) => (isOld(year) ? ' Old number.' : '');
function moreOf(f: Facts): string[] {
  const [worth, tax, lot] = [rowOf(f, WORTH), rowOf(f, TAX), rowOf(f, 'Lot')];
  return [
    ...shortOf(f, hidden(f)),
    ...(worth ? [`${WORTH}, ${worth.year}: ${worth.value}.${aged(worth.year)} Not an asking price.`] : []),
    ...(worth?.more ? [worth.more] : []),
    ...(tax ? [`${TAX}, ${tax.year}: ${tax.value}.${aged(tax.year)}`] : []),
    ...((worth ?? tax) && lot?.more ? [`${lot.more}.`] : []),
  ];
}
// Most streets have no word about it on the map. Then the card leaves it out.
const walkable = ({ sidewalk }: Facts) => (sidewalk && sidewalk !== 'not known' ? `Sidewalk: ${sidewalk}` : '');
// One line for each source, with everything that came from it.
function sourcesOf(f: Facts): Source[] {
  const all: Source[] = [
    { what: 'map', from: MAP },
    { what: 'nearby', from: MAP },
    ...(f.address ? [{ what: 'address', from: f.source }] : []),
    { what: 'kind', from: f.what.source ?? MAP },
    ...f.rows.map((r) => ({
      what: r.label.toLowerCase(),
      from: r.source,
      url: r.url,
      terms: r.terms,
      credit: r.credit,
    })),
    ...(walkable(f) ? [{ what: 'sidewalk', from: MAP }] : []),
    ...(f.typical ? [{ what: 'typical prices', from: f.typical.source }] : []),
  ];
  const by = new Map<string, Omit<Source, 'what' | 'from'> & { what: string[] }>();
  for (const { what, from, url, terms, credit } of all) {
    const s = by.get(from) ?? { what: [] };
    if (!s.what.includes(what)) s.what.push(what);
    s.url ??= url;
    if (terms) s.terms ??= terms;
    if (credit) s.credit ??= credit;
    by.set(from, s);
  }
  return [...by].map(([from, { what, ...more }]) => ({ from, what: upper(what.join(', ')), ...more }));
}
function kindOf({ what }: Facts): Said {
  const { word = 'Building', guess, why: reason = 'an estimate', source = MAP } = what;
  return {
    text: word.replace(/^(Condo.*) building$/, '$1'),
    why: guess ? why(upper(reason), `Source: ${source}`) : undefined,
  };
}
// Without an address or a street the card is named after what it is, and does not say that twice.
function titleOf(f: Facts, kind: Said, unsure: boolean): Said {
  if (!f.title) return kind;
  return { text: f.address || f.title, why: unsure ? why(f.note, `Source: ${f.source}`) : undefined };
}
function labelLine(f: Facts, deal: Deal | undefined, kind: Said) {
  if (deal) return ownLine(deal);
  // Over an office a price of homes would only confuse.
  if (f.typical?.value && f.what.home) return `Zip typical: ${f.typical.value}`;
  return f.title ? kind.text : '';
}
export function words(f: Facts): Words {
  const unsure = f.guess || f.match,
    kind = kindOf(f),
    title = titleOf(f, kind, unsure),
    last = f.rows.find((r) => r.deal),
    own = last?.deal ? ownPrice(last.deal, last.source) : null,
    prices = pricesOf(f, own),
    facts = factsOf(f);
  if (f.title) facts.unshift(kind);
  if (f.place) facts.unshift({ text: f.place.text, why: why(f.place.why) });
  if (f.note && !unsure) facts.push({ text: f.note });
  return {
    title,
    prices,
    note: !own && prices.length ? `in this zip, not this ${/house$/i.test(kind.text) ? 'house' : 'building'}` : '',
    facts,
    more: moreOf(f),
    sidewalk: walkable(f),
    sales: f.sales.length > 1 ? f.sales : [],
    sources: sourcesOf(f),
    label: [title.text + (title.why ? MARK : ''), labelLine(f, last?.deal, kind)],
  };
}
