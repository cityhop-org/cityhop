// What we know about a home, made short enough to read at a glance: for the card and for the label over its roof. Only words, so it can
// be tested without a browser. homes.ts finds the facts, home-card.ts and home-label.ts show this.
import type { Deal, Facts } from './homes.ts';
// why: this is an estimate, and here is why. The card shows it behind a small mark.
export interface Said {
  text: string;
  why?: string;
}
// A price, large, with what it is a price of right below it. The one of a whole zip code always says so.
export interface Price {
  big: string;
  what: string;
  why?: string;
}
export interface Source {
  what: string;
  from: string;
  url?: string;
}
export interface Words {
  title: Said;
  price: Price | null;
  also: string; // one more price, small
  facts: Said[];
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
// "Unit 15A" goes in the middle of a sentence too.
const inside = (unit: string) => unit.replace(/^Unit /, 'unit ');
function ownPrice({ price, month, unit, doubt }: Deal, source: string): Price {
  const note = doubt ? why(doubt, `Source: ${source}`) : undefined;
  if (!price) return { big: 'Sold', what: `${month}, price not clear`, why: note };
  return { big: price, what: `sold ${month}${unit && `, ${inside(unit)}`}`, why: note };
}
// A building with many homes is not sold as one, so the label names the home or says it was the last one.
function ownLine({ price, month, unit, count, doubt }: Deal) {
  const mark = doubt && MARK;
  if (!price) return `Sold ${month}, price not clear`;
  if (/^Unit /.test(unit)) return `${unit} sold ${price}, ${month}${mark}`;
  return `${count > 1 ? 'Last sold' : 'Sold'} ${price}, ${month}${mark}`;
}
function typicalPrice(f: Facts): { price: Price | null; rent: string; home: string } {
  const { value = '', rent = '' } = f.typical ?? {};
  return {
    price: value ? { big: value, what: 'typical home in this zip' } : null,
    home: value && `Typical home in this zip: ${value}`,
    rent: rent && `Typical rent in this zip: ${rent}`,
  };
}
// The rows other than the sale that is shown large: bedrooms, year, tax value, a sale next door.
function rowFacts(rows: Facts['rows']): Said[] {
  return rows.flatMap((r): Said[] => {
    if (r.deal) return r.deal.count > 1 ? [{ text: `${r.deal.count} sold here` }] : [];
    if (r.label === 'Bedrooms') return [{ text: `${r.value} bedroom${r.value === '1' ? '' : 's'}` }];
    if (r.label === 'Year built') return [{ text: `Built ${r.value}` }];
    return [{ text: `${r.label}: ${r.value}`, why: why(r.more, `Source: ${r.source}`) }];
  });
}
// One line for each source, with everything that came from it.
function sourcesOf(f: Facts): Source[] {
  const all: Source[] = [
    { what: 'map', from: MAP },
    { what: 'nearby', from: MAP },
    ...(f.address ? [{ what: 'address', from: f.source }] : []),
    { what: 'kind', from: f.what.source ?? MAP },
    ...f.rows.map((r) => ({ what: r.label.toLowerCase(), from: r.source, url: r.url })),
    ...(f.typical ? [{ what: 'typical prices', from: f.typical.source }] : []),
  ];
  const by = new Map<string, { what: string[]; url?: string }>();
  for (const { what, from, url } of all) {
    const s = by.get(from) ?? { what: [] };
    if (!s.what.includes(what)) s.what.push(what);
    s.url ??= url;
    by.set(from, s);
  }
  return [...by].map(([from, { what, url }]) => ({ from, what: upper(what.join(', ')), url }));
}
function kindOf({ what }: Facts): Said {
  const { word = 'Building', guess, why: reason = 'an estimate', source = MAP } = what;
  return { text: word, why: guess ? why(upper(reason), `Source: ${source}`) : undefined };
}
// Without an address or a street the card is named after what it is, and does not say that twice.
function titleOf(f: Facts, kind: Said, unsure: boolean): Said {
  if (!f.title) return kind;
  return { text: f.address || f.title, why: unsure ? why(f.note, `Source: ${f.source}`) : undefined };
}
function labelLine(f: Facts, deal: Deal | undefined, typical: Price | null, kind: Said) {
  if (deal) return ownLine(deal);
  // Over an office a price of homes would only confuse.
  if (typical && f.what.home) return `Zip typical: ${typical.big}`;
  return f.title ? kind.text : '';
}
export function words(f: Facts): Words {
  const unsure = f.guess || f.match,
    kind = kindOf(f),
    title = titleOf(f, kind, unsure),
    last = f.rows.find((r) => r.deal),
    typical = typicalPrice(f),
    own = last?.deal ? ownPrice(last.deal, last.source) : null,
    facts = rowFacts(f.rows);
  if (f.title) facts.unshift(kind);
  if (f.place) facts.unshift({ text: f.place.text, why: why(f.place.why) });
  if (f.note && !unsure) facts.push({ text: f.note });
  return {
    title,
    price: own ?? typical.price,
    also: own ? typical.home : typical.rent,
    facts,
    sources: sourcesOf(f),
    label: [title.text + (title.why ? MARK : ''), labelLine(f, last?.deal, typical.price, kind)],
  };
}
