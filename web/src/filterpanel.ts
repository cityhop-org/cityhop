// The panel for what shows over homes: one thing that colors and labels them, and filters that narrow it down. Loaded with the first click on its
// button. It is built from the lists in lenses.ts and filter.ts, so a new choice or filter needs no code here.
import type { SaleRecord } from './formats.ts';
import type { Choice, Range as Span } from './filter.ts';
import type { Chosen, Show } from './config.ts';
import { ui, firstChoice, setConfig, onConfig } from './config.ts';
import { homes } from './files.ts';
import { TOWNS, town } from './town.ts';
import { now, onEnter } from './county.ts';
import { tiles } from './world.ts';
import { onSource } from './sources.ts';
import { TYPES } from './place-types.ts';
import {
  AGES,
  FILTERS,
  active,
  choose,
  colourOf,
  months,
  newestInCity,
  offered,
  onFilter,
  passes,
  records,
} from './filter.ts';
import { knownHomes, missing, passing } from './home-lens.ts';
import { LENSES, lensOf } from './lenses.ts';
import { myPlaces, onMine } from './my-places.ts';
import { showing } from './over-need.ts';
import { me } from './rider.ts';
import { when } from './sold.ts';
import { el } from './element.ts';
import { panel } from './panel.ts';
// Every sale known in the place the rider is in, and its newest month. A county's come in one file; New York's come with the squares around the
// rider.
interface Known {
  list: SaleRecord[];
  newest: string;
}
let all: Known | null = null;
let tell = () => {
  // nothing to draw until there is a panel
};
const fill = () => {
  const code = now.county;
  return homes().then((d) => {
    if (code !== now.county) return; // rode on before it came
    const newest = d.newest ?? '';
    all = { list: Object.values(d.squares || {}).flatMap((l) => records(l, newest)), newest: newest.slice(0, 7) };
    tell();
  });
};
if (now.county) void fill();
onSource('sold', () => void fill());
onEnter(() => {
  all = null;
  tell();
  void fill();
});
const known = (): Known =>
  now.county
    ? (all ?? { list: [], newest: '' })
    : { list: [...tiles.values()].flatMap((t) => (t.sold || []).flatMap((b) => b.records)), newest: newestInCity() };
export const tally = (n: number, of: number, where: string) =>
  !of ? '' : `${n.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} sales ${where}`;
const inAll = (n: number, of: number, what: string) =>
  `${n.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} ${what} around you`;
// How many show, or why none do.
function inWords(list: SaleRecord[], show: Show) {
  if (show === 'none') return 'Nothing shows over homes.';
  const homes = knownHomes();
  if (show !== 'sold') {
    if (!active().length || !homes.length) return '';
    return inAll(homes.filter(passing).length, homes.length, 'homes');
  }
  if (!list.length) return 'No public sales records here yet.';
  // Size, rooms and year are only looked up close by, so then only those count.
  if (active().some((f) => f.fact)) {
    const near = homes.flatMap((k) => k.rows).filter((r) => r.month);
    return inAll(near.filter((r) => passes(r)).length, near.length, 'homes sold');
  }
  const where = now.county ? `in ${now.name || TOWNS[town].name}` : 'in the streets around you';
  return tally(list.filter((r) => passes(r)).length, list.length, where);
}
// How new the records are. Some places publish a year or two late, and "within 3 months" must not sound like the last three.
export function howFresh(newest: string, today = new Date().toISOString().slice(0, 7)) {
  const late = months(newest, today),
    ago = late < 24 ? `${late} months ago` : `${Math.floor(late / 12)} years ago`;
  return late < 4
    ? `Newest record: ${when(newest)}. \u201cSold within\u201d counts back from that month.`
    : `Newest record: ${when(newest)}, ${ago}. This place publishes late. \u201cSold within\u201d counts back from ${when(newest)}, not from today.`;
}
// The first month of each step of the scale that this place has sales in: [[colour, "Sep 2026 on"], ...].
export function legend(list: SaleRecord[], newest: string) {
  if (!list.length) return [];
  const oldest = list.reduce((m, r) => (r.month != null && r.month < m ? r.month : m), newest),
    back = (n: number) => {
      const t = +newest.slice(0, 4) * 12 + +newest.slice(5, 7) - 1 - n;
      return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
    };
  let from = 0;
  const out: [colour: string, months: string][] = [];
  for (const [top] of AGES) {
    const start = top === Infinity ? oldest : back(top - 1),
      end = back(from);
    if (end < oldest) break;
    const first = start < oldest ? oldest : start;
    out.push([colourOf(end, newest), first === end ? when(end) : `${when(first)} to ${when(end)}`]);
    from = top;
  }
  return out;
}
// What is chosen for one filter, as the two ends of a range.
const ends = (id: string): [from: number | null, to: number | null] => {
  const want = Object.hasOwn(ui.filter, id) ? ui.filter[id] : null;
  return Array.isArray(want) ? [want[0], want[1]] : [null, null];
};
// Choices in plain words that set all of it at once.
const READY: [name: string, show: Show, filter: Chosen][] = [
  ['Recently sold', 'sold', { within: 3 }],
  ['Newer homes', 'year', { year: [2000, null] }],
  ['Bigger homes', 'size', { size: [2000, null] }],
  ['Close to work', 'work', {}],
];
const ZONED: Show[] = ['firsts', 'middles', 'uppers'];
const isZoned = (s: Show) => ZONED.includes(s);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
// The reason why something cannot show here, '' where it can. undefined: still looking.
type Missing = Partial<Record<Show, string>>;
export function whyNot(id: Show, sales: number | null, lacks: Missing | null, places: number): string | undefined {
  if (id === 'none') return '';
  if (id === 'sold') {
    if (sales === null) return undefined;
    return sales ? '' : 'No public sales records here yet';
  }
  const why = lacks?.[id];
  if (why || (id !== 'work' && id !== 'second')) return why;
  return places > (id === 'work' ? 0 : 1) ? why : 'Add a place first, such as work';
}
const pick = (show: Show, filter = ui.filter) => {
  setConfig({ show, filter, ...(show === 'sold' && { listings: true }) });
};
const chip = (textContent: string, onclick: () => void) => el('button', { type: 'button', textContent, onclick });
export function filterPanel(button: HTMLElement) {
  const count = el('p', { className: 'n' }),
    note = el('p', { className: 'src' }),
    lacking = el('p', { className: 'src' }),
    scale = el('ol', { className: 'ages' }),
    form = el('div'),
    reset = chip('Back to the start', () => {
      setConfig(firstChoice());
    });
  let lacks: Missing | null = null,
    waitingFor = false; // someone went to add a place, to see the minutes to it
  const why = (id: Show) => {
    const list = known();
    return whyNot(id, now.county && !all ? null : list.list.length, lacks, myPlaces().length);
  };
  const look = () => {
    const county = now.county;
    void missing(me).then((m) => {
      if (county !== now.county) return;
      lacks = m;
      draw();
    });
  };
  const add = chip('Add a place', () => {
    waitingFor = true;
    void import('./my-places-panel.ts')
      .then((m) => {
        m.myPlacesPanel(button).toggle(true);
      })
      .catch((e: unknown) => {
        console.warn('The panel did not come', e);
      });
  });
  // One row for each choice. The three levels of school zones share one, with a button for each below it.
  const radio = (id: Show, name: string, ids: Show[] = [id]) => {
    const i: HTMLInputElement = el('input', {
        type: 'radio',
        name: 'over',
        value: id,
        onchange: () => {
          pick(ids.find((s) => !why(s)) ?? id);
        },
      }),
      text = el('span', { textContent: name }),
      reason = el('small'),
      more = ids.length > 1 ? el('div', { className: 'chips' }) : null,
      levels = (more ? ids : []).map((s): [Show, HTMLButtonElement] => [
        s,
        chip(lensOf(s).name, () => {
          pick(s);
        }),
      ]);
    more?.append(...levels.map((l) => l[1]));
    more?.setAttribute('role', 'group');
    more?.setAttribute('aria-label', 'Which schools');
    reason.id = `over-${id}`;
    i.setAttribute('aria-describedby', reason.id);
    return {
      row: el('div', { className: 'pick' }, el('label', {}, i, el('span', {}, text, reason)), more),
      draw(show: Show) {
        const reasons = ids.map(why),
          no = reasons.every((r) => r !== '');
        i.checked = ids.includes(show);
        i.disabled = no;
        reason.textContent = no ? (reasons.find((r) => r) ?? 'Looking') : '';
        if (id === 'work') text.textContent = `Minutes to ${myPlaces().at(0)?.name.toLowerCase() ?? 'work'}`;
        if (id === 'second') {
          const place = myPlaces().at(1);
          text.textContent = `Minutes to ${place?.name.toLowerCase() ?? ''}`;
          this.row.hidden = !place;
        }
        if (more) more.hidden = !i.checked;
        for (const [s, b] of levels) {
          b.disabled = !!why(s);
          b.setAttribute('aria-pressed', String(s === show));
        }
      },
    };
  };
  const rows = LENSES.filter((l) => !isZoned(l.id) || l.id === ZONED[0]).map((l) =>
      isZoned(l.id) ? radio(l.id, 'School zone', ZONED) : radio(l.id, l.name),
    ),
    picks = el('div', { className: 'picks' }, ...rows.map((r) => r.row)),
    ready = READY.map(([name, show, filter]) => ({
      show,
      filter,
      b: chip(name, () => {
        pick(show, filter);
      }),
    })),
    quick = el('div', { className: 'chips' }, ...ready.map((r) => r.b));
  rows[LENSES.filter((l) => !isZoned(l.id) || l.id === ZONED[0]).findIndex((l) => l.id === 'work')].row.append(add);
  picks.setAttribute('role', 'radiogroup');
  picks.setAttribute('aria-label', 'What colors and labels the homes');
  quick.setAttribute('role', 'group');
  quick.setAttribute('aria-label', 'Ready-made choices');
  const places = Object.entries(TYPES)
    .filter(([k]) => k !== 'home' && k !== 'building')
    .map(([k, [name]]): [type: string, box: HTMLInputElement, label: HTMLElement] => {
      const i: HTMLInputElement = el('input', {
        type: 'checkbox',
        onchange: () => {
          setConfig({ types: { [k]: i.checked } });
        },
      });
      return [k, i, el('label', {}, i, name)];
    });
  const narrow = el('h3', { textContent: 'Narrow it down' });
  let poll = 0;
  const { box, toggle } = panel(
    {
      id: 'filter',
      title: 'Show over homes',
      what: 'what shows over homes',
      button,
      changed(open) {
        clearInterval(poll);
        if (!open) return;
        waitingFor = false;
        look();
        draw();
        poll = setInterval(draw, 1000);
      },
    },
    el(
      'div',
      { className: 'in' },
      quick,
      picks,
      scale,
      note,
      narrow,
      count,
      form,
      lacking,
      el(
        'p',
        { className: 'src' },
        el('b', { textContent: 'For sale and for rent: ' }),
        'not in yet. They belong to listing services and need an agreement first.',
      ),
      el(
        'details',
        {},
        el('summary', { textContent: 'Shops, food and other places' }),
        el('div', { className: 'places' }, ...places.map((p) => p[2])),
      ),
    ),
    el('footer', {}, reset),
  );
  onMine(() => {
    if (!waitingFor || !myPlaces().length) return;
    waitingFor = false;
    pick('work');
    toggle(true);
  });
  count.setAttribute('aria-live', 'polite');
  let shape = '',
    controls: (() => void)[] = [];
  const choice = (f: Choice) => {
    const options: [value: number | null, label: string][] = [[null, 'Any'], ...f.options];
    const own = options.map(([v, t]): [number | null, HTMLElement] => [
        v,
        el('button', {
          type: 'button',
          textContent: t,
          onclick: () => {
            setConfig({ filter: choose(ui.filter, f.id, v) });
          },
        }),
      ]),
      g = el('div', { className: 'chips' }, ...own.map((o) => o[1]));
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', f.label);
    controls.push(() => {
      const now = Object.hasOwn(ui.filter, f.id) ? ui.filter[f.id] : null;
      for (const [v, b] of own) b.setAttribute('aria-pressed', String(now === v));
    });
    return el('div', { className: 'f' }, el('span', { textContent: f.label }), g);
  };
  const range = (f: Span) => {
    const lists = ['No min', 'No max'].map((none, i) => {
      const s: HTMLSelectElement = el(
        'select',
        {
          ariaLabel: `${f.label}, ${i ? 'highest' : 'lowest'}`,
          onchange: () => {
            const v = s.value === '' ? null : +s.value,
              now = ends(f.id);
            now[i] = v;
            if (now[0] !== null && now[1] !== null && now[0] > now[1]) now[1 - i] = null;
            setConfig({ filter: choose(ui.filter, f.id, now) });
          },
        },
        new Option(none, ''),
        ...f.steps.map((v) => new Option(f.show(v), String(v))),
      );
      return s;
    });
    controls.push(() => {
      const now = ends(f.id);
      lists.forEach((s, i) => (s.value = String(now[i] ?? '')));
    });
    return el(
      'div',
      { className: 'f' },
      el('span', { textContent: f.label }),
      el('div', { className: 'ends' }, lists[0], 'to', lists[1]),
    );
  };
  // What the colors mean: the steps of the scale, or the months of homes sold.
  function key(show: Show, list: SaleRecord[], newest: string): [color: string, text: string][] {
    if (show === 'sold') return newest ? legend(list, newest) : [];
    return lensOf(show).scale?.steps.map((s) => [s.color, s.text]) ?? [];
  }
  function drawFilters(list: SaleRecord[], show: Show) {
    const facts = knownHomes().flatMap((k) => k.rows),
      able = offered([...list, ...facts]),
      // One that is on stays, also where it can do nothing, or nobody could switch it off.
      filters = FILTERS.flatMap((f) => able.find((o) => o.id === f.id) ?? active().filter((a) => a.id === f.id)),
      kinds = JSON.stringify(filters.map((f) => [f.id, f.kind === 'choice' ? f.options.length : null]));
    if (kinds !== shape) {
      shape = kinds;
      controls = [];
      form.replaceChildren(...filters.map((f) => (f.kind === 'range' ? range(f) : choice(f))));
    }
    for (const f of controls) f();
    const none = FILTERS.filter((f) => !able.some((o) => o.id === f.id)).map((f) => f.label.toLowerCase());
    form.hidden = narrow.hidden = show === 'none' || !filters.length;
    lacking.hidden = show === 'none' || !none.length || !lacks;
    lacking.textContent = `Not in the open records here: ${none.join(', ')}.`;
  }
  function about(show: Show, list: SaleRecord[], newest: string) {
    if (show === 'sold') return newest && list.length ? howFresh(newest) : '';
    const { guess } = lensOf(show),
      source =
        show === 'year' || show === 'size' ? 'From open tax and building records. Gray homes are not in them.' : '';
    return guess ? `~ An estimate. ${guess}.` : source;
  }
  function draw() {
    if (box.hidden) return;
    const { list, newest } = known(),
      show = showing(ui),
      start = firstChoice();
    for (const r of rows) r.draw(show);
    add.hidden = myPlaces().length > 0 || !!lacks?.work;
    for (const { b, show: s, filter } of ready) {
      b.hidden = why(s) !== '';
      b.setAttribute('aria-pressed', String(s === show && same(filter, ui.filter)));
    }
    quick.hidden = ready.every((r) => r.b.hidden);
    places.forEach(([k, i]) => (i.checked = ui.types[k]));
    drawFilters(list, show);
    reset.disabled = same([ui.show, ui.filter, ui.listings], [start.show, start.filter, start.listings]);
    count.textContent = now.county && !all ? 'Looking for sales' : inWords(list, show);
    count.hidden = !count.textContent;
    note.textContent = about(show, list, newest);
    note.hidden = !note.textContent;
    const steps = key(show, list, newest),
      made = JSON.stringify(steps);
    scale.hidden = !steps.length;
    scale.setAttribute('aria-label', `Color by ${lensOf(show).over.toLowerCase()}`);
    if (scale.dataset.key !== made) {
      scale.dataset.key = made;
      scale.replaceChildren(
        ...steps.map(([c, t]) => {
          const i = el('i');
          i.style.background = c;
          return el('li', {}, i, t);
        }),
      );
    }
  }
  tell = draw;
  onEnter(() => {
    lacks = null;
    if (!box.hidden) look();
  });
  onFilter(draw);
  onConfig(draw);
  return { toggle };
}
