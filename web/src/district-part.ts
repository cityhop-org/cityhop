// The school district of a home, as a part of its card, and whether another one is close. Asks for its small file when a card opens.
import type { Point } from './types.ts';
import { countyAt } from './county.ts';
import { districts, served, words } from './districts.ts';
import { away, el } from './home-parts.ts';
export function districtPart([x, y]: Point) {
  const title = el('h3', { textContent: 'School district' }),
    say = el('p', { className: 'say', textContent: 'Looking\u2026' }),
    hint = el('p', { className: 'say', hidden: true }),
    from = el('small'),
    root = el(
      'section',
      { className: 'near', id: 'homedistrict' },
      el('div', { className: 'top' }, title, from),
      say,
      hint,
    );
  void districts(countyAt(x, y)).then((d) => {
    root.hidden = true; // on a card, what is not known is left out
    if (!d) return;
    const s = served(d, x, y);
    if (!s.own.length) return;
    root.hidden = false;
    const w = words(s);
    title.textContent = w.title;
    say.textContent = w.names;
    hint.textContent = w.hint;
    hint.hidden = !w.hint;
    from.append(away(`NCES, ${d.year}`, d.url, { title: `${d.source}. Opens a new tab` }));
  });
  return root;
}
