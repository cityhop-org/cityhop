// The school district of a home, as a part of its card, and whether another one is close. Asks for its small file when a card opens.
// It is as high before the answer as after it: two lines, whatever they say. So nothing on the card moves when the words come.
import type { Point } from './types.ts';
import { countyAt } from './county.ts';
import { districts, hasDistricts, served, words } from './districts.ts';
import { away, el, opener } from './home-parts.ts';
const CSS = `#home .beside{position:relative;min-height:0;padding:0;border:0;background:none;color:var(--muted);font:13px/20px var(--ui);letter-spacing:0;text-transform:none;white-space:nowrap;text-decoration:underline;text-underline-offset:3px}#home .beside::after{content:'';position:absolute;inset:-12px -6px}#home .beside:is(:hover,[aria-expanded=true]){color:var(--text)}#home .district{height:20px;padding:0 18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#home .district+.district{font-size:13px;color:var(--muted)}#home .district.too{font-size:14px;color:var(--text)}#home .more-district{padding:6px 18px 0;font-size:13px}#home .more-district p+p{margin-top:4px;color:var(--muted)}`;
let worn = false,
  count = 0;
export function districtPart([x, y]: Point) {
  if (!worn) document.head.append(el('style', { textContent: CSS }));
  worn = true;
  const title = el('h3', { textContent: 'School district' }),
    first = el('p', { className: 'district', textContent: 'Looking\u2026' }),
    second = el('p', { className: 'district', textContent: '\u00a0' }),
    button = el('button', { type: 'button', className: 'beside', hidden: true }),
    more = el('div', { className: 'more-district', id: `district${++count}` }),
    root = el(
      'section',
      { className: 'near', id: 'homedistrict' },
      el('div', { className: 'top' }, title, button),
      first,
      second,
      more,
    );
  opener(button, more)(false);
  const fill = async () => {
    const code = countyAt(x, y);
    // Known from the list of files, before the card is painted. What nobody has is left out of a card.
    if (!(await hasDistricts(code))) {
      root.hidden = true;
      return;
    }
    const d = await districts(code),
      s = d && served(d, x, y);
    if (!s?.own.length || !d) {
      first.textContent = 'Not known for this home';
      return;
    }
    const w = words(s, d.year);
    title.textContent = w.title;
    first.textContent = first.title = w.lines[0];
    second.textContent = second.title = w.lines[1];
    second.classList.toggle('too', s.own.length > 1);
    button.textContent = w.near || 'About';
    button.hidden = false;
    more.append(
      el('p', { textContent: w.more }),
      el('p', {}, 'Source: ', away(d.source, d.url), `, school year ${d.year}`),
    );
  };
  void fill();
  return root;
}
