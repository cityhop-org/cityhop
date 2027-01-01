// The search box and its list. Type, then click a result or press Enter to go there. The list of homes and places is
// only downloaded when someone first uses the box, so it never slows the start.
import { gz } from './net.js';
import { findable, numbers, numbersOf, streetPiece } from './files.js';
import { DATA, TOWNS, town, county } from './town.js';
import { addressIndex, parse, streetKey, fit } from './addresses.js';
import { cityMatches, zipPoint, link, nationwide } from './cities.js';
import { fullAddress, lookFor } from './anywhere.js';
import { suggest } from './streets.js';
import { searchIndex, withoutNumber } from './search.js';
import { hopTo } from './hop.js';
import { say } from './share.js';
// Places in the city you are in are a ride, all others a link. The list measures Manhattan from the built-in New York, so in Manhattan's
// county map, which counts from another point, those stay links too.
export function own(places, home, county) {
  for (const p of places) {
    if (p.county === home) p.here = true;
    if (p.here && county !== '36061') delete p.href;
    else delete p.point;
  }
}
const KEY = 'city-ride-recent',
  MAX = 8;
const ICON = {
  address: 'M4 11l8-7 8 7v10H4zM10 21v-6h4v6',
  street: 'M9 3L5 21M15 3l4 18M12 4v3M12 11v3M12 18v3',
  school: 'M2 9l10-5 10 5-10 5zM6 12v5l6 3 6-3v-5',
  place: 'M12 21s7-6.500 7-12a7 7 0 0 0-14 0c0 5.500 7 12 7 12zM12 11.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
  area: 'M4 4h16v16H4zM4 12h16M12 4v16',
  city: 'M4 21V9h6v12M10 21V3h6v18M16 21v-9h4v9M3 21h18',
  recent: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
};
// Split "12 Main Street Smallville, GA 30000" into the part people look for and the rest.
export function describe(name, streets) {
  const m = name.match(
    /^(\d+\S*\s.+?)\s+((?:[A-Z][a-z]+ (?:Springs|Corners|Hills|Park|Point)|[A-Z][A-Za-z]+),\s*G[Aa](?:\s+\d{5})?)$/,
  );
  if (m) return { kind: 'address', title: m[1], sub: m[2].replace(/, ga/i, ', GA') };
  if (/^\d+\s/.test(name)) return { kind: 'address', title: name, sub: 'Home' };
  if (name in streets) return { kind: 'street', title: name, sub: 'Street' };
  if (/\b(school|academy|elementary|middle|high)\b/i.test(name)) return { kind: 'school', title: name, sub: 'School' };
  return { kind: 'place', title: name, sub: 'Place' };
}
export const away = (m, mi = true) =>
  mi
    ? m < 160
      ? `${Math.round((m * 3.281) / 10) * 10} ft`
      : `${(m / 1609).toFixed(1)} mi`
    : m < 1000
      ? `${Math.round(m / 10) * 10} m`
      : `${(m / 1000).toFixed(1)} km`;
const recents = () => {
  try {
    const r = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(r) ? r.filter((x) => typeof x === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
};
const remember = (n) => {
  try {
    localStorage.setItem(KEY, JSON.stringify([n, ...recents().filter((x) => x !== n)].slice(0, 5)));
  } catch {}
};
// The streets here that were meant by an address, for when its number is not known: {name: point} to rows.
export function streetsFor(q, streets) {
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
// special(query) gives extra rows such as a zip code or coordinates: {name, title, sub, kind, go}. go(point) moves the rider.
export function searchBox(form, { streets, extra, me, special, go, metric }) {
  const input = form.querySelector('input'),
    list = document.createElement('div');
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
  let find = null,
    all = {},
    loading = null,
    rows = [],
    at = -1;
  let us = {},
    house = null,
    asking = null;
  const houses = (q) => {
    if (!county || !parse(q)) return [];
    asking ??= numbers().then((s) => {
      house = addressIndex(s);
      if (document.activeElement === input && input.value.trim()) draw(true);
    });
    return (house?.(q, me) || []).map((h) => ({
      name: h.title,
      title: h.title,
      sub: h.zip ? 'Zip ' + h.zip : 'Address',
      kind: 'address',
      fit: h.fit,
      point: h.point,
      go: () => go(h.point, h.title),
    }));
  };
  // A full address in another county: looked up once typing pauses. What was found, or that nothing was, is kept for each question.
  const asked = new Map();
  let pause = 0;
  const afar = (q) => {
      if (!fullAddress(q, us)) return null;
      const known = asked.get(q);
      if (known) return known;
      clearTimeout(pause);
      pause = setTimeout(() => {
        if (input.value.trim() === q) look(q);
      }, 350);
      return { busy: true };
    },
    look = (q) => {
      const known = asked.get(q);
      if (known) return known.done;
      const e = { busy: true };
      asked.set(q, e);
      return (e.done = lookFor(q, us, numbersOf, (s) => streetPiece(us.streets, s))
        .then((r) => Object.assign(e, r, { busy: false }))
        .catch(() => asked.delete(q))
        .then(() => {
          if (document.activeElement === input && input.value.trim() === q) draw(true);
        }));
    };
  // A house number and part of a street: the same street names across the US, once typing pauses.
  const guesses = new Map();
  let rest = 0;
  const guess = (q) => {
    if (!us.streets || !parse(q) || fullAddress(q, us)) return null;
    const known = guesses.get(q);
    if (known) return known;
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (input.value.trim() !== q || guesses.has(q)) return;
      const e = { busy: true };
      guesses.set(q, e);
      suggest(q, us, (s) => streetPiece(us.streets, s), county || (town === 'nyc' ? '36061' : ''))
        .then((r) => Object.assign(e, r, { busy: false }))
        .catch(() => guesses.delete(q))
        .then(() => {
          if (document.activeElement === input && input.value.trim() === q) draw(true);
        });
    }, 250);
    return { busy: true };
  };
  // Places, streets and states anywhere in the US, see names.js: asked once typing pauses, and kept for each question.
  let names = null,
    later = 0;
  const home = county || (town === 'nyc' ? '36061' : ''),
    wider = new Map(),
    book = (folder, mark) => (s) => streetPiece(mark, s, folder);
  const wideNow = (q) => {
    const known = wider.get(q);
    if (known) return known.done;
    const e = { busy: true };
    wider.set(q, e);
    return (e.done = names
      .everywhere(q, us, book, home)
      .then((r) => {
        own(r.places, home, county);
        Object.assign(e, r, { busy: false });
        if (r.failed) setTimeout(() => wider.delete(q), 5000);
      })
      .catch(() => wider.delete(q))
      .then(() => {
        if (document.activeElement === input && input.value.trim() === q) draw(true);
      }));
  };
  const wide = (q) => {
    if (!names || !us.zips || q.length < 3 || parse(q) || /^[\d\s.,-]+$/.test(q)) return null;
    const known = wider.get(q);
    if (known) return known;
    clearTimeout(later);
    later = setTimeout(() => {
      if (input.value.trim() === q) wideNow(q);
    }, 180);
    return { busy: true };
  };
  const others = []; // others: {id, name, idx, find} for every other city
  const load = () =>
    (loading ??= (
      county
        ? findable(town).then((f) => {
            Object.assign(streets, f.streets);
            return f.places;
          })
        : gz(DATA + 'destinations.json.gz')
    )
      .catch(() => ({}))
      .then((d) => {
        all = { ...d, ...extra, ...streets };
        find = searchIndex({ ...d, ...extra }, streets);
        if (document.activeElement === input) draw();
        loadOthers();
      }));
  let usHere = null;
  const loadOthers = () => {
    usHere = Promise.all([gz('us-places.json.gz'), import('./names.js').catch(() => null)])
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
            others.push({ id, name: t.name, idx: index || { streets: s }, find: searchIndex(places, s) });
            if (document.activeElement === input && input.value.trim()) draw(true);
          })
          .catch(() => {});
  };
  const elsewhere = (q) =>
    others.flatMap((o) => {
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
  const row = (name, point, kind) => ({ ...describe(name, streets), name, point, ...(kind ? { kind } : {}) });
  const matches = () => {
    const q = input.value.trim();
    if (!q)
      return recents()
        .filter((n) => all[n])
        .map((n) => row(n, all[n], 'recent'));
    const own = houses(q);
    if (fullAddress(q, us)) {
      const sure = own.filter((r) => r.fit);
      if (sure.length) return sure;
      const f = afar(q);
      return f.found ? [f.found] : f.missing || [];
    }
    let far = elsewhere(q),
      all_ = nationwide(us, q);
    const zip = far.some((r) => r.kind === 'area') || all_.some((r) => /^Zip/.test(r.sub));
    if (far.some((r) => r.kind === 'area')) all_ = [];
    if (zip && special(q)[0]?.here) return [special(q)[0]];
    const found = wide(q);
    if (found && !zip) {
      const own = (find?.(q) || []).map((r) => row(r.name, r.point)),
        top = names.blend(q, own, nationwide(us, q), found, MAX),
        have = new Set(top.map((r) => r.title.toLowerCase()));
      return [...cityMatches(q), ...special(q), ...top, ...far.filter((r) => !have.has(r.title.toLowerCase()))].slice(
        0,
        MAX,
      );
    }
    const wider_ = (guess(q)?.rows || []).filter(
      (r) =>
        !own.some((h) => h.title === r.title && h.sub === 'Zip ' + r.sub.slice(0, 5)) &&
        !(r.without && r.county === home && streetsFor(q, streets).length),
    );
    far = [...wider_, ...all_.slice(0, far.length ? 4 : 6), ...far];
    const first = [...cityMatches(q), ...(zip ? [] : special(q))],
      at_ = own,
      known = own.some((r) => r.fit) ? own : [...streetsFor(q, streets), ...own],
      near = known.length
        ? known
        : (find?.(q)?.length ? find(q) : (find?.(withoutNumber(q)) || []).map((r) => ({ ...r, similar: true }))).map(
            (r) => ({
              ...row(r.name, r.point),
              ...(r.similar && { similar: true, sub: 'Similar name, without the number' }),
            }),
          );
    if (near[0]?.similar && far.length) return [...first, ...far.slice(0, MAX - 2), ...near.slice(0, 2)].slice(0, MAX);
    return [...first, ...near.slice(0, Math.max(1, MAX - first.length - Math.min(4, far.length))), ...far].slice(
      0,
      MAX,
    );
  };
  const close = () => {
    list.hidden = true;
    at = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const mark = (i) => {
    at = i;
    [...list.querySelectorAll('[role=option]')].forEach((e, j) => {
      e.setAttribute('aria-selected', j === i);
      if (j === i) {
        input.setAttribute('aria-activedescendant', e.id);
        e.scrollIntoView({ block: 'nearest' });
      }
    });
    if (i < 0) input.removeAttribute('aria-activedescendant');
  };
  const choose = (r) => {
    if (r.without && r.point) say(`Number ${r.without} is not on record. This is ${r.name}.`);
    if (r.ask) {
      input.value = r.ask;
      form.requestSubmit();
      return;
    }
    if (r.href) {
      close();
      input.blur();
      hopTo(r.href);
      return;
    }
    const bad = r.go ? r.go() : go(r.point);
    if (bad) {
      note(bad);
      return;
    }
    if (r.point && all[r.name]) remember(r.name);
    input.value = '';
    close();
    input.blur();
  };
  const note = (t) => {
    const p = document.createElement('p');
    p.textContent = t;
    list.replaceChildren(p);
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  const el = (t, c, text) => {
      const e = document.createElement(t);
      if (c) e.className = c;
      if (text != null) e.textContent = text;
      return e;
    },
    NS = 'http://www.w3.org/2000/svg';
  function draw(keep) {
    const was = keep === true ? rows[at]?.name : null;
    rows = matches();
    if (!rows.length) {
      const q = input.value.trim();
      if (!q) return close();
      const g = guess(q);
      note(
        afar(q)?.busy || g?.busy || (asking && !house)
          ? 'Looking up the address'
          : g
            ? g.more
              ? 'Keep typing the street name'
              : 'No such address in our records. Check the number, or type only the street.'
            : wide(q)?.busy
              ? 'Looking across the US'
              : find
                ? 'Nothing here by that name. Try a street, a shop or a town.'
                : 'Loading places',
      );
      return;
    }
    const gone = afar(input.value.trim()),
      lost = gone?.missing && rows.every((r) => r.href),
      head = input.value.trim()
        ? lost
          ? [
              el(
                'p',
                '',
                gone.street
                  ? 'That number is not on record. The closest we have:'
                  : 'That street is not in our records. The closest we have:',
              ),
            ]
          : rows[0].similar
            ? [el('p', '', 'No street here is called exactly that. Similar names:')]
            : rows[0].without && rows[0].href
              ? [el('p', '', 'That number is not on record. The street is:')]
              : []
        : [el('p', '', 'Recent')];
    list.replaceChildren(
      ...head,
      ...rows.map((r, i) => {
        const o = el('div', 'opt'),
          s = document.createElementNS(NS, 'svg'),
          p = document.createElementNS(NS, 'path'),
          t = el('span', 't');
        o.id = 'opt' + i;
        o.setAttribute('role', 'option');
        s.setAttribute('viewBox', '0 0 24 24');
        s.setAttribute('aria-hidden', 'true');
        p.setAttribute('d', ICON[r.kind] || ICON.place);
        s.append(p);
        t.append(el('b', '', r.title), el('small', '', r.sub));
        o.append(s, t);
        if (r.point) o.append(el('em', '', away(Math.hypot(r.point[0] - me.x, r.point[1] - me.y), !metric())));
        o.onpointerdown = (e) => e.preventDefault();
        o.onclick = () => choose(r);
        o.onpointermove = () => {
          if (at !== i) mark(i);
        };
        return o;
      }),
    );
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark(
      input.value.trim()
        ? Math.max(
            0,
            rows.findIndex((r) => r.name === was),
          )
        : -1,
    );
    if (rows[0].similar && !was) mark(-1);
  }
  input.onfocus = () => {
    load();
    draw();
  };
  input.oninput = draw;
  input.onblur = close;
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) draw();
      if (rows.length) mark((at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (input.value) {
        input.value = '';
        draw();
      } else input.blur();
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return input.focus();
    input.focus();
    await load();
    const q = input.value.trim();
    await usHere;
    if (
      wide(q) &&
      !find?.(q)[0]
        ?.name.toLowerCase()
        .startsWith(q.toLowerCase() + ' ')
    )
      await Promise.race([wideNow(q), new Promise((ok) => setTimeout(ok, 2500))]);
    if (input.value.trim() !== q) return;
    if (!houses(q).some((r) => r.fit) && fullAddress(q, us)) {
      draw();
      await look(q);
      if (input.value.trim() !== q) return;
      draw();
      if (asked.get(q)?.missing) return;
    }
    draw();
    const r = rows[Math.max(0, at)];
    if (r && (at >= 0 || !r.similar)) choose(r);
  };
}
