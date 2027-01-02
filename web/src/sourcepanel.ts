// One switch for each source this place has, and what it really downloaded. In "What covers this place", and in the small panel that stays open while riding.
import type { ObjectsFile } from './formats.ts';
import { net } from './net.ts';
import { objects, sourcesHere, sourcesMissing } from './files.ts';
import { me } from './rider.ts';
import { onConfig } from './config.ts';
import { BURNED, FLOODED, legend } from './risk-paint.ts';
import { SHADES, on, turn, bones, everything } from './sources.ts';
import type { Source } from './sources.ts';
import { onJoin } from './county.ts';
import { KINDS, switchOf } from './areas.ts';
import { sample } from './border-looks.ts';
import { el } from './element.ts';
import { panel } from './panel.ts';
export function size(n: number | undefined) {
  if (!n) return '';
  return n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`;
}
// How far the closest thing on the street is, in metres: {squares} as in street-objects.ts. Infinity when there is none.
export const closest = ({ squares }: Pick<ObjectsFile, 'squares'>, x: number, y: number, side = 512) =>
  Object.entries(squares).reduce((best, [key, list]) => {
    const [i, j] = key.split('_').map(Number);
    return list.reduce((d, [, a, b]) => Math.min(d, Math.hypot(i * side + a / 10 - x, j * side + b / 10 - y)), best);
  }, Infinity);
// Few streets have them, so a switch that changes nothing in view says where the closest one is.
export const whereabouts = (far: number) =>
  far < 120 || far === Infinity
    ? ''
    : `. None close by: the nearest is ${far < 800 ? `${Math.round((far * 3.281) / 50) * 50} ft` : `${(far / 1609).toFixed(1)} mi`} away`;
// open() says whether anyone can see it: only then are the bytes counted again.
export async function switches(open: () => boolean, name = 'src-') {
  const note = el('p'),
    rowOf = (s: Source) => {
      const i: HTMLInputElement = el('input', {
          type: 'checkbox',
          id: name + s.id,
          onchange: () => {
            turn(s.id, i.checked);
          },
        }),
        n = el('output'),
        kind = KINDS.find((k) => switchOf(k) === s.id);
      if (kind) n.append(sample(kind)); // how that line looks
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
    };
  let rows = (await sourcesHere()).map(rowOf);
  // The lines have a part of their own, first: they are about the whole picture.
  const all = el('ul', { className: 'sources' }),
    lines = el('ul', { className: 'sources' }),
    shades = el('ul', { className: 'sources' });
  const risky = el('h3', { textContent: 'Flood and wildfire' }),
    key = el('div'); // what the patterns mean, in full, once one of them is on
  const fill = () => {
    all.replaceChildren(...rows.filter((r) => !r.s.line && !r.s.shade).map((r) => r.li));
    shades.replaceChildren(...rows.filter((r) => r.s.shade).map((r) => r.li));
    risky.hidden = shades.hidden = key.hidden = !shades.childElementCount;
    lines.replaceChildren(...rows.filter((r) => r.s.line).map((r) => r.li));
  };
  fill();
  let street: ObjectsFile | null = null,
    asked = false;
  const update = () => {
    if (!asked && on('objects') && open() && rows.some((r) => r.s.id === 'objects')) {
      asked = true;
      void objects().then((d) => (street = d));
    }
    const own = rows.filter((r) => !r.s.base);
    note.textContent = `${own.filter((r) => on(r.s.id)).length} of ${own.length} on. What is off is not downloaded. P switches all small street details at once.`;
    const shown = SHADES.filter((id) => on(id) && rows.some((r) => r.s.id === id)).join(' ');
    if (key.dataset.shown !== shown) {
      key.dataset.shown = shown;
      key.replaceChildren(
        ...(shown
          ? [legend(shown.includes('flood') ? FLOODED : null, shown.includes('fire') ? BURNED : null, false)]
          : []),
      );
    }
    for (const r of rows) {
      r.i.checked = on(r.s.id);
      if (!r.s.line) r.n.textContent = size(net.by[r.s.id]);
      if (r.s.id === 'objects' && on('objects') && street) {
        const by = r.li.querySelector('small');
        if (by) by.textContent = r.s.by + whereabouts(closest(street, me.x, me.y));
      }
    }
  };
  onConfig(update);
  // A county next door can have others.
  onJoin(() => {
    void sourcesHere().then((list) => {
      rows = list.map(rowOf);
      fill();
      asked = false;
      update();
    });
  });
  setInterval(() => {
    if (open()) update();
  }, 1000);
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
      el('h3', { textContent: 'Lines where areas end' }),
      lines,
      risky,
      shades,
      key,
      el('h3', { textContent: 'What the city is made of' }),
      all,
    ),
  };
}
// The panel beside the search box: the same switches, with the city in view.
export async function layerPanel(button: HTMLElement) {
  // switches() asks this at once, before there is a box.
  let visible = false;
  const shown = await switches(() => visible, 'lay-'),
    absent = el('div');
  shown.root.querySelector('h3')?.remove(); // the panel has a title of its own
  shown.root.append(absent);
  const list = async () => {
    const missing = await sourcesMissing();
    absent.hidden = !missing.length;
    absent.replaceChildren(
      el('h3', { textContent: 'Not in this area yet' }),
      el(
        'ul',
        { className: 'sources missing' },
        ...missing.map((s) =>
          el('li', { className: 'fixed' }, el('span', {}, s.name, el('small', { textContent: s.by }))),
        ),
      ),
    );
  };
  await list();
  onJoin(() => void list());
  return panel(
    {
      id: 'layered',
      title: 'Map layers',
      what: 'the map layers',
      button,
      className: 'side',
      letter: 'l',
      changed(open) {
        visible = open;
        if (open) shown.update();
      },
    },
    shown.root,
  );
}
