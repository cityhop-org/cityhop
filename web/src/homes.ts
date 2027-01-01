// Which home was clicked, and what we know about it. No drawing here; home-card.ts shows it.
// Buildings of a square are one mesh, so a click is tested against their outlines and heights instead.
import { tiles, where } from './world.ts';
import { S, hgt } from './tile-mesh.ts';
import { inside } from './buildings/footprint.ts';
import { row } from './buildings/townhouse.ts';
import { facing, money, when, alike, MANY } from './sold.ts';
import { parse } from './addresses.ts';
import { area, match } from './sold-homes.ts';
import { dollars } from './prices.ts';
import { homeLinks } from './links.ts';
const OFFICE = 0,
  HOUSE = 1,
  ROW = 2,
  PLACE = 4,
  SHED = 35,
  ROOF = { [HOUSE]: 2, [ROW]: 3 },
  FAR = 1200,
  NEAR = 400,
  STREET = 250,
  MAP = 'OpenStreetMap',
  COUNTY = 'County tax records',
  CITY = 'NYC Open Data, sales of the last year';
// Every building of a square, made when first asked for. A row of townhouses becomes one entry per home.
export function buildings(t) {
  if (!t.entries) return [];
  if (t.picks) return t.picks;
  const { entries: b, taxed: v, outlines } = t,
    list = [];
  b.forEach((e, n) => {
    const add = (P, home) => {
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
        const h = hgt(t, x, y);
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
        year: t.years?.[n] || 0,
        type: e[1] === PLACE ? e[4] : '',
        x0,
        y0,
        x1,
        y1,
        lo,
        top: (lo + hi) / 2 + e[0] / 10,
        at: [t.i * S + (x0 + x1) / 2, t.j * S + (y0 + y1) / 2],
      });
    };
    if (e[1] === ROW) {
      const r = row(e[3]);
      for (let i = 0; i < r.N; i++) {
        const a = -r.L / 2 + i * r.w,
          z = a + r.w;
        add([r.world(a, -r.F), r.world(z, -r.F), r.world(z, r.F), r.world(a, r.F)], i);
      }
    } else if (outlines[n]) add(outlines[n], 0);
  });
  // Tax records go to buildings the way sales do. match() reads a sale, so a record is put in that order: a 1 lets condos share.
  const taxed = match(
    v.map((r) => [r[0], r[1], r[2], '', r[5] > 1 ? 1 : 0, r]),
    list.map((q) => q.P),
    list.map((q) => (q.kind === ROW ? HOUSE : q.kind)),
  );
  for (const [i, l] of taxed) list[i].tax = l[0][5];
  for (const h of t.homes || []) {
    const q = list.find((q) => q.P === h.P);
    if (q) q.sales = h.sales;
  }
  for (const s of t.sold || []) {
    const q = list.find((q) => q.P === s.q.P);
    if (q) q.flats = [...s.floors.values()].flat().sort((a, b) => (a.month < b.month ? 1 : -1));
  }
  return (t.picks = list);
}
const holds = (q, [x, y]) => inside(q.P, x, y);
// home is true, false, or null when the map does not say. A record of a home counts only when it lies in the building itself, since
// one from the street in front may mean the house next door, and an office must never be called a home.
export function whatIs(q) {
  const guess = true;
  if (q.flats) return { home: true, word: 'Building with condo or co-op homes', source: CITY };
  if (q.tax && holds(q, q.tax))
    return {
      home: true,
      word:
        q.tax[5] > 1
          ? `Building with ${q.tax[5]} homes`
          : q.kind === ROW
            ? 'Townhouse'
            : q.kind === HOUSE
              ? 'House'
              : 'Home',
      source: COUNTY,
    };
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
    ? { home: null, word: 'Homes, offices or something else: the map does not say', source: MAP }
    : { home: false };
}
// Where a line from the eye first meets a building, as a share of the way to `to`. Points are [x, y, height] in the square.
export function meets(q, a, d) {
  const top = q.top + (ROOF[q.kind] || 0),
    lo = q.lo - 1;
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
// The building under a click: `from` and `way` are [x, y, height] in metres from the town's origin, way one metre long.
// A hill in between hides it. From the street only what is near can be meant, from the air more.
export function hit(from, way, ground = () => null) {
  let far = Math.min(FAR, STREET + 8 * Math.max(0, from[2] - (ground(from[0], from[1]) ?? from[2]))),
    found = null;
  for (const t of tiles.values()) {
    const a = [from[0] - t.i * S, from[1] - t.j * S, from[2]];
    for (const q of buildings(t)) {
      const s = meets(q, a, way);
      if (s < far) {
        far = s;
        found = q;
      }
    }
  }
  for (let s = 2; found && s < far - 3; s += 3) {
    const h = ground(from[0] + way[0] * s, from[1] + way[1] * s);
    if (h !== null && h > from[2] + way[2] * s + 0.3) return null;
  }
  return found;
}
const away = (q, x, y) => {
  const X = x - q.t.i * S,
    Y = y - q.t.j * S;
  if (inside(q.P, X, Y)) return 0;
  const [u, v] = facing(q.P, X, Y);
  return Math.hypot(u - X, v - Y);
};
const around = (x, y, far) => {
  const out = [];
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
export const homeAt = (x, y, far = 45) => {
  const l = around(x, y, far),
    q = l[0]?.d === 0 && whatIs(l[0].q).home !== false ? l[0].q : l.find(({ q }) => whatIs(q).home)?.q;
  return q || null;
};
export const homeOf = (P) =>
  [...tiles.values()].flatMap((t) => (t.homes || t.sold ? buildings(t) : [])).find((q) => q.P === P) || null;
// The closest known home, those in view before the rest, leaving out the ones already seen.
export const ahead = (q, me) => {
  const x = q.at[0] - me.x,
    y = q.at[1] - me.y;
  return x * Math.sin(me.a || 0) + y * Math.cos(me.a || 0) > Math.hypot(x, y) * 0.8;
};
export function nearest(me, seen = new Set(), far = NEAR) {
  const l = around(me.x, me.y, far).filter(({ q }) => !seen.has(q.id) && whatIs(q).home);
  for (const o of l) if (!ahead(o.q, me)) o.d = o.d * 2 + 30;
  return l.sort((a, b) => a.d - b.d)[0]?.q || (far < FAR ? nearest(me, seen, FAR) : null);
} // out in the country the closest one can be far off
const list = (l) => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0] || '');
// What to say about a price: `list` holds {price, month, unit}, newest first. The same price on many homes in one month may be one
// deal written down for each of them, so it is not given as the price of one.
function sale(list) {
  const [s] = list,
    n = alike(list)(s),
    rest = list.length > 1 ? `${list.length} sold here` : '';
  if (n >= MANY)
    return {
      value: `${when(s.month)}, price not clear`,
      more: `The records give the same ${money(s.price)} for ${n} homes here, so it may be one price for all of them. ${rest}`,
    };
  return {
    value: `${money(s.price)}, ${when(s.month)}`,
    more: [
      s.unit && (/^\w{1,6}$/.test(s.unit) ? 'Unit ' : '') + s.unit,
      n === 2 && 'Another home here has the same price and month, so it may be one price for both',
      rest,
    ]
      .filter(Boolean)
      .join('. '),
  };
}
// The street in front has numbers of the other kind, odd or even: the sale is of a home on the other side.
const across = (number, address) => {
  const a = parse(number || ''),
    b = parse(address || '');
  return !!a && !!b && a.street === b.street && (a.number - b.number) % 2 !== 0;
};
// Everything the card says about a building. `about` brings what is not in the square: {sold, prices, zip, number, asked}, asked being the address someone searched for, each may be missing.
// Unknown things go in `missing` and are never made up. Square feet and the like need only one more row here once we have them.
export function facts(q, { sold, prices, zip = '', number, asked } = {}) {
  const what = whatIs(q),
    rows = [],
    missing = [],
    from = sold?.source || 'Public sale records',
    url = sold?.url;
  const s = q.sales?.[0],
    other = !!s && !holds(q, s) && across(number, s[5]),
    near = (r) => (holds(q, r) ? '' : 'The record lies outside this building, so it may mean the one next door');
  let address = '',
    title = '',
    note = '',
    guess = false,
    source = '';
  if (q.tax?.[6] && (holds(q, q.tax) || !s)) {
    address = q.tax[6];
    source = COUNTY;
    note = near(q.tax);
  } else if (s?.[5] && !other) {
    address = s[5];
    source = from;
    note = near(s);
    const more = new Set(q.sales.map((s) => s[5])).size - 1;
    if (more)
      note = [`${more} more ${more > 1 ? 'addresses' : 'address'} in this building`, note].filter(Boolean).join('. ');
  } else if (asked) {
    address = asked;
    guess = true;
    source = 'US Census';
    note = 'The address you searched. House numbers are right to within a few houses';
  } else if (number) {
    address = number;
    guess = true;
    source = 'US Census';
    note = 'Estimated from the house numbers along the street, so it can be a few doors off';
  }
  if (address) title = (guess ? 'About ' : '') + address;
  else {
    const street = where({ x: q.at[0], y: q.at[1] });
    title = street ? `On or near ${street}` : 'Address not known';
    missing.push('address');
  }
  if (q.flats) rows.push({ label: 'Last sale', ...sale(q.flats), source: CITY });
  else if (s) {
    const own = sale(
      q.sales.map((s) => ({ price: s[2], month: s[3], unit: q.sales.length > 1 || s[5] !== address ? s[5] : '' })),
    );
    rows.push({
      label: other ? 'A sale close by' : 'Last sale',
      ...own,
      more: [own.more, other ? 'That address is next door or across the street' : near(s) === note ? '' : near(s)]
        .filter(Boolean)
        .join('. '),
      guess: other ? 'another home' : near(s) ? 'best match' : '',
      source: from,
      url,
    });
    if (other) missing.push('last sale');
  } else missing.push('last sale');
  if (q.tax?.[2])
    rows.push({
      label: 'Tax value',
      value: money(q.tax[2]),
      more: [
        q.tax[5] > 1 ? 'The middle one of the homes here' : '',
        'Not an asking price',
        near(q.tax) === note ? '' : near(q.tax),
      ]
        .filter(Boolean)
        .join('. '),
      guess: near(q.tax) ? 'best match' : '',
      source: COUNTY,
    });
  else missing.push('tax value');
  if (q.tax?.[4]) rows.push({ label: 'Bedrooms', value: String(q.tax[4]), source: COUNTY });
  if (q.tax?.[3]) rows.push({ label: 'Year built', value: String(q.tax[3]), source: COUNTY });
  else if (q.year)
    rows.push({ label: 'Year built', value: String(q.year), source: 'NYC Open Data, building footprints' });
  const p = prices?.zips?.[zip],
    typical =
      p && (p.value || p.rent)
        ? {
            title: `Typical in zip ${zip}`,
            value: p.value ? dollars(p.value) : '',
            rent: p.rent ? dollars(p.rent) + '/mo' : '',
            source: `Zillow Research, ${prices.month}`,
          }
        : null;
  return {
    title,
    address,
    guess,
    match: !!note && !guess && note.includes('outside'),
    note,
    source,
    what: { ...what, source: what.source === 'sale' ? from : what.source },
    rows,
    missing: missing.length ? list(missing) : '',
    typical,
    links: homeLinks(address, zip, guess),
  };
}
