// "Around here" on the home card: one line about the census tract a home stands in, and a click opens the rest, with the county beside it.
// The line is as high before the numbers come as after, so nothing on the card moves. Race and ethnicity are behind a switch that is off
// until somebody turns it on. No number here says what is good or bad, and nothing is sorted by it: see docs/around-here.md.
import type { Point } from './types.ts';
import type { Group, Line, Numbers } from './people.ts';
import { setConfig, ui } from './config.ts';
import { countyAt } from './county.ts';
import { away, el, opener } from './home-parts.ts';
import { UNSURE, about, brief, ethnicGroups, ethnicity, groups, hasPeople, intro, people, tractAt } from './people.ts';
// The X of the card lies over the last 44 pixels of whatever is scrolled to the top. So this button ends before them, with its arrow in front.
const CSS = `#home #homepeople{margin:0;padding:0;border:0}#homepeople>button{position:relative;isolation:isolate;display:flex;align-items:center;width:calc(100% - 44px);min-height:26px;padding:3px 0 3px 18px;border:0;border-radius:0;background:none;color:var(--text);font:13px/20px var(--ui);letter-spacing:0;text-align:left;text-transform:none}#home #homepeople:not([hidden])+.near{margin-top:3px}#homepeople>button::before{content:"";position:absolute;inset:0 -44px 0 0;z-index:-1;pointer-events:none}#homepeople>:is(button:hover,[aria-expanded=true])::before{background:color-mix(in srgb,var(--text) 8%,transparent)}#homepeople>button:focus-visible{outline-offset:-2px}#homepeople .line{flex:1;min-width:0;height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#homepeople .line>span:first-child{color:var(--muted)}#homepeople .turn{position:absolute;left:6px;top:calc(50% - 6px);width:6px;height:6px;margin:0}#home #homepeople [aria-expanded=true] .turn{top:calc(50% - 2px);margin:0}
#home .more-people{padding:8px 18px 10px;font-size:13px;color:var(--muted)}#home .more-people :is(p,table)+p{margin-top:4px}#home .more-people table+p{margin-top:12px}#homepeople table{width:100%;margin-top:6px;border-collapse:collapse;color:var(--text);font:13px/18px var(--ui);letter-spacing:0}#homepeople :is(th,td){padding:3px 0;font-weight:400;text-align:left;vertical-align:top}#homepeople :is(th,td)+:is(th,td){padding-left:10px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}#homepeople thead :is(th,td),#homepeople td:last-child,#homepeople small{color:var(--muted)}#homepeople small{font-size:12px}#homepeople tbody>:first-child>th{padding-top:10px;font-weight:600}
#homepeople .bar{position:relative;display:block;height:5px;margin:2px 0 1px;background:color-mix(in srgb,var(--text) 12%,transparent)}#homepeople .bar>*{position:absolute;top:0;bottom:0;left:0;background:color-mix(in srgb,var(--text) 62%,transparent)}#homepeople .bar>.there{top:-2px;bottom:-2px;width:2px;margin-left:-1px;background:var(--text)}
#homepeople label{display:flex;align-items:center;gap:10px;min-height:44px;margin-top:8px;color:var(--text)}@media(max-width:700px){#homepeople>button{min-height:40px}}`;
let worn = false,
  count = 0;
const p = (...k: (Node | string)[]) => el('p', {}, ...k);
// How long, and where the county is on the same scale. Only for the eye: the numbers stand beside it.
function bar({ bar: here, mark: there }: Line) {
  if (here === null) return null;
  const long = el('span'),
    line = there === null ? null : el('span', { className: 'there' });
  long.style.width = `${Math.min(100, here)}%`;
  if (line) line.style.left = `${Math.min(100, there ?? 0)}%`;
  return el('span', { className: 'bar', ariaHidden: 'true' }, long, line);
}
const row = (l: Line) =>
  el(
    'tr',
    {},
    el('th', { scope: 'row' }, l.label, bar(l)),
    el('td', {}, l.here, l.margin && el('small', {}, ` ${l.margin}`)),
    el('td', {}, l.there),
  );
const table = (ariaLabel: string, all: Group[]) =>
  el(
    'table',
    { ariaLabel },
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('td'),
        el('th', { scope: 'col', textContent: 'Here' }),
        el('th', { scope: 'col', textContent: 'County' }),
      ),
    ),
    ...all.map((g) =>
      el(
        'tbody',
        {},
        el('tr', {}, el('th', { scope: 'rowgroup', colSpan: 3, textContent: g.title })),
        ...g.lines.map(row),
      ),
    ),
  );
const from = (d: Numbers, what: string) =>
  p(`${what}: `, away(d.source, d.url), `, five-year averages, ${d.years}. Public domain.`);
// The switch and what it opens. Its file is not asked for before.
function ethnicPart(code: string, tract: string) {
  const box = el('input', { type: 'checkbox', checked: ui.ethnicity }),
    body = el('div', { id: `ethnicity-of${count}` }),
    law = p(
      'US fair housing law forbids choosing or refusing buyers and renters by race, color or national origin. These numbers are about an area, never about a home or the people in it.',
    );
  box.setAttribute('role', 'switch');
  box.setAttribute('aria-controls', body.id);
  law.id = `law-of${count}`;
  box.setAttribute('aria-describedby', law.id);
  let turn = 0;
  const fill = async () => {
    const mine = ++turn;
    body.replaceChildren();
    if (!ui.ethnicity) return;
    body.append(p('Looking\u2026'));
    const d = await ethnicity(code);
    if (mine !== turn) return;
    body.replaceChildren(
      ...(d?.places.includes(tract)
        ? [
            table('Race and ethnicity in this area', ethnicGroups(d, tract)),
            from(d, 'Race and ethnicity, in the categories of the Census, table B03002'),
          ]
        : [p('Not known for this area.')]),
    );
  };
  box.onchange = () => {
    setConfig({ ethnicity: box.checked });
    void fill();
  };
  void fill();
  return [el('label', {}, box, 'Race and ethnicity, from the US Census'), law, body];
}
export function peoplePart(spot: Point) {
  if (!worn) document.head.append(el('style', { textContent: CSS }));
  worn = true;
  const text = el('span', { textContent: 'Looking\u2026' }),
    more = el('div', { className: 'more-people', id: `people-of${++count}` }),
    line = el('span', { className: 'line' }, el('span', { textContent: 'Around here: ' }), text),
    button = el('button', { type: 'button', disabled: true }, el('span', { className: 'turn' }), line),
    root = el('section', { className: 'near', id: 'homepeople', ariaLabel: 'The area around this home' }, button, more);
  let open = () => {
    // nothing to show yet
  };
  opener(button, more, (is) => {
    if (!is) return;
    open();
    more.scrollIntoView({ block: 'nearest' });
    button.scrollIntoView({ block: 'nearest' }); // it is longer than the card, and its start counts
  })(false);
  const fill = async () => {
    const code = countyAt(...spot);
    // Known from the list of files, before the card is painted.
    if (!(await hasPeople(code))) {
      root.hidden = true;
      return;
    }
    const d = await people(code),
      t = d && tractAt(d, ...spot);
    if (!d || !t) {
      text.textContent = d ? UNSURE : 'did not load';
      return;
    }
    for (const words of brief(d, t.name)) {
      text.textContent = words;
      if (line.scrollWidth <= line.clientWidth) break;
    }
    button.disabled = false;
    // Made when it is opened for the first time, and so is the question for what is switched on in it.
    open = () => {
      open = () => {
        // it is there
      };
      more.append(
        p(intro(d, t)),
        table('The area and its county', groups(d, t.name)),
        p(
          `${about(d, t)} 9 times in 10 the true number is within the margin. Not known: the Census is too unsure. Children are those under 18. The thin line on a bar is the county.`,
        ),
        from(d, 'Source'),
        ...ethnicPart(code, t.name),
      );
    };
  };
  void fill();
  return root;
}
