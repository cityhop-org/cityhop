// The panel that a click on a line or its sign opens: both sides beside each other, in the same words and the same size. What is the same on both
// is said once. Loaded with the first click, and its styles with it. both-sides.ts finds the facts.
import type { Crossed, Facts, Taught } from './both-sides.ts';
import type { Child } from './element.ts';
import { MILE, bothSides, named } from './both-sides.ts';
import { COLOURS, sample } from './border-looks.ts';
import { ui } from './config.ts';
import { el } from './element.ts';
import { away } from './home-parts.ts';
import { panel } from './panel.ts';
import { dollars } from './prices.ts';
import { money, when } from './sold.ts';
const CSS = `
#sides{zoom:var(--k,1);position:fixed;z-index:2;right:16px;top:70px;width:min(380px,calc(100vw - 24px));max-height:calc((100vh - 150px)/var(--k,1));overflow:auto;padding:0;font-size:13px;line-height:1.45}
#sides h2{margin:0;padding:13px 48px 8px 16px;font:600 16px/1.35 var(--ui);letter-spacing:0;text-transform:none;color:var(--text);outline:0}
#sides table{width:100%;border-collapse:collapse;table-layout:fixed}#sides :is(td,th){padding:0 8px 9px 16px;text-align:left;vertical-align:top;font-weight:400;overflow-wrap:anywhere}#sides td+td,#sides thead th+th{padding:0 16px 9px 8px;border-left:1px solid var(--line)}
#sides thead small{display:block;color:var(--muted);font-weight:400}#sides thead th{font-weight:600;white-space:pre-line}#sides .line td{padding:0 0 4px}#sides .line svg{display:block;width:100%;height:4px;stroke:var(--c);stroke-width:2.5}[data-theme=simple] #sides .line svg{stroke:#0f8a63}
#sides tbody th{padding:9px 16px 2px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}#sides td b{display:block;font:600 16px/1.4 var(--data);font-variant-numeric:tabular-nums}#sides td small{display:block;font-size:12px;color:var(--muted)}#sides td p{margin:0 0 5px}#sides td .name{font-weight:600}
#sides .body>p{margin:0;padding:9px 16px 0;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}#sides .body>p+p{padding-top:4px;border:0}#sides .body>p:last-child{padding-bottom:13px}#sides a{color:inherit}#sides .busy{min-height:180px}
#sides:not([hidden])~#compass{visibility:hidden}
@media(min-width:1091px){#sides:not([hidden])~#help{display:none}body:has(#sides:not([hidden])) #home{right:412px}}
@media(max-width:1090px){#sides{top:auto;bottom:70px;max-height:calc((100vh - 90px)/var(--k,1))}body:has(#sides:not([hidden])) #home{display:none}}
@media(max-width:700px){#sides{left:12px;right:12px;width:auto;max-height:58vh}#sides:not([hidden])~:is(#fly,#foot,#corner){display:none}}
`;
// One thing that is compared: the same text on both sides is shown once, over both columns.
interface Row {
  label: string;
  cells: [Child[], Child[]];
}
const big = (text: string) => el('b', { textContent: text }),
  small = (text: string) => el('small', { textContent: text }),
  NONE = 'Not known',
  month = (m: string) => (/^\d{4}-(0\d|1[0-2])$/.test(m) ? when(m) : m), // a school year such as 2025-26 is none
  count = (n: number, one: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : `${one}s`}`,
  mile = () => (ui.units === 'mph' ? 'a mile' : `${(MILE / 1000).toFixed(1)} km`);
function typicalCell({ zip, tract }: Facts): Child[] {
  const parts = [
    zip?.value && big(dollars(zip.value)),
    zip?.value && small(`in zip ${zip.name}`),
    zip?.rent && small(`rent ${dollars(zip.rent)} a month`),
    tract?.value && small(`${dollars(tract.value)} right here`),
  ].filter((c) => typeof c === 'object' && c !== null);
  return parts.length ? parts : [small(NONE)];
}
function soldCell({ sold: s, unsold }: Facts): Child[] {
  if (!s) return [small(unsold)];
  const time = small(`${when(s.from)} to ${when(s.to)}`);
  if (!s.n) return [small('None on record'), time];
  return [
    big(s.middle === null ? count(s.n, 'home') : money(s.middle)),
    s.middle !== null && small(`middle of ${count(s.n, 'home')}`),
    time,
  ];
}
function districtCell({ districts: list }: Facts): Child[] {
  if (!list.length) return [small(NONE)];
  return list.map((d: Taught) =>
    el(
      'p',
      {},
      el('span', { className: 'name', textContent: d.name }),
      list.length > 1 && small(`Grades ${d.grades}`),
      d.schools > 0 && small(count(d.schools, 'school')),
      d.pupils > 0 && small(count(d.pupils, 'student')),
      d.ratio !== null && small(`${Math.round(d.ratio)} per teacher`),
    ),
  );
}
function schoolCell({ closest }: Facts): Child[] {
  if (!closest.length) return [small(NONE)];
  const about = (s: Facts['closest'][number]) =>
    [s.grades, s.facts.split(' \u00b7 ').find((t) => t.endsWith('per teacher'))].filter(Boolean).join(', ');
  return closest.map((s) => el('p', {}, s.name, small(about(s))));
}
// Every row, for [there, here]. A row that says nothing on either side is left out.
export function rows([a, b]: [Facts, Facts]): Row[] {
  const row = (label: string, known: (x: Facts) => unknown, cell: (x: Facts) => Child[]): Row[] =>
    known(a) || known(b) ? [{ label, cells: [cell(a), cell(b)] }] : [];
  return [
    ...row('Typical home', (x) => x.zip?.value ?? x.tract?.value, typicalCell),
    ...row(`Homes sold within ${mile()}, on each side`, (x) => x.sold, soldCell),
    ...row('School district, and its schools in this county', (x) => x.districts.length, districtCell),
    ...row('Its closest schools, students per teacher', (x) => x.closest.length, schoolCell),
  ];
}
const textOf = (cell: Child[]) => el('div', {}, ...cell).textContent;
const tr = ({ label, cells }: Row) => {
  const same = textOf(cells[0]) === textOf(cells[1]);
  return [
    el(
      'tr',
      {},
      el('th', { colSpan: 2, scope: 'rowgroup', textContent: same ? `${label}, the same on both sides` : label }),
    ),
    el('tr', {}, ...(same ? [el('td', { colSpan: 2 }, ...cells[0])] : cells.map((c) => el('td', {}, ...c)))),
  ];
};
function table(kind: Crossed['kind'], facts: [Facts, Facts]) {
  const { only, same } = named(facts),
    line = el('td', { colSpan: 2 });
  line.style.setProperty('--c', COLOURS[kind]);
  line.append(sample(kind));
  return [
    el(
      'table',
      {},
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          el('th', { scope: 'col' }, small('Across the line'), only[0].join('\n')),
          el('th', { scope: 'col' }, small('This side'), only[1].join('\n')),
        ),
        el('tr', { className: 'line' }, line),
      ),
      el('tbody', {}, ...rows(facts).flatMap(tr)),
    ),
    same.length > 0 && el('p', { textContent: `On both sides: ${same.join(', ')}.` }),
  ];
}
// Each source once, with every date it has.
function sources(facts: Facts[]) {
  const all = new Map<string, { what: string; by: string; url: string; dates: Set<string> }>();
  for (const { what, by, url, date } of facts.flatMap((f) => f.sources)) {
    const old = all.get(what + by) ?? { what, by, url, dates: new Set() };
    old.dates.add(month(date));
    all.set(what + by, old);
  }
  return el(
    'p',
    { className: 'src' },
    ...[...all.values()].flatMap(({ what, by, url, dates }) => [
      `${what}: `,
      url ? away(by, url) : by,
      `, ${[...dates].join(' and ')}. `,
    ]),
  );
}
export const note = (feet = ui.units === 'mph') =>
  'Typical prices describe an area, not one home: the zip code, and the neighborhood right here. ' +
  `A border here can be off by ${feet ? 'a hundred feet' : 'some tens of meters'}. Which school serves an address, the district knows.`;
export function sidesPanel() {
  document.head.append(el('style', { textContent: CSS }));
  const body = el('div', { className: 'body' });
  let turn = 0;
  const { box, toggle } = panel(
    {
      id: 'sides',
      title: 'Both sides of the line',
      what: 'both sides of the line',
      // Signs come and go, and a line has none of its own. So no button stands for it, and when it closes the ride has the keys again.
      button: el('button', { type: 'button' }),
      changed(open) {
        if (!open) turn++;
      },
    },
    body,
  );
  // A home that is opened now takes the place of this panel: on a small screen there is room for one.
  new MutationObserver(() => {
    if (document.documentElement.hasAttribute('data-card')) toggle(false);
  }).observe(document.documentElement, { attributeFilter: ['data-card'] });
  return {
    async show(where: Crossed) {
      const mine = ++turn;
      body.replaceChildren(el('p', { className: 'busy', textContent: 'Looking\u2026' }));
      toggle(true);
      const facts = await bothSides(where);
      if (mine !== turn) return;
      const parts = [...table(where.kind, facts), el('p', { textContent: note() }), sources(facts)];
      body.replaceChildren(...parts.flatMap((p) => (p ? [p] : [])));
      box.scrollTop = 0;
    },
  };
}
