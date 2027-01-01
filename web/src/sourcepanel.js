// One switch for each source this place has, and what it really downloaded. In "What covers this place", and in the small panel that stays open while riding.
import { net } from './net.js';
import { sourcesHere } from './files.js';
import { onConfig } from './config.js';
import { on, turn, bones, everything } from './sources.js';
const el = (t, p = {}, ...k) => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
export const size = (n) =>
  !n ? '' : n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`;
// open() says whether anyone can see it: only then are the bytes counted again.
export async function switches(open, name = 'src-') {
  const list = await sourcesHere(),
    note = el('p'),
    rows = list.map((s) => {
      const i = el('input', {
          type: 'checkbox',
          id: name + s.id,
          disabled: !!s.base,
          onchange: () => turn(s.id, i.checked),
        }),
        n = el('output');
      return {
        s,
        i,
        n,
        li: el(
          'li',
          {},
          el(
            'label',
            {},
            i,
            el('span', {}, s.name, el('small', { textContent: s.by + (s.base ? '. Always on.' : '') })),
            n,
          ),
        ),
      };
    });
  const update = () => {
    note.textContent = `${rows.filter((r) => on(r.s.id)).length} of ${rows.length} on. What is off is not downloaded. Where we can, the city shows an estimate instead. P switches street details and everything estimated close by. The sizes are what this visit has downloaded.`;
    for (const r of rows) {
      r.i.checked = on(r.s.id);
      r.n.textContent = size(net.by[r.s.id]);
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
