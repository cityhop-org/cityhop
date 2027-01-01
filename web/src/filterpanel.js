// The filter panel: what is shown, from every source, in one place. Loaded with the first click on its button. It is built from the list in
// filter.js, so a new filter needs no code here.
import { ui, setConfig, onConfig } from './config.js';
import { homes } from './files.js';
import { county, TOWNS, town } from './town.js';
import { tiles } from './world.js';
import { onSource } from './sources.js';
import { TYPES } from './place-types.js';
import { AGES, active, choose, colourOf, newestSale, offered, onFilter, passes, records } from './filter.js';
import { when } from './sold.js';
const el = (t, p = {}, ...k) => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k.filter((k) => k != null && k !== false));
  return e;
};
// Every sale known here. A county's come in one file; New York's come with the squares around the rider.
let all = null;
const fill = () =>
  homes().then((d) => {
    all = Object.values(d.squares || {}).flatMap((l) => records(l));
    tell();
  });
if (county) {
  fill();
  onSource('sold', fill);
}
const known = () => (county ? all || [] : [...tiles.values()].flatMap((t) => (t.sold || []).flatMap((b) => b.records)));
let tell = () => {};
export const tally = (n, of, where) =>
  !of ? '' : `${n.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} sales ${where}`;
// The first month of each step of the scale that this place has sales in: [[colour, "Sep 2026 on"], ...].
export function legend(list, newest) {
  if (!list.length) return [];
  const oldest = list.reduce((m, r) => (r.month < m ? r.month : m), newest),
    back = (n) => {
      const t = +newest.slice(0, 4) * 12 + +newest.slice(5, 7) - 1 - n;
      return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
    };
  let from = 0;
  const out = [];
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
export function filterPanel(button) {
  const count = el('p', { className: 'n' }),
    note = el('p', { className: 'src' }),
    scale = el('ol', { className: 'ages' }),
    form = el('div'),
    reset = el('button', { type: 'button', textContent: 'Reset', onclick: () => setConfig({ filter: {} }) }),
    title = el('h2', { id: 'filtert', textContent: 'Filter homes', tabIndex: -1 });
  const sold = el('input', { type: 'checkbox', onchange: () => setConfig({ listings: sold.checked }) }),
    places = Object.entries(TYPES)
      .filter(([k]) => k !== 'home' && k !== 'building')
      .map(([k, [name]]) => {
        const i = el('input', { type: 'checkbox', onchange: () => setConfig({ types: { [k]: i.checked } }) });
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
      onclick: () => toggle(false),
    }),
    title,
    el(
      'div',
      { className: 'in' },
      el('label', { className: 'on' }, sold, 'Show homes sold'),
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
  scale.setAttribute('aria-label', 'Colour by when it sold');
  document.getElementById('go').after(box);
  // Keys used in the panel must not drive the ride, and Escape closes it.
  box.onkeydown = (e) => {
    if (e.key === 'Escape') {
      toggle(false);
      button.focus();
    }
    e.stopPropagation();
  };
  let shape = '',
    controls = [];
  const choice = (f) => {
    const own = [[null, 'Any'], ...f.options].map(([v, t]) => [
        v,
        el('button', {
          type: 'button',
          textContent: t,
          onclick: () => setConfig({ filter: choose(ui.filter, f.id, v) }),
        }),
      ]),
      g = el('div', { className: 'chips' }, ...own.map((o) => o[1]));
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', f.label);
    controls.push(() => own.forEach(([v, b]) => b.setAttribute('aria-pressed', (ui.filter[f.id] ?? null) === v)));
    return el('div', { className: 'f' }, el('span', { textContent: f.label }), g);
  };
  const range = (f) => {
    const ends = ['No min', 'No max'].map((none, i) => {
      const s = el(
        'select',
        {
          ariaLabel: `${f.label}, ${i ? 'highest' : 'lowest'}`,
          onchange: () => {
            const v = s.value === '' ? null : +s.value,
              now = [...(ui.filter[f.id] || [null, null])];
            now[i] = v;
            if (now[0] !== null && now[1] !== null && now[0] > now[1]) now[1 - i] = null;
            setConfig({ filter: choose(ui.filter, f.id, now) });
          },
        },
        new Option(none, ''),
        ...f.steps.map((v) => new Option(f.show(v), v)),
      );
      return s;
    });
    controls.push(() => ends.forEach((s, i) => (s.value = ui.filter[f.id]?.[i] ?? '')));
    return el(
      'div',
      { className: 'f' },
      el('span', { textContent: f.label }),
      el('div', { className: 'ends' }, ends[0], 'to', ends[1]),
    );
  };
  function draw() {
    if (box.hidden) return;
    const list = known(),
      filters = offered(list),
      none = !list.length,
      now = JSON.stringify(filters.map((f) => [f.id, f.options?.length]));
    if (now !== shape) {
      shape = now;
      controls = [];
      form.replaceChildren(...filters.map((f) => (f.kind === 'range' ? range(f) : choice(f))));
    }
    const waiting = county && !all,
      newest = newestSale();
    sold.checked = ui.listings;
    sold.parentElement.hidden = none;
    controls.forEach((f) => f());
    places.forEach(([k, i]) => (i.checked = ui.types[k]));
    form.hidden = none || !ui.listings;
    scale.hidden = form.hidden;
    reset.disabled = !active().length;
    count.textContent = waiting
      ? 'Looking for sales'
      : none
        ? 'No public sales records here yet.'
        : ui.listings
          ? tally(
              list.filter((r) => passes(r)).length,
              list.length,
              county ? `in ${TOWNS[town].name}` : 'in the streets around you',
            )
          : 'Homes sold are hidden.';
    note.textContent = none
      ? ''
      : `Newest record: ${when(newest)}. \u201cSold within\u201d counts back from that month.`;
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
    button.setAttribute('aria-expanded', open);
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
