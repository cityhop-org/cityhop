// Which home was clicked, and what we know about it. No drawing here: home-words.ts makes it short, home-card.ts and home-label.ts show it.
// Buildings of a square are one mesh, so a click is tested against their outlines and heights instead.
import type { PricesFile, Sale, SaleRecord, SoldFile, TaxRecord, ZipPrice } from './formats.ts';
import type { ByHand, Home, Looker, Point, Rect, Tile, Vec3 } from './types.ts';
import { tiles, where } from './world.ts';
import { S, hgt } from './tile-mesh.ts';
import { inside } from './buildings/footprint.ts';
import { row } from './buildings/townhouse.ts';
import { facing, money, when, alike, MANY } from './sold.ts';
import { colourOf, passes, record } from './filter.ts';
import { pieceAt, whereabouts } from './flat-card.ts';
import type { Piece } from './lit-flats.ts';
import type { HomeRecord } from './home-facts.ts';
import { parse } from './addresses.ts';
import { area, match } from './sold-homes.ts';
import { dollars } from './prices.ts';
import { homeLinks } from './links.ts';
import { sidewalkOf } from './home-sidewalk.ts';
const OFFICE = 0,
  HOUSE = 1,
  ROW = 2,
  PLACE = 4,
  SHED = 35,
  ROOF: Record<number, number | undefined> = { [HOUSE]: 2, [ROW]: 3 },
  FAR = 1200,
  NEAR = 400,
  STREET = 250,
  MAP = 'OpenStreetMap',
  COUNTY = 'County tax records',
  CITY = 'NYC Open Data, sales of the last year';
// Gives each building its tax record and its sales.
function addRecords(t: Tile, list: Home[]) {
  // Tax records go to buildings the way sales do. match() reads a sale, so a record is put in that order: a 1 lets condos share.
  const taxed = match(
    (t.taxed ?? []).map((r): [number, number, number, string, number, TaxRecord] => [
      r[0],
      r[1],
      r[2],
      '',
      r[5] > 1 ? 1 : 0,
      r,
    ]),
    list.map((q) => q.P),
    list.map((q) => (q.kind === ROW ? HOUSE : q.kind)),
  );
  for (const [i, l] of taxed) list[i].tax = l[0][5];
  for (const h of t.homes ?? []) {
    const q = list.find((q) => q.P === h.P);
    if (q) q.sales = h.sales;
  }
  for (const s of t.sold ?? []) {
    const q = list.find((q) => q.P === s.q.P);
    if (q) q.flats = [...s.floors.values()].flat().sort((a, b) => (a.month < b.month ? 1 : -1));
  }
  // One inside another is not drawn, see buildings/overlap.ts. With a record of its own it still counts.
  for (const q of list) q.seen ||= !!(q.tax ?? q.sales ?? q.flats);
}
// Every building of a square, made when first asked for. A row of townhouses becomes one entry per home.
export function buildings(t: Tile): Home[] {
  if (!t.entries) return [];
  if (t.picks) return t.picks;
  if (!t.H) return [];
  const { entries: b, outlines = [] } = t,
    land = { H: t.H },
    drawn = t.items && new Set(t.items.flatMap((i) => (t.parts?.also.has(i.n) ? [] : [i.n]))),
    list: Home[] = [];
  b.forEach((e, n) => {
    const add = (P: Point[], home: number) => {
      let x0 = 1e9,
        y0 = 1e9,
        x1 = -1e9,
        y1 = -1e9,
        lo = 1e9,
        hi = -1e9;
      for (const [x, y] of P) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        const h = hgt(land, x, y);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      list.push({
        t,
        n,
        home,
        P,
        id: `${t.i}_${t.j}:${n}:${home}`,
        kind: e[1],
        year: t.years?.[n] ?? 0,
        type: e[1] === PLACE ? e[4] : '',
        x0,
        y0,
        x1,
        y1,
        lo,
        top: (lo + hi) / 2 + e[0] / 10,
        at: [t.i * S + (x0 + x1) / 2, t.j * S + (y0 + y1) / 2],
        seen: !drawn || drawn.has(n),
      });
    };
    if (e[1] === ROW) {
      const r = row(e[3]);
      for (let i = 0; i < r.N; i++) {
        const a = -r.L / 2 + i * r.w,
          z = a + r.w;
        add([r.world(a, -r.F), r.world(z, -r.F), r.world(z, r.F), r.world(a, r.F)], i);
      }
    } else {
      const P = outlines[n];
      if (P) add(P, 0);
    }
  });
  addRecords(t, list);
  return (t.picks = list);
}
const holds = (q: Home, [x, y]: readonly [x: number, y: number, ...rest: unknown[]]) => inside(q.P, x, y);
// home is true, false, or null when the map does not say. A record of a home counts only when it lies in the building itself, since
// one from the street in front may mean the house next door, and an office must never be called a home.
interface What {
  home: boolean | null;
  word?: string;
  source?: string;
  guess?: boolean;
  why?: string;
}
// What the tax records call a building with this many homes.
function taxWord(q: Home, homes: number) {
  if (homes > 1) return `Building with ${homes} homes`;
  if (q.kind === ROW) return 'Townhouse';
  return q.kind === HOUSE ? 'House' : 'Home';
}
export function whatIs(q: Home): What {
  const guess = true;
  if (q.flats) return { home: true, word: 'Condo or co-op building', source: CITY };
  if (q.tax && holds(q, q.tax)) return { home: true, word: taxWord(q, q.tax[5]), source: COUNTY };
  const s = q.sales?.find((s) => holds(q, s));
  if (s)
    return {
      home: true,
      word: ['House', 'Condo building', 'Building with two to four homes'][s[4]] || 'Home',
      source: 'sale',
    };
  if (q.kind === HOUSE)
    return area(q.P) < SHED
      ? { home: false }
      : { home: true, word: 'House', source: MAP, guess, why: 'from its tag or size' };
  if (q.kind === ROW)
    return {
      home: true,
      word: 'Townhouse',
      source: MAP,
      guess,
      why: 'from the shape of the row, as is where each home ends',
    };
  if (q.type === 'flats')
    return { home: true, word: 'Apartment building', source: MAP, guess, why: 'from its tag or shape' };
  return q.kind === OFFICE
    ? {
        home: null,
        word: 'Homes or offices',
        source: MAP,
        guess,
        why: 'the map does not say which, and it may be something else',
      }
    : { home: false };
}
// A building with the one flat in it that was clicked.
export const withFlat = (q: Home, flat: Piece | undefined): Home =>
  flat ? { ...q, flat, id: `${q.t.i}_${q.t.j}:${q.n}:${q.home}:${flat.key}` } : q;
// Where a line from the eye first meets upright walls with a flat top, as metres along it. Points are [x, y, height].
function meetsWalls(q: Rect & { P: Point[] }, lo: number, top: number, a: Vec3, d: Vec3) {
  let best = Infinity;
  for (let k = 0, n = 0, f = Infinity; k < 2; k++) {
    const lows = [q.x0, q.y0][k],
      highs = [q.x1, q.y1][k];
    if (!d[k]) {
      if (a[k] < lows || a[k] > highs) return best;
      continue;
    }
    const u = (lows - a[k]) / d[k],
      v = (highs - a[k]) / d[k];
    n = Math.max(n, Math.min(u, v));
    f = Math.min(f, Math.max(u, v));
    if (n > f) return best;
  }
  if (d[2]) {
    const s = (top - a[2]) / d[2];
    if (s > 0 && inside(q.P, a[0] + d[0] * s, a[1] + d[1] * s)) best = s;
  }
  q.P.forEach(([x, y], i) => {
    const [u, v] = q.P[(i + 1) % q.P.length],
      ex = u - x,
      ey = v - y,
      c = d[0] * ey - d[1] * ex;
    if (!c) return;
    const s = ((x - a[0]) * ey - (y - a[1]) * ex) / c,
      w = ((x - a[0]) * d[1] - (y - a[1]) * d[0]) / c,
      h = a[2] + d[2] * s;
    if (s > 0 && s < best && w >= 0 && w <= 1 && h >= lo && h <= top) best = s;
  });
  return best;
}
// Where it first meets a building. One in parts is met where it is drawn.
export function meets(q: Home, a: Vec3, d: Vec3) {
  const parts = q.t.parts?.of.get(q.n);
  if (!parts) return meetsWalls(q, q.lo - 1, q.top + (ROOF[q.kind] || 0), a, d);
  const from: Vec3 = [a[0] + q.t.i * S, a[1] + q.t.j * S, a[2]];
  return Math.min(
    ...parts.walls.map(({ P, low, top, box: [x0, y0, x1, y1] }) =>
      meetsWalls({ P, x0, y0, x1, y1 }, low ?? q.lo - 1, top, from, d),
    ),
  );
}
// The landmark under a click that is no building, such as a big wheel, and how far away it is.
export function thingAt(from: Vec3, way: Vec3) {
  const best: { far: number; made: ByHand | null } = { far: Infinity, made: null };
  for (const t of tiles.values())
    for (const { walls, made } of t.parts?.things ?? [])
      for (const {
        P,
        low = -1e9,
        top,
        box: [x0, y0, x1, y1],
      } of walls) {
        const far = meetsWalls({ P, x0, y0, x1, y1 }, low, top, from, way);
        if (far < best.far) Object.assign(best, { far, made });
      }
  return best;
}
// The building under a click: `from` and `way` are [x, y, height] in metres from the town's origin, way one metre long.
// A hill in between hides it. From the street only what is near can be meant, from the air more.
export function hit(from: Vec3, way: Vec3, ground: (x: number, y: number) => number | null = () => null): Home | null {
  let far = Math.min(FAR, STREET + 8 * Math.max(0, from[2] - (ground(from[0], from[1]) ?? from[2]))),
    found: Home | null = null;
  for (const t of tiles.values()) {
    const a: Vec3 = [from[0] - t.i * S, from[1] - t.j * S, from[2]];
    for (const q of buildings(t)) {
      const s = meets(q, a, way);
      if (s < far && q.seen) {
        far = s;
        found = q;
      }
    }
  }
  for (let s = 2; found && s < far - 3; s += 3) {
    const h = ground(from[0] + way[0] * s, from[1] + way[1] * s);
    if (h !== null && h > from[2] + way[2] * s + 0.3) return null;
  }
  return (
    found &&
    lit(
      found,
      [0, 1, 2].map((k) => from[k] + way[k] * far),
    )
  );
}
const piecesIn = (q: Home) => q.t.sold?.find((s) => s.q.P === q.P)?.pieces ?? [];
// The same building with the flat that is lit at this spot of its walls, if there is one.
function lit(q: Home, [x, y, z]: number[]): Home {
  if (!q.flats) return q;
  const piece = pieceAt(piecesIn(q), x - q.t.i * S, y - q.t.j * S, z, (p) => p.flats.some((f) => passes(f.record)));
  return piece ? withFlat(q, piece) : q;
}
export const flatNamed = (q: Home, key: string) =>
  withFlat(
    q,
    piecesIn(q).find((p) => p.key === key),
  );
// A building with the flat of that name. Its square may have been built again since, and then its flats light up a little later.
export const sameFlat = (q: Home, flat: Piece | undefined) =>
  withFlat(q, flat && (piecesIn(q).find((p) => p.key === flat.key) ?? flat));
const away = (q: Home, x: number, y: number) => {
  const X = x - q.t.i * S,
    Y = y - q.t.j * S;
  if (inside(q.P, X, Y)) return 0;
  const [u, v] = facing(q.P, X, Y);
  return Math.hypot(u - X, v - Y);
};
const around = (x: number, y: number, far: number) => {
  const out: { q: Home; d: number }[] = [];
  for (const t of tiles.values())
    if (Math.hypot(Math.max(t.i * S - x, 0, x - t.i * S - S), Math.max(t.j * S - y, 0, y - t.j * S - S)) < far + 60)
      for (const q of buildings(t)) {
        if (
          q.x0 + t.i * S - far > x ||
          q.x1 + t.i * S + far < x ||
          q.y0 + t.j * S - far > y ||
          q.y1 + t.j * S + far < y
        )
          continue;
        const d = away(q, x, y);
        if (d <= far) out.push({ q, d });
      }
  return out.sort((a, b) => a.d - b.d);
};
// The home at a spot, for a search result or a link: the building there, else the closest home within a garden's length.
export const homeAt = (x: number, y: number, far = 45): Home | null => {
  const l = around(x, y, far),
    first = l.at(0),
    q = first?.d === 0 && whatIs(first.q).home !== false ? first.q : l.find(({ q }) => whatIs(q).home)?.q;
  return q ?? null;
};
export const homeOf = (P: Point[]) =>
  [...tiles.values()].flatMap((t) => (t.homes || t.sold || t.picks ? buildings(t) : [])).find((q) => q.P === P) || null;
// The closest known home, those in view before the rest, leaving out the ones already seen.
export const ahead = (q: Home, me: Looker) => {
  const x = q.at[0] - me.x,
    y = q.at[1] - me.y;
  return x * Math.sin(me.a || 0) + y * Math.cos(me.a || 0) > Math.hypot(x, y) * 0.8;
};
export function nearest(me: Looker, seen = new Set<string>(), far = NEAR): Home | null {
  const l = around(me.x, me.y, far).filter(({ q }) => !seen.has(q.id) && whatIs(q).home);
  for (const o of l) if (!ahead(o.q, me)) o.d = o.d * 2 + 30;
  return l.sort((a, b) => a.d - b.d).at(0)?.q ?? (far < FAR ? nearest(me, seen, FAR) : null);
} // out in the country the closest one can be far off
// A sale in pieces, for whoever has little room.
export interface Deal {
  price: string; // '' when it is not clear
  month: string;
  colour: string; // for how long ago that was, as in the city
  unit: string;
  count: number; // all sales on record here
  doubt: string; // why the price may not be right
}
// What to say about the price of s, one of `list`, which holds {price, month, unit}, newest first. The same price on many homes in one month may be one
// deal written down for each of them, so it is not given as the price of one.
interface Sold {
  price: number;
  month: string;
  unit?: string;
  record: SaleRecord;
}
function sale(list: Sold[], s = list[0]) {
  const n = alike(list)(s),
    rest = list.length > 1 ? `${list.length} sold here` : '';
  const month = when(s.month),
    colour = colourOf(s.month, s.record.since.newest),
    count = list.length;
  if (n >= MANY) {
    const doubt = `The records give the same ${money(s.price)} for ${n} homes here, so it may be one price for all of them`;
    return {
      value: `${month}, price not clear`,
      more: `${doubt}. ${rest}`,
      deal: { price: '', month, colour, unit: '', count, doubt },
    };
  }
  const price = money(s.price),
    unit = s.unit ? (/^\w{1,6}$/.test(s.unit) ? 'Unit ' : '') + s.unit : '',
    doubt = n === 2 ? 'Another home here has the same price and month, so it may be one price for both' : '';
  return {
    value: `${price}, ${month}`,
    more: [unit, doubt, rest].filter(Boolean).join('. '),
    deal: { price, month, colour, unit, count, doubt },
  };
}
// The street in front has numbers of the other kind, odd or even: the sale is of a home on the other side.
const across = (number = '', address = '') => {
  const a = parse(number),
    b = parse(address);
  return !!a && !!b && a.street === b.street && (a.number - b.number) % 2 !== 0;
};
// Everything the card says about a building. `about` brings what is not in the square: {sold, prices, zip, number, asked}, asked being the address someone searched for, each may be missing.
// What is not known is left out and never made up. A new fact needs one more row here and its place in home-words.ts.
interface Known {
  sold?: SoldFile;
  prices?: Pick<PricesFile, 'zips' | 'month'> | null;
  zip?: string;
  number?: string;
  asked?: string;
  by?: string; // who published the exact place of the asked address
  record?: HomeRecord | null; // what the tax office wrote down, see home-facts.ts
}
interface Row {
  label: string;
  value: string;
  more?: string;
  guess?: string;
  source: string;
  url?: string;
  terms?: [text: string, href: string]; // of the source
  credit?: string; // the exact words it asks for
  deal?: Deal; // of a sale in this very building
  year?: number; // that money is of
}
// The last sale of this building, or else of the one next door.
function lastSale(q: Home, number: string | undefined) {
  const s = q.sales?.at(0);
  return { s, other: !!s && !holds(q, s) && across(number, s[5]) };
}
const NEXT_DOOR = 'another home';
const unsure = (q: Home, r: Sale | TaxRecord) =>
  holds(q, r) ? '' : 'The record lies outside this building, so it may mean the one next door';
const sentences = (...all: (string | false)[]) => all.filter(Boolean).join('. ');
// The address someone looked up. by: who published its exact place. Without one it was worked out from a range.
const searched = (address: string, by = '') => ({
  address,
  guess: !by,
  source: by || 'US Census',
  note: by ? 'The address you searched' : 'The address you searched. House numbers are right to within a few houses',
});
// The address of a building, where it is from and how sure that is: from the tax office, or else from what the map has.
// "2026-11-12" to "Nov 12, 2026". A year stays one.
const dayOf = (date: string) =>
  /^\d{4}-\d\d-\d\d$/.test(date)
    ? new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : date;
const office = ({ source: { name, date } }: HomeRecord) =>
  [`${name}, tax records`, dayOf(date)].filter(Boolean).join(', ');
// That of the record counts where the land around the home is known, or where its number is the one we had already.
const agrees = (a = '', b = '') => {
  const x = parse(a),
    y = parse(b);
  return !!x && !!y && x.number === y.number && x.street === y.street;
};
function recordedAddress({ number, asked, record }: Known) {
  if (!record?.address) return null;
  const sure = record.sure || agrees(asked, record.address) || agrees(number, record.address);
  return sure ? { address: record.address, guess: false, source: office(record), note: '' } : null;
}
function mapAddress(q: Home, from: string, { number, asked, by }: Known) {
  const last = lastSale(q, number),
    s = last.other ? undefined : last.s;
  if (q.tax?.[6] && (holds(q, q.tax) || !q.sales?.length))
    return { address: q.tax[6], guess: false, source: COUNTY, note: unsure(q, q.tax) };
  if (s?.[5]) {
    const more = new Set((q.sales ?? []).map((s) => s[5])).size - 1;
    return {
      address: s[5],
      guess: false,
      source: from,
      note: sentences(more > 0 && `${more} more ${more > 1 ? 'addresses' : 'address'} in this building`, unsure(q, s)),
    };
  }
  if (asked) return searched(asked, by);
  if (number)
    return {
      address: number,
      guess: true,
      source: 'US Census',
      note: 'Estimated from the house numbers along the street, so it can be a few doors off',
    };
  return { address: '', guess: false, source: '', note: '' };
}
// The last sale. other: it is of a home next door. note: what was said already.
function saleRow(q: Home, s: Sale, sales: Sale[], other: boolean, address: string, note: string): Omit<Row, 'source'> {
  const doubt = unsure(q, s),
    own = sale(
      sales.map((s) => ({
        price: s[2],
        month: s[3],
        record: record(s),
        unit: sales.length > 1 || !(s[5] === address || agrees(s[5], address)) ? s[5] : '',
      })),
    );
  if (other)
    return {
      label: 'A sale close by',
      ...own,
      more: sentences(own.more, 'That address is next door or across the street'),
      guess: NEXT_DOOR,
      deal: undefined,
    };
  return {
    label: 'Last sale',
    ...own,
    deal: { ...own.deal, doubt: own.deal.doubt || doubt },
    more: sentences(own.more, doubt !== note && doubt),
    guess: doubt && 'best match',
  };
}
function taxRow(q: Home, tax: TaxRecord, note: string): Row {
  const doubt = unsure(q, tax);
  return {
    label: 'Tax value',
    value: money(tax[2]),
    more: sentences(tax[5] > 1 && 'The middle one of the homes here', 'Not an asking price', doubt !== note && doubt),
    guess: doubt && 'best match',
    source: COUNTY,
  };
}
function typicalIn(zip: string, prices: Known['prices']) {
  const zips: Record<string, ZipPrice | undefined> = prices?.zips ?? {},
    p = zips[zip];
  if (!prices || !p || !(p.value || p.rent)) return null;
  return {
    title: `Typical in zip ${zip}`,
    value: p.value ? dollars(p.value) : '',
    rent: p.rent ? dollars(p.rent) + '/mo' : '',
    source: `Zillow Research, ${prices.month}`,
  };
}
// Half an acre and more in acres, as people say it.
export const WORTH = 'Value for property tax',
  TAX = 'Property tax';
const MEASURED = 'The size of the lot is measured on the map of the county';
function landOf(feet: number) {
  if (feet < 21780) return `${feet.toLocaleString('en-US')} sq ft`;
  const acres = +(feet / 43560).toFixed(feet < 435600 ? 1 : 0);
  return `${acres.toLocaleString('en-US')} ${acres === 1 ? 'acre' : 'acres'}`;
}
// What the tax office wrote down. Of a building with several homes the rooms and the size are those of all together.
function recordRows(r: HomeRecord): Row[] {
  const all = r.homes > 1 ? ' in all' : '',
    from = {
      source: office(r),
      url: r.source.url,
      terms: [r.source.licence === 'Own terms' ? 'its own' : r.source.licence, r.source.licence_url] satisfies [
        string,
        string,
      ],
      credit: r.source.credit,
    },
    rows: [label: string, value: number, text: string][] = [
      ['Year built', r.year, String(r.year)],
      ['Bedrooms', r.beds, `${r.beds}${all}`],
      ['Bathrooms', r.baths, `${r.baths}${all}`],
      ['Size', r.area, `${r.area.toLocaleString('en-US')} sq ft${all}`],
      ['Stories', r.stories, String(r.stories)],
      ['Lot', r.lot, landOf(r.lot)],
    ],
    { worth, tax } = r;
  return [
    ...rows.flatMap(([label, known, value]) =>
      known ? [{ label, value, ...(label === 'Lot' && r.measured && { more: MEASURED }), ...from }] : [],
    ),
    ...(worth
      ? [{ label: WORTH, value: money(Math.round(worth.dollars / 1000)), year: worth.year, more: r.note, ...from }]
      : []),
    ...(tax ? [{ label: TAX, value: `$${tax.dollars.toLocaleString('en-US')}`, year: tax.year, ...from }] : []),
  ];
}
// Bedrooms and the year it was built, as far as they are known.
function ageRows(q: Home, record: Known['record']) {
  if (record) return recordRows(record);
  const rows: Row[] = [];
  if (q.tax?.[4]) rows.push({ label: 'Bedrooms', value: String(q.tax[4]), source: COUNTY });
  if (q.tax?.[3]) rows.push({ label: 'Year built', value: String(q.tax[3]), source: COUNTY });
  else if (q.year)
    rows.push({ label: 'Year built', value: String(q.year), source: 'NYC Open Data, building footprints' });
  return rows;
}
function soldRow(q: Home, { sold, number }: Known, from: string, address: string, note: string): Row | null {
  if (q.flats) {
    const one = q.flat?.flats.find((f) => passes(f.record)) ?? q.flat?.flats[0];
    return { label: 'Last sale', ...sale(q.flats, one), source: CITY };
  }
  const { s, other } = lastSale(q, number);
  return s ? { ...saleRow(q, s, q.sales ?? [], other, address, note), source: from, url: sold?.url } : null;
}
// Every sale on record in this building, newest first.
export interface OneSale {
  name: string; // the unit, or the address
  price: string;
  month: string;
  colour: string;
}
const allSales = (q: Home): OneSale[] =>
  (
    q.flats ??
    (q.sales ?? []).filter((s) => holds(q, s)).map((s) => ({ unit: s[5], price: s[2], month: s[3], record: record(s) }))
  ).map(({ unit, price, month, record }) => ({
    name: unit,
    price: money(price),
    month: when(month),
    colour: colourOf(month, record.since.newest),
  }));
function streetOf(q: Home) {
  const street = where({ x: q.at[0], y: q.at[1] });
  return street && `On or near ${street}`;
}
// A tax office that wrote down a home here knows better than the map. Flats that were sold say more still.
const kindOf = (q: Home, record: Known['record']): What =>
  record && !q.flats ? { home: true, word: taxWord(q, record.homes), source: office(record) } : whatIs(q);
export type Facts = ReturnType<typeof facts>;
export function facts(q: Home, known: Known = {}) {
  const zip = known.zip ?? '',
    from = known.sold?.source || 'Public sale records',
    what = kindOf(q, known.record),
    { address, guess, source, note } = recordedAddress(known) ?? mapAddress(q, from, known),
    last = soldRow(q, known, from, address, note),
    tax = q.tax?.[2] && !known.record?.worth ? taxRow(q, q.tax, note) : null;
  return {
    title: address ? (guess ? 'About ' : '') + address : streetOf(q),
    address,
    guess,
    match: !guess && note.includes('outside'),
    note,
    source,
    what: { ...what, source: what.source === 'sale' ? from : what.source },
    place: q.flat ? whereabouts(q.flat) : null, // of the flat that was clicked
    rows: [last, tax, ...ageRows(q, known.record)].filter((r) => r !== null),
    sidewalk: sidewalkOf(q, tiles.values()),
    sales: allSales(q),
    typical: typicalIn(zip, known.prices),
    links: homeLinks(address, zip, guess),
  };
}
