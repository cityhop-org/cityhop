// The search box and its list. Type, then click a result or press Enter to go there. The list of homes and places is
// only downloaded when someone first uses the box, so it never slows the start.
import type { IndexFile, PointsSource, UsPlaces } from './formats.ts';
import { isPlaces, isUsPlaces } from './formats.ts';
import type * as Names from './names.ts';
import { isString, parsed } from './read.ts';
import type { Found } from './search.ts';
import type { Spot } from './types.ts';
import { gz } from './net.ts';
import { DATA, FIRST, TOWNS, town } from './town.ts';
import { counties, now, onEnter } from './county.ts';
import { exactOf, findable, numbers, numbersOf, streetPiece, namePiece } from './files.ts';
import type { ExactPiece } from './files.ts';
import { addressIndex, exactFirst, exactHits, parse, pieceKey, streetKey, fit } from './addresses.ts';
import { cityMatches, landing, zipPoint, link, nationwide } from './cities.ts';
import { certainty, fullAddress } from './full-address.ts';
import { searchIndex, withoutNumber } from './search.ts';
import { hopTo } from './hop.ts';
import { say } from './share.ts';
// Places in the city you are in are a ride, all others a link. The list measures Manhattan from the built-in New York, so in Manhattan's
// county map, which counts from another point, those stay links too.
export function own(places: Found[], home: string, county: string | null) {
  for (const p of places) {
    if (p.county === home) p.here = true;
    if (p.here && county !== '36061') delete p.href;
    else delete p.point;
  }
}
const KEY = 'city-ride-recent',
  MAX = 8;
const PLACE =
  'M12 21s7-6.500 7-12a7 7 0 0 0-14 0c0 5.500 7 12 7 12zM12 11.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z';
const ICON: Record<string, string | undefined> = {
  address: 'M4 11l8-7 8 7v10H4zM10 21v-6h4v6',
  street: 'M9 3L5 21M15 3l4 18M12 4v3M12 11v3M12 18v3',
  school: 'M2 9l10-5 10 5-10 5zM6 12v5l6 3 6-3v-5',
  place: PLACE,
  area: 'M4 4h16v16H4zM4 12h16M12 4v16',
  city: 'M4 21V9h6v12M10 21V3h6v18M16 21v-9h4v9M3 21h18',
  recent: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
};
// Split "12 Main Street Smallville, GA 30000" into the part people look for and the rest.
export function describe(name: string, streets: Record<string, Spot>) {
  const m =
    /^(\d+\S*\s.+?)\s+((?:[A-Z][a-z]+ (?:Springs|Corners|Hills|Park|Point)|[A-Z][A-Za-z]+),\s*G[Aa](?:\s+\d{5})?)$/.exec(
      name,
    );
  if (m) return { kind: 'address', title: m[1], sub: m[2].replace(/, ga/i, ', GA') };
  if (/^\d+\s/.test(name)) return { kind: 'address', title: name, sub: 'Home' };
  if (name in streets) return { kind: 'street', title: name, sub: 'Street' };
  if (/\b(school|academy|elementary|middle|high)\b/i.test(name)) return { kind: 'school', title: name, sub: 'School' };
  return { kind: 'place', title: name, sub: 'Place' };
}
export function away(m: number, mi = true) {
  if (!mi) return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
  return m < 160 ? `${Math.round((m * 3.281) / 10) * 10} ft` : `${(m / 1609).toFixed(1)} mi`;
}
const recents = (): string[] => {
  try {
    const r = parsed(localStorage.getItem(KEY));
    return Array.isArray(r) ? r.filter(isString).slice(0, 5) : [];
  } catch {
    return [];
  }
};
const remember = (n: string) => {
  try {
    localStorage.setItem(KEY, JSON.stringify([n, ...recents().filter((x) => x !== n)].slice(0, 5)));
  } catch {
    // storage may be full or switched off: then nothing is remembered
  }
};
// The streets here that were meant by an address, for when its number is not known: {name: point} to rows.
export function streetsFor(q: string, streets: Record<string, Spot>): Found[] {
  const a = parse(q);
  return a
    ? Object.keys(streets)
        .map((name) => ({ name, good: fit(a.street, streetKey(name)) }))
        .filter((r) => r.good)
        .sort((x, y) => y.good - x.good)
        .slice(0, 2)
        .map(({ name }) => ({
          name,
          title: name,
          sub: `Street here. Number ${a.number} is not on record`,
          kind: 'street',
          point: streets[name],
          without: a.number,
        }))
    : [];
}
// One list of rows: what is here before what is far away, but with room for some of that. What is only similar comes last.
function inOrder(first: Found[], near: Found[], far: Found[]) {
  if (near.at(0)?.similar && far.length) return [...first, ...far.slice(0, MAX - 2), ...near.slice(0, 2)].slice(0, MAX);
  const most = Math.max(1, MAX - first.length - Math.min(4, far.length));
  return [...first, ...near.slice(0, most), ...far].slice(0, MAX);
}
// special(query) gives extra rows such as a zip code or coordinates: {name, title, sub, kind, go}. go(point) moves the rider.
interface Box {
  streets: Record<string, Spot>;
  extra: Record<string, Spot>;
  me: { x: number; y: number };
  special: (query: string) => Found[];
  // Returns what went wrong, if anything. from: who published the point, when it is the exact one of a house.
  go: (point: Spot, home?: string, from?: PointsSource) => string | undefined;
  metric: () => boolean;
}
// What is known about a question that was looked up elsewhere. busy: not yet.
interface Answer {
  busy: boolean;
  found?: Found;
  missing?: Found[];
  street?: boolean; // whether the street is known
  done?: Promise<void>;
}
interface Guess {
  busy: boolean;
  rows?: Found[];
  more?: boolean;
}
interface Wide extends Partial<Names.Everywhere> {
  busy: boolean;
  done?: Promise<void>;
}
// The county whose lists are at hand: New York's own map has those of Manhattan.
const homeNow = () => now.county ?? (town === 'nyc' ? '36061' : '');
// A spot in a county's own metres, in those of this page.
const inOurs = (code: string, p: Spot) => (code !== town && now.beyond ? now.beyond.move.spot(code, p) : p);
// The same for a list of exact house numbers.
const here = (code: string, p: ExactPiece): ExactPiece => ({
  ...p,
  streets: p.streets.map((s) => ({
    ...s,
    spots: s.spots.map(([n, x, y]): [number: number, x: number, y: number] => {
      const [a, b] = inOurs(code, [x, y]);
      return [n, a, b];
    }),
  })),
});
// Where a link to a spot leads when the county it is in is here too: then it is a ride, and no other page. null for any other link.
export function rideTo(href: string): Spot | null {
  const q = new URLSearchParams(href.split('?')[1] ?? ''),
    id = q.get('town') ?? FIRST,
    code = Object.hasOwn(TOWNS, id) && !TOWNS[id].county ? '' : id,
    at = landing(href.slice(Math.max(0, href.indexOf('?'))));
  return at && now.beyond && counties().includes(code) ? inOurs(code || town, at) : null;
}
export function searchBox(form: HTMLFormElement, { streets, extra, me, special, go, metric }: Box) {
  const input = form.querySelector('input'),
    list = document.createElement('div');
  if (!input) return;
  list.id = 'results';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Matching places');
  list.hidden = true;
  form.append(list);
  for (const [k, v] of Object.entries({
    role: 'combobox',
    'aria-controls': 'results',
    'aria-expanded': 'false',
    'aria-autocomplete': 'list',
  }))
    input.setAttribute(k, v);
  let find: ReturnType<typeof searchIndex> | null = null,
    all: Record<string, Spot | undefined> = {},
    loading: Promise<void> | null = null,
    rows: Found[] = [],
    at = -1,
    picked = false; // with the arrow keys
  let us: UsPlaces = {},
    house: ReturnType<typeof addressIndex> | null = null,
    asking: Promise<void> | null = null;
  // Exact numbers of the streets that start like the one being typed, where the county has them. Asked for with the first letters.
  const exact = new Map<string, { piece: ExactPiece | null; done: Promise<void> }>();
  const exactly = (code: string, street: string) => {
    const key = pieceKey(street),
      known = exact.get(key);
    if (known) return known;
    const e: { piece: ExactPiece | null; done: Promise<void> } = {
      piece: null,
      done: exactOf(code, street).then((p) => {
        e.piece = p && here(code, p);
        if (!p) exact.delete(key); // after a failure the next letter asks again
        if (p && document.activeElement === input && input.value.trim()) draw(true);
      }),
    };
    exact.set(key, e);
    return e;
  };
  const houses = (q: string): Found[] => {
    const typed = parse(q);
    if (!now.county || !typed) return [];
    const points = exactly(now.county, typed.street).piece;
    asking ??= numbers().then((s) => {
      house = addressIndex(s);
      if (document.activeElement === input && input.value.trim()) draw(true);
    });
    const hits = exactFirst(
      exactHits(points?.streets ?? [], q, me),
      house?.(q, me) ?? [],
      (zip) => !typed.zip || zip === typed.zip,
    );
    return hits.map((h) => ({
      name: h.title + (h.twin ?? ''),
      title: h.title,
      sub: h.zip ? 'Zip ' + h.zip : 'Address',
      kind: 'address',
      fit: h.fit,
      point: h.point,
      go: () => go(h.point, h.title, h.exact ? points?.source : undefined),
      ...certainty(h, points?.source),
    }));
  };
  // A full address in another county: looked up once typing pauses. What was found, or that nothing was, is kept for each question.
  const asked = new Map<string, Answer>();
  let pause: ReturnType<typeof setTimeout> | undefined;
  const look = (q: string): Promise<void> | undefined => {
    const known = asked.get(q);
    if (known) return known.done;
    const e: Answer = { busy: true };
    asked.set(q, e);
    return (e.done = import('./anywhere.ts')
      .then((m) => m.lookFor(q, us, numbersOf, (s) => streetPiece(us.streets ?? '', s), exactOf))
      .then((r) => {
        Object.assign(e, r);
        e.busy = false;
      })
      .catch(() => asked.delete(q))
      .then(() => {
        if (document.activeElement === input && input.value.trim() === q) draw(true);
      }));
  };
  const afar = (q: string): Answer | null => {
    if (!fullAddress(q, us)) return null;
    const known = asked.get(q);
    if (known) return known;
    clearTimeout(pause);
    pause = setTimeout(() => {
      if (input.value.trim() === q) void look(q);
    }, 350);
    return { busy: true };
  };
  // A house number and part of a street: the same street names across the US, once typing pauses.
  const guesses = new Map<string, Guess>();
  let rest: ReturnType<typeof setTimeout> | undefined;
  const guess = (q: string): Guess | null => {
    const mark = us.streets;
    if (!mark || !parse(q) || fullAddress(q, us)) return null;
    const known = guesses.get(q);
    if (known) return known;
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (input.value.trim() !== q || guesses.has(q)) return;
      const e: Guess = { busy: true };
      guesses.set(q, e);
      void import('./streets.ts')
        .then((m) => m.suggest(q, us, (s) => streetPiece(mark, s), homeNow()))
        .then((r) => {
          Object.assign(e, r);
          e.busy = false;
        })
        .catch(() => guesses.delete(q))
        .then(() => {
          if (document.activeElement === input && input.value.trim() === q) draw(true);
        });
    }, 250);
    return { busy: true };
  };
  // Places, streets and states anywhere in the US, see names.ts: asked once typing pauses, and kept for each question.
  let names: typeof Names | null = null,
    later: ReturnType<typeof setTimeout> | undefined;
  const wider = new Map<string, Wide>(),
    book: Names.Book = {
      names: (mark) => (s) => namePiece(mark, s),
      streets: (mark) => (s) => streetPiece(mark, s),
    };
  const wideNow = (q: string): Promise<void> | undefined => {
    const known = wider.get(q);
    if (known) return known.done;
    if (!names) return undefined;
    const e: Wide = { busy: true };
    wider.set(q, e);
    return (e.done = names
      .everywhere(q, us, book, homeNow())
      .then((r) => {
        own(r.places, homeNow(), now.county);
        for (const p of r.places) if (p.point && now.county) p.point = inOurs(now.county, p.point);
        Object.assign(e, r, { busy: false });
        if (r.failed) setTimeout(() => wider.delete(q), 5000);
      })
      .catch(() => wider.delete(q))
      .then(() => {
        if (document.activeElement === input && input.value.trim() === q) draw(true);
      }));
  };
  const wide = (q: string): Wide | null => {
    if (!names || !us.zips || q.length < 3 || parse(q) || /^[\d\s.,-]+$/.test(q)) return null;
    const known = wider.get(q);
    if (known) return known;
    clearTimeout(later);
    later = setTimeout(() => {
      if (input.value.trim() === q) void wideNow(q);
    }, 180);
    return { busy: true };
  };
  const others: {
    id: string;
    name: string;
    idx: Pick<IndexFile, 'streets'> & Partial<IndexFile>;
    find: ReturnType<typeof searchIndex>;
  }[] = []; // others: {id, name, idx, find} for every other city
  let usHere: Promise<void> | null = null;
  const loadOthers = () => {
    usHere = Promise.all([gz('us-places.json.gz', isUsPlaces), import('./names.ts').catch(() => null)])
      .then(([d, m]) => {
        us = d;
        names = m;
        if (document.activeElement === input && input.value.trim()) draw(true);
      })
      .catch(() => {});
    for (const [id, t] of Object.entries(TOWNS))
      if (id !== town && !t.local)
        findable(id)
          .then(({ places, streets: s, index }) => {
            others.push({ id, name: t.name, idx: index ?? { streets: s }, find: searchIndex(places, s) });
            if (document.activeElement === input && input.value.trim()) draw(true);
          })
          .catch(() => {});
  };
  const load = () =>
    (loading ??= (
      now.county
        ? findable(now.county).then((f) => {
            Object.assign(streets, f.streets);
            return f.places;
          })
        : gz(DATA + 'destinations.json.gz', isPlaces)
    )
      .catch((): Record<string, Spot> => ({}))
      .then((d) => {
        all = { ...d, ...extra, ...streets };
        find = searchIndex({ ...d, ...extra }, streets);
        if (document.activeElement === input) draw();
        loadOthers();
      }));
  const elsewhere = (q: string) =>
    others.flatMap((o): Found[] => {
      const zip = /^\d{5}$/.test(q) && zipPoint(o.idx, q);
      if (zip) return [{ name: q, title: q, sub: 'Zip code in ' + o.name, kind: 'area', href: link(o.id, zip) }];
      return o
        .find(q)
        .slice(0, 4)
        .map((r) => {
          const d = describe(r.name, o.idx.streets);
          return {
            ...d,
            name: r.name,
            sub: d.kind === 'address' ? d.sub : `${d.sub} in ${o.name}`,
            href: link(o.id, r.point),
          };
        });
    });
  const row = (name: string, point: Spot, kind?: string): Found => ({
    ...describe(name, streets),
    name,
    point,
    ...(kind ? { kind } : {}),
  });
  // A full address: the one here when it is sure, else what was found elsewhere.
  const addressed = (q: string, own: Found[]): Found[] => {
    const sure = own.filter((r) => r.fit);
    if (sure.length) return sure;
    const f = afar(q);
    return f?.found ? [f.found] : (f?.missing ?? []);
  };
  // With the list of names across the US at hand, the best of everything goes in one list. far: rows of the other cities.
  const blended = (q: string, found: Wide, blend: typeof Names.blend, far: Found[]) => {
    const own = (find?.(q) ?? []).map((r) => row(r.name, r.point)),
      top = blend(q, own, nationwide(us, q), found, MAX),
      have = new Set(top.map((r) => r.title.toLowerCase()));
    return [...cityMatches(q), ...special(q), ...top, ...far.filter((r) => !have.has(r.title.toLowerCase()))].slice(
      0,
      MAX,
    );
  };
  // Addresses elsewhere that start like this one, without those that are listed already.
  const guessed = (q: string, own: Found[]) =>
    (guess(q)?.rows ?? []).filter(
      (r) =>
        !own.some((h) => h.title === r.title && h.sub === 'Zip ' + r.sub.slice(0, 5)) &&
        !(r.without && r.county === homeNow() && streetsFor(q, streets).length),
    );
  // What is here: the address or its street, else places with this name, else those with a similar one.
  const nearby = (q: string, own: Found[]): Found[] => {
    const known = own.some((r) => r.fit) ? own : [...streetsFor(q, streets), ...own];
    if (known.length || !find) return known;
    const hits = find(q);
    if (hits.length) return hits.map((r) => row(r.name, r.point));
    return find(withoutNumber(q)).map((r) => ({
      ...row(r.name, r.point),
      similar: true,
      sub: 'Similar name, without the number',
    }));
  };
  // What was chosen last, as far as it is in this city.
  const lately = () =>
    recents().flatMap((n) => {
      const point = all[n];
      return point ? [row(n, point, 'recent')] : [];
    });
  const matches = (): Found[] => {
    const q = input.value.trim();
    if (!q) return lately();
    const own = houses(q);
    if (fullAddress(q, us)) return addressed(q, own);
    const cities = elsewhere(q),
      inCity = cities.some((r) => r.kind === 'area'),
      towns = inCity ? [] : nationwide(us, q),
      zip = inCity || towns.some((r) => /^Zip/.test(r.sub)),
      here = zip ? special(q).at(0) : undefined;
    if (here?.here) return [here];
    const found = wide(q);
    if (names && found && !zip) return blended(q, found, names.blend, cities);
    const far = [...guessed(q, own), ...towns.slice(0, cities.length ? 4 : 6), ...cities],
      first = [...cityMatches(q), ...(zip ? [] : special(q))],
      near = nearby(q, own);
    return inOrder(first, near, far);
  };
  const close = () => {
    list.hidden = true;
    at = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const mark = (i: number) => {
    at = i;
    [...list.querySelectorAll('[role=option]')].forEach((e, j) => {
      e.setAttribute('aria-selected', String(j === i));
      if (j === i) {
        input.setAttribute('aria-activedescendant', e.id);
        e.scrollIntoView({ block: 'nearest' });
      }
    });
    if (i < 0) input.removeAttribute('aria-activedescendant');
  };
  const note = (t: string) => {
    const p = document.createElement('p');
    p.textContent = t;
    list.replaceChildren(p);
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  // Goes there, and says what went wrong, if anything. near: where its link leads, when that is a ride from here.
  const arrive = (r: Found, near: Spot | null) => {
    if (near) return go(near, r.kind === 'address' ? r.title : undefined, r.from);
    return r.go ? r.go() : r.point && go(r.point);
  };
  const choose = (r: Found) => {
    picked = false;
    if (r.without && r.point) say(`Number ${r.without} is not on record. This is ${r.name}.`);
    if (r.ask) {
      input.value = r.ask;
      form.requestSubmit();
      return;
    }
    const near = r.href ? rideTo(r.href) : null;
    if (r.href && !near) {
      close();
      input.blur();
      hopTo(r.href);
      return;
    }
    const bad = arrive(r, near);
    if (bad) {
      note(bad);
      return;
    }
    if (r.point && all[r.name]) remember(r.name);
    input.value = '';
    close();
    input.blur();
  };
  const el = <K extends keyof HTMLElementTagNameMap>(t: K, c: string, text?: string): HTMLElementTagNameMap[K] => {
      const e = document.createElement(t);
      if (c) e.className = c;
      if (text != null) e.textContent = text;
      return e;
    },
    NS = 'http://www.w3.org/2000/svg';
  // What to say while there are no rows.
  const nothing = (q: string) => {
    const g = guess(q);
    if (afar(q)?.busy || g?.busy || (asking && !house)) return 'Looking up the address';
    if (g?.more) return 'Keep typing the street name';
    if (g) return 'No such address in our records. Check the number, or type only the street.';
    if (wide(q)?.busy) return 'Looking across the US';
    return find ? 'Nothing here by that name. Try a street, a shop or a town.' : 'Loading places';
  };
  // The line above the rows, when they are not simply what was asked for.
  const heading = (q: string) => {
    const gone = afar(q);
    if (!q) return 'Recent';
    if (rows[0].twin) return 'This address is in two places. Choose one:';
    if (gone?.missing && rows.every((r) => r.href))
      return gone.street
        ? 'That number is not on record. The closest we have:'
        : 'That street is not in our records. The closest we have:';
    if (rows[0].similar) return 'No street here is called exactly that. Similar names:';
    return rows[0].without && rows[0].href ? 'That number is not on record. The street is:' : '';
  };
  function draw(keep?: boolean) {
    if (!input) return;
    const was = keep === true ? rows[at]?.name : null;
    rows = matches();
    if (!rows.length) {
      const q = input.value.trim();
      if (q) note(nothing(q));
      else close();
      return;
    }
    const top = heading(input.value.trim()),
      head = top ? [el('p', '', top)] : [];
    list.replaceChildren(
      ...head,
      ...rows.map((r, i) => {
        const o = el('div', 'opt'),
          s = document.createElementNS(NS, 'svg'),
          p = document.createElementNS(NS, 'path'),
          t = el('span', 't');
        o.id = `opt${i}`;
        o.setAttribute('role', 'option');
        s.setAttribute('viewBox', '0 0 24 24');
        s.setAttribute('aria-hidden', 'true');
        p.setAttribute('d', ICON[r.kind] ?? PLACE);
        s.append(p);
        t.append(el('b', '', r.title), el('small', '', r.how ? `${r.sub} · ${r.how}` : r.sub));
        o.append(s, t);
        if (r.point) o.append(el('em', '', away(Math.hypot(r.point[0] - me.x, r.point[1] - me.y), !metric())));
        o.onpointerdown = (e) => {
          e.preventDefault();
        };
        o.onclick = () => {
          choose(r);
        };
        o.onpointermove = () => {
          if (at !== i) mark(i);
        };
        return o;
      }),
    );
    const by = new Set(rows.flatMap(({ from }) => (from ? [`${from.name}, ${from.licence}`] : [])));
    if (by.size) list.append(el('p', 'by', `Exact addresses: ${[...by].join('; ')}`));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    const same = rows.findIndex((r) => r.name === was);
    picked &&= same >= 0;
    mark(input.value.trim() ? Math.max(0, same) : -1);
    if ((rows[0].similar && !was) || (rows[0].twin && !picked)) mark(-1);
  }
  // New York has its streets from the start, in its list of squares.
  const ofTown = { ...streets };
  // In another county its own places, streets and numbers are at hand.
  onEnter(() => {
    for (const k of Object.keys(streets)) Reflect.deleteProperty(streets, k);
    if (!now.county) Object.assign(streets, ofTown);
    all = {};
    find = house = loading = asking = null;
    for (const m of [asked, guesses, wider, exact]) m.clear();
    if (document.activeElement === input) void load();
  });
  input.onfocus = () => {
    void load();
    draw();
  };
  input.oninput = () => {
    picked = false;
    draw();
  };
  input.onblur = close;
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) draw();
      picked = rows.length > 0;
      if (rows.length) mark((at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (input.value) {
        input.value = '';
        draw();
      } else input.blur();
    }
  };
  // What is on its way for this question is worth a moment: names from the whole US, and the numbers that say which house it is.
  const soon = (p: Promise<unknown> | undefined) => Promise.race([p, new Promise((ok) => setTimeout(ok, 2500))]);
  const namesAndNumbers = async (q: string) => {
    if (
      wide(q) &&
      !find?.(q)[0]
        ?.name.toLowerCase()
        .startsWith(q.toLowerCase() + ' ')
    )
      await soon(wideNow(q));
    const street = parse(q)?.street;
    if (!street) return;
    houses(q); // asks for them
    await soon(Promise.all([asking, exact.get(pieceKey(street))?.done]));
  };
  const submit = async () => {
    input.focus();
    if (!input.value.trim()) return;
    const chosen = picked && rows.at(at);
    if (chosen) {
      choose(chosen);
      return;
    }
    await load();
    const q = input.value.trim();
    await usHere;
    await namesAndNumbers(q);
    if (input.value.trim() !== q) return;
    if (!houses(q).some((r) => r.fit) && fullAddress(q, us)) {
      draw();
      await look(q);
      if (input.value.trim() !== q) return;
      draw();
      if (asked.get(q)?.missing) return;
    }
    draw();
    const r = rows.at(Math.max(0, at));
    if (r && !r.twin && (at >= 0 || !r.similar)) choose(r);
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    void submit();
  };
}
