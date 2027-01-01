// The "What covers this place" window: what each source knows about the place you are in and about the whole US, and how old it is.
// Everything comes from coverage.json.gz, made by pipeline/coverage.py, so a new source needs nothing here. Loaded when first opened.
import { isCoverage } from './formats.ts';
import type { Covered, CoverageFile, CoverPlace } from './formats.ts';
import type { Point } from './types.ts';
import { gz } from './net.ts';
import { now, placeNow } from './county.ts';
import { placeOf } from './files.ts';
import { age } from './howdata.ts';
import { LINKS } from './project.ts';
import { switches } from './sourcepanel.ts';
const el = <K extends keyof HTMLElementTagNameMap>(
    t: K,
    p: Partial<HTMLElementTagNameMap[K]> = {},
    ...k: (Node | string | null)[]
  ): HTMLElementTagNameMap[K] => {
    const e = Object.assign(document.createElement(t), p);
    e.append(...k.filter((k) => k !== null));
    return e;
  },
  count = (n: number) => n.toLocaleString('en-US'),
  many = (n: number, unit: string) => `${count(n)} ${n === 1 ? unit.replace(/s\b/, '') : unit}`,
  COUNTY = /^\d{5}$/;
export const SUGGEST = LINKS.source + '/issues/new?template=source.md';
export const linkTo = (code: string) => (COUNTY.test(code) ? '?town=' + code : './');
// 'Nov 30, 2026' for a day, 'Nov 2026' for a month, and as it is for '2024' or '2020 to 2024'.
export function date(d: string | null | undefined) {
  if (d == null) return 'Not known';
  return /^\d{4}-\d{2}(-\d{2})?$/.test(d) ? age(d).label : d;
}
// One row per source for a place. live(part) says whether the site serves that part right now, null when it cannot tell: a source that
// came after the list was made shows at once, without a count, and one that is gone does not stay.
const placeAt = (data: CoverageFile, code: string): CoverPlace | null =>
    Object.hasOwn(data.places, code) ? data.places[code] : null,
  // What the source at place i knows there.
  known = (p: CoverPlace | null, i: number): Covered | null => (p && Object.hasOwn(p.has, i) ? p.has[i] : null),
  dated = (data: CoverageFile, at: number | null) => (at === null ? null : data.dates[at]);
const amountOf = ([n]: Covered, unit: string) => (n === null ? 'Here, not counted yet' : many(n, unit)),
  missing = (s: CoverageFile['sources'][0]) => (s.planned ? 'Planned' : 'Not here yet');
export function rows(data: CoverageFile, code: string, live: (part: string) => boolean | null = () => null) {
  const here = placeAt(data, code);
  return data.sources.map((s, i) => {
    const on = s.part ? live(s.part) : null,
      // Served, but came after the list was made.
      fresh = on && !data.sources.some((o, j) => o.part === s.part && known(here, j)),
      h: Covered | null = on === false ? null : known(here, i) || (fresh ? [null, null, null] : null);
    return {
      ...s,
      there: !!h,
      amount: h ? amountOf(h, s.unit) : missing(s),
      from: h ? date(dated(data, h[1])) : '',
      built: h ? date(dated(data, h[2])) : '',
    };
  });
}
// For each source: in how many counties, how much in all, and the newest date of the data. Towns overlap a county, so they only get a mention.
export function totals(data: CoverageFile) {
  const all = Object.entries(data.places),
    us = all.filter(([c]) => COUNTY.test(c)),
    towns = all.filter(([c]) => !COUNTY.test(c));
  return data.sources.map((s, i) => {
    const h = us.map(([, p]) => known(p, i)).filter((x) => x !== null),
      t = towns.map(([, p]) => p).filter((p) => known(p, i)),
      inTowns = t.map((p) => known(p, i)).filter((x) => x !== null),
      dates = [...h, ...inTowns]
        .map((x) => dated(data, x[1]))
        .filter((d) => d !== null)
        .sort();
    return {
      ...s,
      i,
      counties: h.length,
      of: us.length,
      sum: (h.length ? h : inTowns).reduce((n, x) => n + (x[0] || 0), 0),
      towns: t.map((p) => p.name),
      newest: date(dates.at(-1)),
    };
  });
}
// In how many counties a source is, in words.
export function reached({ counties, of, towns, planned }: ReturnType<typeof totals>[0]) {
  if (counties) return `${count(counties)} of ${count(of)}`;
  if (towns.length) return 'Only ' + towns.join(', ');
  return planned ? 'Planned' : 'None yet';
}
// How many sources each county has, or with `only` a 1 for those that have that one. And the lowest and highest, for the colours.
export function levels(data: CoverageFile, only = -1) {
  const by: Record<string, number> = {};
  for (const c in data.shapes) {
    const p = placeAt(data, c);
    by[c] = only < 0 ? Object.keys(p?.has ?? {}).length : +!!known(p, only);
  }
  const v = Object.values(by);
  return { by, low: only < 0 ? Math.min(...v) : 0, high: only < 0 ? Math.max(...v) : 1 };
}
const mix = (a: string, b: string, t: number) => {
  const p = (c: string) => {
      const h = c.trim().replace('#', '');
      return (h.length === 3 ? Array.from(h).map((x) => x + x) : (h.match(/../g) ?? [])).map((x) => parseInt(x, 16));
    },
    A = p(a),
    B = p(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join()})`;
};
// One hue from the quiet end to the loud one, so more is always further from the background.
export const shades = (low: number, high: number, quiet: string, loud: string) =>
  Array.from({ length: high - low + 1 }, (_, i) =>
    mix(quiet, loud, high === low ? 1 : 0.12 + (0.88 * i) / (high - low)),
  );
export const outline = (a: number[]) => {
  const p: Point[] = [];
  let x = 0,
    y = 0;
  for (let i = 0; i < a.length; i += 2) {
    x += a[i];
    y += a[i + 1];
    p.push([x, y]);
  }
  return p;
};
const holds = (P: Point[], x: number, y: number) => {
  let yes = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [a, b] = P[i],
      [c, d] = P[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) yes = !yes;
  }
  return yes;
};
interface Shape {
  code: string;
  rings: Point[][];
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
export const countyAt = (shapes: Shape[], x: number, y: number) =>
  shapes.find((s) => x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1 && s.rings.some((P) => holds(P, x, y)))?.code ||
  null;
const swatch = (colour: string) => {
  const i = el('i');
  i.style.cssText = 'background:' + colour;
  return i;
};
function usMap(data: CoverageFile, here: string, go: (code: string) => void) {
  const [W, H] = data.size,
    k = 2,
    c = el('canvas', { width: W * k, height: H * k }),
    tip = el('div', { className: 'tip', hidden: true }),
    key = el('div', { className: 'keys' }),
    box = el('div', { className: 'usmap' }, c, tip);
  c.setAttribute('role', 'img');
  c.style.aspectRatio = `${W}/${H}`;
  const shapes = Object.entries(data.shapes).map(([code, all]): Shape & { path: Path2D } => {
    const rings = all.map(outline),
      path = new Path2D(),
      xs = rings.flat().map((p) => p[0]),
      ys = rings.flat().map((p) => p[1]);
    for (const P of rings) {
      P.forEach(([x, y], i) => {
        path[i ? 'lineTo' : 'moveTo'](x, y);
      });
      path.closePath();
    }
    return { code, rings, path, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  let over: string | null = null,
    only = -1;
  const name = (code: string) => {
    const p = placeAt(data, code);
    return p ? `${p.name}, ${p.state}` : code;
  };
  function paint() {
    const g = c.getContext('2d');
    if (!g) return;
    const css = getComputedStyle(document.documentElement),
      v = (n: string) => css.getPropertyValue(n).trim(),
      { by, low, high } = levels(data, only),
      col = shades(low, high, v('--bg'), v('--brand')),
      edge = v('--bg');
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, W, H);
    for (const s of shapes) {
      g.fillStyle = col[by[s.code] - low];
      g.fill(s.path);
    }
    g.strokeStyle = edge;
    g.lineWidth = 0.5;
    g.globalAlpha = 0.7;
    for (const s of shapes) g.stroke(s.path);
    g.globalAlpha = 1;
    const marked: [code: string | null, width: number][] = [
      [here, 2],
      [over, 1.5],
    ];
    for (const [code, w] of marked) {
      const s = shapes.find((s) => s.code === code);
      if (s) {
        g.strokeStyle = v('--text');
        g.lineWidth = w;
        g.stroke(s.path);
      }
    }
    key.replaceChildren(
      ...(only < 0
        ? col.map((b, i) => el('span', {}, swatch(b), `${low + i}${i || low === high ? '' : ' sources'}`))
        : [el('span', {}, swatch(col[0]), 'Not yet'), el('span', {}, swatch(col[1]), data.sources[only].name)]),
    );
    const n = Object.values(by).filter((n) => n).length;
    c.setAttribute(
      'aria-label',
      only < 0
        ? `Map of US counties by how many sources each has, from ${low} to ${high}. The lists below open any of them.`
        : `Map of US counties: ${count(n)} have ${data.sources[only].name}.`,
    );
  }
  const spot = (e: MouseEvent) => {
    const b = c.getBoundingClientRect();
    return countyAt(shapes, ((e.clientX - b.left) / b.width) * W, ((e.clientY - b.top) / b.height) * H);
  };
  c.onpointermove = (e) => {
    const at = spot(e),
      b = box.getBoundingClientRect();
    if (at !== over) {
      over = at;
      paint();
    }
    tip.hidden = !at;
    c.style.cursor = at ? 'pointer' : '';
    if (!at) return;
    const r = rows(data, at).filter((r) => r.there);
    tip.replaceChildren(
      el('b', { textContent: name(at) }),
      el('span', { textContent: only < 0 ? `${r.length} sources` : rows(data, at)[only].amount }),
    );
    const x = e.clientX - b.left,
      y = e.clientY - b.top;
    tip.style.left = `${Math.max(4, Math.min(b.width - tip.offsetWidth - 4, x + 14))}px`;
    tip.style.top = `${y > b.height / 2 ? y - tip.offsetHeight - 12 : y + 16}px`;
  };
  c.onpointerleave = () => {
    over = null;
    tip.hidden = true;
    paint();
  };
  c.onclick = (e) => {
    const at = spot(e);
    if (at) go(at);
  };
  return {
    root: el('div', {}, box, key),
    paint,
    show(i: number) {
      only = i;
      paint();
    },
  };
}
// The same as a click on the map, for the keyboard and for thumbs: a state, then a county.
function chooser(data: CoverageFile, go: (code: string) => void) {
  const list = Object.entries(data.places).filter(([c]) => COUNTY.test(c)),
    states = [...new Set(list.map(([, p]) => p.state))].sort(),
    state = el('select', { ariaLabel: 'State' }, ...states.map((s) => new Option(s, s))),
    place = el('select', { ariaLabel: 'County' }),
    fill = () => {
      place.replaceChildren(
        ...list
          .filter(([, p]) => p.state === state.value)
          .sort((a, b) => a[1].name.localeCompare(b[1].name))
          .map(([c, p]) => new Option(p.name, c)),
      );
    };
  state.onchange = fill;
  const code = now.county,
    mine = code && placeAt(data, code)?.state;
  if (mine) state.value = mine;
  fill();
  if (code) place.value = code;
  return el(
    'div',
    { className: 'pick' },
    state,
    place,
    el('button', {
      type: 'button',
      textContent: 'Go there',
      onclick: () => {
        go(place.value);
      },
    }),
  );
}
const head = (...t: string[]) =>
    el('thead', {}, el('tr', {}, ...t.map((textContent) => el('th', { scope: 'col', textContent })))),
  cell = (label: string, ...k: (Node | string)[]) => {
    const e = el('td', {}, ...k);
    e.dataset.label = label;
    return e;
  },
  away = (textContent: string, href: string) =>
    el('a', { textContent, href, target: '_blank', rel: 'noopener noreferrer' });
export async function coverage(
  go = (code: string) => {
    location.href = linkTo(code);
  },
) {
  const d = el('dialog', { id: 'covers' }),
    title = el('h2', { textContent: 'What covers this place', tabIndex: -1, id: 'cot' }),
    body = el('div', { className: 'in' }, el('p', { textContent: 'Loading' }));
  d.setAttribute('aria-labelledby', 'cot');
  d.append(
    el(
      'header',
      {},
      title,
      el('button', {
        type: 'button',
        textContent: 'Back to the ride',
        onclick: () => {
          d.close();
        },
      }),
    ),
    body,
  );
  d.onclick = (e) => {
    if (e.target === d) d.close();
  };
  document.body.append(d);
  let map: ReturnType<typeof usMap> | null = null,
    panel: Awaited<ReturnType<typeof switches>> | null = null;
  const open = () => {
    if (!d.open) d.showModal();
    title.focus();
    d.scrollTop = 0;
    map?.paint();
    panel?.update();
  };
  open();
  try {
    const [data, f] = await Promise.all([gz('coverage.json.gz', isCoverage), now.county ? placeOf(now.county) : null]),
      shown = await switches(() => d.open),
      me = placeNow(),
      about = placeAt(data, me);
    // Online the list of live files has the last word. On the computer that builds the map there is no such list.
    const live = (part: string) => {
        if (!f) return null;
        const u = f(part, 'x');
        if (u === null) return false;
        return u.startsWith('us/') ? true : null;
      },
      list = rows(data, me, live),
      n = list.filter((r) => r.there).length;
    const here = el(
      'table',
      { className: 'cover' },
      head('Source', 'How much', 'Data from', 'Last updated'),
      el(
        'tbody',
        {},
        ...list.map((r) =>
          el(
            'tr',
            { className: r.there ? 'yes' : 'no' },
            el(
              'th',
              { scope: 'row' },
              el('span', { className: 'mark', textContent: r.there ? '\u2713' : '\u2013', ariaHidden: 'true' }),
              el('b', { textContent: r.name }),
              el('small', {}, away(r.by, r.url), '. ' + r.about),
            ),
            ...(r.there
              ? [cell('How much', r.amount), cell('Data from', r.from), cell('Last updated', r.built)]
              : [Object.assign(cell('', r.amount + '. ', away('Know a source?', SUGGEST)), { colSpan: 3 })]),
          ),
        ),
      ),
    );
    const whole = usMap(data, about?.in || me, go),
      pressed = new Map<number, HTMLElement>(),
      pick = (i: number) => {
        for (const [j, b] of pressed) b.setAttribute('aria-pressed', String(j === i));
        whole.show(i);
      },
      button = (i: number, t: string) => {
        const b = el('button', {
          type: 'button',
          textContent: t,
          onclick: () => {
            pick(i);
          },
        });
        pressed.set(i, b);
        return b;
      };
    map = whole;
    const all = totals(data),
      us = el(
        'table',
        { className: 'cover us' },
        head('Show on the map', 'Counties', 'In all', 'Newest data'),
        el(
          'tbody',
          {},
          ...all.map((t) =>
            el(
              'tr',
              { className: t.counties || t.towns.length ? 'yes' : 'no' },
              el('th', { scope: 'row' }, t.counties ? button(t.i, t.name) : el('b', { textContent: t.name })),
              cell('Counties', reached(t)),
              cell('In all', t.sum ? many(t.sum, t.unit) : '\u2013'),
              cell('Newest data', t.counties || t.towns.length ? t.newest : '\u2013'),
            ),
          ),
        ),
      );
    body.replaceChildren(
      el(
        'section',
        {},
        el('h3', {
          textContent: about
            ? `${about.name}${about.name.includes(about.state) || me === 'nyc' ? '' : ', ' + about.state}`
            : 'This place',
        }),
        el('p', {
          textContent: about
            ? `${n} of ${list.length} sources. \u201cData from\u201d is how old the facts are. \u201cLast updated\u201d is the day we last made the file from them.`
            : 'This place is not in our list, so we cannot say what covers it.',
        }),
        about ? here : null,
      ),
      shown.root,
      el(
        'section',
        {},
        el('h3', { textContent: 'The whole US' }),
        el('p', {
          textContent:
            'The stronger the colour, the more sources a county has. Click one to go there, or pick a source below to see where it reaches.',
        }),
        el('div', { className: 'pick' }, button(-1, 'All sources')),
        whole.root,
        chooser(data, go),
        us,
        el('p', { className: 'per', textContent: `Counted on ${date(data.made)} from the files that are online.` }),
        el('p', {}, away('Know a source? Tell us', SUGGEST)),
        el('button', {
          type: 'button',
          className: 'live',
          textContent: 'Live numbers: jobs, storage, version',
          onclick: () => {
            void import('./numbers.ts')
              .then((m) => {
                d.close();
                return m.numbers();
              })
              .catch((e: unknown) => {
                console.error(e);
              });
          },
        }),
      ),
    );
    pick(-1);
    panel = shown;
  } catch (e) {
    console.warn(e);
    body.replaceChildren(el('p', { textContent: 'The list did not load. Close this and try again.' }));
    d.dataset.failed = 'yes';
  }
  return {
    open,
    failed: () => !!d.dataset.failed,
    remove: () => {
      d.remove();
    },
  };
}
