// One switch for each source this place has, and what it really downloaded. In "What covers this place", and in the small panel that stays open while riding.
import { net } from './net.js';
import { objects, sourcesHere } from './files.js';
import { me } from './rider.js';
import { onConfig } from './config.js';
import { on, turn, bones, everything } from './sources.js';
const el = (t, p = {}, ...k) => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
export const size = (n) =>
  !n ? '' : n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`;
// How far the closest thing on the street is, in metres: {squares} as in street-objects.js. Infinity when there is none.
export const closest = ({ squares }, x, y, side = 512) =>
  Object.entries(squares).reduce((best, [key, list]) => {
    const [i, j] = key.split('_').map(Number);
    return list.reduce((d, [, a, b]) => Math.min(d, Math.hypot(i * side + a / 10 - x, j * side + b / 10 - y)), best);
  }, Infinity);
// Few streets have them, so a switch that changes nothing in view says where the closest one is.
export const whereabouts = (far) =>
  far < 120 || far === Infinity
    ? ''
    : `. None close by: the nearest is ${far < 800 ? `${Math.round((far * 3.281) / 50) * 50} ft` : `${(far / 1609).toFixed(1)} mi`} away`;
// open() says whether anyone can see it: only then are the bytes counted again.
export async function switches(open, name = 'src-') {
  const list = await sourcesHere(),
    note = el('p'),
    rows = list.map((s) => {
      const i = el('input', {
          type: 'checkbox',
          id: name + s.id,
          onchange: () => turn(s.id, i.checked),
        }),
        n = el('output');
      return {
        s,
        i,
        n,
        // The map itself has no switch: without streets and buildings there is no city.
        li: s.base
          ? el(
              'li',
              { className: 'fixed' },
              el('span', {}, s.name, el('small', { textContent: s.by + '. The city itself, always there.' })),
              n,
            )
          : el('li', {}, el('label', {}, i, el('span', {}, s.name, el('small', { textContent: s.by })), n)),
      };
    });
  let street = null,
    asked = false;
  const update = () => {
    if (!asked && on('objects') && open() && rows.some((r) => r.s.id === 'objects')) {
      asked = true;
      objects().then((d) => (street = d));
    }
    const own = rows.filter((r) => !r.s.base);
    note.textContent = `${own.filter((r) => on(r.s.id)).length} of ${own.length} on. What is off is not downloaded. P switches all small street details at once.`;
    for (const r of rows) {
      r.i.checked = on(r.s.id);
      r.n.textContent = size(net.by[r.s.id]);
      if (r.s.id === 'objects' && on('objects') && street)
        r.li.querySelector('small').textContent = r.s.by + whereabouts(closest(street, me.x, me.y));
    }
  };
  onConfig(update);
  setInterval(() => open() && update(), 1000);
  return {
    update,
    root: el(
      'section',
      {},
      el('h3', { textContent: 'Switch sources on and off' }),
      note,
      el(
        'div',
        { className: 'pick' },
        el('button', { type: 'button', textContent: 'Only the bones', onclick: bones }),
        el('button', { type: 'button', textContent: 'Everything', onclick: everything }),
      ),
      el('ul', { className: 'sources' }, ...rows.map((r) => r.li)),
    ),
  };
}
// The panel beside the search box: the same switches, with the city in view.
export async function layerPanel(button) {
  const shown = await switches(() => !box.hidden, 'lay-'),
    title = shown.root.querySelector('h3');
  title.replaceWith(el('h2', { id: 'layert', textContent: 'Map layers', tabIndex: -1 }));
  const box = el(
    'aside',
    { id: 'layered', className: 'p side', hidden: true },
    el('button', {
      type: 'button',
      className: 'x',
      textContent: '\u00d7',
      title: 'Close',
      ariaLabel: 'Close the map layers',
      onclick: () => toggle(false),
    }),
    shown.root,
  );
  box.setAttribute('aria-labelledby', 'layert');
  document.getElementById('go').after(box);
  // Keys used in the panel must not drive the ride, and Escape closes it. L closes what L opened.
  box.onkeydown = (e) => {
    if (e.key === 'Escape' || e.key.toLowerCase() === 'l') {
      toggle(false);
      button.focus();
    }
    e.stopPropagation();
  };
  function toggle(open = box.hidden) {
    box.hidden = !open;
    button.setAttribute('aria-expanded', open);
    if (open) {
      shown.update();
      box.querySelector('h2').focus({ preventScroll: true });
    }
  }
  return { toggle };
}
