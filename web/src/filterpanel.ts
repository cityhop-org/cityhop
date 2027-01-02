// The filter panel: what is shown, from every source, in one place. Loaded with the first click on its button. It is built from the list in
// filter.ts, so a new filter needs no code here.
import { rideOn } from './keys.ts';
import type { SaleRecord } from './formats.ts';
import type { Choice, Range as Span } from './filter.ts';
import { ui, setConfig, onConfig } from './config.ts';
import { homes } from './files.ts';
import { TOWNS, town } from './town.ts';
import { now, onEnter } from './county.ts';
import { tiles } from './world.ts';
import { onSource } from './sources.ts';
import { TYPES } from './place-types.ts';
import { AGES, active, choose, colourOf, months, newestSale, offered, onFilter, passes, records } from './filter.ts';
import { when } from './sold.ts';
const el = <K extends keyof HTMLElementTagNameMap>(
  t: K,
  p: Partial<HTMLElementTagNameMap[K]> = {},
  ...k: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
// Every sale known here. A county's come in one file; New York's come with the squares around the rider.
let all: SaleRecord[] | null = null;
let tell = () => {
  // nothing to draw until there is a panel
};
const fill = () =>
  homes().then((d) => {
    all = Object.values(d.squares || {}).flatMap((l) => records(l));
    tell();
  });
if (now.county) void fill();
onSource('sold', () => void fill());
onEnter(() => void fill());
const known = (): SaleRecord[] =>
  now.county ? all || [] : [...tiles.values()].flatMap((t) => (t.sold || []).flatMap((b) => b.records));
export const tally = (n: number, of: number, where: string) =>
  !of ? '' : `${n.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} sales ${where}`;
// How many of these sales show, or why none do.
function inWords(list: SaleRecord[]) {
  if (!list.length) return 'No public sales records here yet.';
  if (!ui.listings) return 'Homes sold are hidden.';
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
export function filterPanel(button: HTMLElement) {
  const count = el('p', { className: 'n' }),
    note = el('p', { className: 'src' }),
    scale = el('ol', { className: 'ages' }),
    form = el('div'),
    reset = el('button', {
      type: 'button',
      textContent: 'Reset',
      onclick: () => {
        setConfig({ filter: {} });
      },
    }),
    title = el('h2', { id: 'filtert', textContent: 'Filter homes', tabIndex: -1 });
  const sold: HTMLInputElement = el('input', {
      type: 'checkbox',
      onchange: () => {
        setConfig({ listings: sold.checked });
      },
    }),
    show = el('label', { className: 'on' }, sold, 'Show homes sold'),
    places = Object.entries(TYPES)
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
  const box = el(
    'aside',
    { id: 'filter', className: 'p', hidden: true },
    el('button', {
      type: 'button',
      className: 'x',
      textContent: '\u00d7',
      title: 'Close',
      ariaLabel: 'Close the filters',
      onclick: () => {
        toggle(false);
      },
    }),
    title,
    el(
      'div',
      { className: 'in' },
      show,
      count,
      scale,
      form,
      note,
      el(
        'p',
        { className: 'src' },
        el('b', { textContent: 'For sale and for rent: ' }),
        'not in yet. They belong to listing services and need an agreement first.',
      ),
      el(
        'details',
        {},
        el('summary', { textContent: 'Places' }),
        el('div', { className: 'places' }, ...places.map((p) => p[2])),
      ),
    ),
    el('footer', {}, reset),
  );
  box.setAttribute('aria-labelledby', 'filtert');
  count.setAttribute('aria-live', 'polite');
  scale.setAttribute('aria-label', 'Color by when it sold');
  document.getElementById('go')?.after(box);
  rideOn(box);
  box.onkeydown = (e) => {
    if (e.key === 'Escape') {
      toggle(false);
      button.focus();
      e.stopPropagation();
    }
  };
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
  function draw() {
    if (box.hidden) return;
    const list = known(),
      filters = offered(list),
      none = !list.length,
      kinds = JSON.stringify(filters.map((f) => [f.id, f.kind === 'choice' ? f.options.length : null]));
    if (kinds !== shape) {
      shape = kinds;
      controls = [];
      form.replaceChildren(...filters.map((f) => (f.kind === 'range' ? range(f) : choice(f))));
    }
    const waiting = now.county && !all,
      newest = newestSale();
    sold.checked = ui.listings;
    show.hidden = none;
    for (const f of controls) f();
    places.forEach(([k, i]) => (i.checked = ui.types[k]));
    form.hidden = none || !ui.listings;
    scale.hidden = form.hidden;
    reset.disabled = !active().length;
    count.textContent = waiting ? 'Looking for sales' : inWords(list);
    note.textContent = none ? '' : howFresh(newest);
    note.hidden = none || !ui.listings;
    const key = legend(list, newest),
      made = JSON.stringify(key);
    if (scale.dataset.key !== made) {
      scale.dataset.key = made;
      scale.replaceChildren(
        ...key.map(([c, t]) => {
          const i = el('i');
          i.style.background = c;
          return el('li', {}, i, t);
        }),
      );
    }
  }
  let poll = 0;
  function toggle(open = box.hidden) {
    box.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    clearInterval(poll);
    if (open) {
      draw();
      title.focus({ preventScroll: true });
      poll = setInterval(draw, 1000);
    }
  }
  tell = draw;
  onFilter(draw);
  onConfig(draw);
  return { toggle };
}
