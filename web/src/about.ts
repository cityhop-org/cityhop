import { system } from './system.ts';
import { dataTab } from './datatab.ts';
import { conversion, delivery, schema } from './howdata.ts';
import { finding } from './howaddress.ts';
import { buildStreet } from './stack.ts';
import { goal } from './goal.ts';
import type { Stats } from './system.ts';
import type { Scene } from '../vendor/three.module.min.js';
// The "How it works" window: a street that builds itself from its sources, how the parts connect, and what is real and what is guessed.
const facts: [title: string, list: string[]][] = [
  [
    'Real',
    [
      'Streets and building outlines (OpenStreetMap)',
      'Building heights, where the map or a county has them',
      'Past sales in Manhattan (NYC Open Data)',
      'Typical values and rents by zip code (Zillow Research, US Census)',
      'Sea, lakes and rivers (US Census), beaches (OpenStreetMap)',
      'Hills (AWS terrain tiles)',
      'Roof and ground colors (USGS aerials)',
      'Shop names (OpenStreetMap)',
      'House numbers marked \u201cexact\u201d, in the few counties that publish them. The search names which county',
      'Street lights, signals and bins around Madison Square in New York (Mapillary)',
    ],
  ],
  [
    'Estimated',
    [
      'House numbers marked \u201cabout here\u201d, from the first and last number of each block (US Census)',
      'Windows, doors and walls. They follow what is usual in each part of the country',
      'Building types, from shape and roof',
      'Tree positions, from green spots in the aerials',
      'Hedges, flowering trees, tall pines, car park islands, parked cars, lamp posts, worn brick and asphalt, and street lights and stop signs where street photos show none. Where a laser scan found the real trees, none is made up. In deserts palms and the walls around yards are made up in the same way, and hotels light their edges. Rules place them close to you, always in the same spot. P switches them off',
      'Pedestrians on mapped paths. Simulated counts with busy hours based on the 2017 National Household Travel Survey for walking and cycling.',
    ],
  ],
  [
    'Not real yet',
    [
      'Homes for rent and sale: none are loaded. Click a home tag to search for its listing',
      'Fronts of homes: these need street photos',
    ],
  ],
];
const el = <K extends keyof HTMLElementTagNameMap>(
  t: K,
  p: Partial<HTMLElementTagNameMap[K]> = {},
  ...k: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
export function about(button: HTMLElement, stats: () => Stats, squares: () => number, scene: Scene) {
  const d = el('dialog', { id: 'about' }),
    h = el('h2', { id: 'at', textContent: 'How it works', tabIndex: -1 });
  d.setAttribute('aria-labelledby', 'at');
  let poll = 0;
  const b = (textContent: string, f: () => void) => el('button', { type: 'button', textContent, onclick: f });
  const street = buildStreet(),
    sys = system(stats, squares),
    data = dataTab(scene),
    plan = schema(),
    next = goal(),
    tabs: [title: string, panel: HTMLElement][] = [
      ['Build a street', street.root],
      ['Raw data to map', conversion()],
      ['Finding an address', finding()],
      ['System', sys.root],
      ['Cloudflare', delivery()],
      ['Data and layers', plan.root],
      ['Loading, live', data.root],
      [
        'Real or guessed',
        el(
          'div',
          {},
          ...facts.map(([t, l]) =>
            el(
              'section',
              {},
              el('h3', { textContent: t }),
              el('ul', {}, ...l.map((x) => el('li', { textContent: x }))),
            ),
          ),
        ),
      ],
      ['What\u2019s next', next.root],
    ];
  let at = 0;
  const tickle = () => {
    const p = tabs[at][1];
    if (p === sys.root) sys.update();
    if (p === plan.root) plan.update();
    if (p === data.root) data.update();
  };
  const btns = tabs.map(([t, p], i) => {
      p.classList.add('tab');
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-label', t);
      const x = b(t, () => {
        open(i);
      });
      x.setAttribute('role', 'tab');
      return x;
    }),
    list = el('div', {}, ...btns);
  function open(i: number) {
    street.stop();
    tabs.forEach(([, p], j) => {
      p.hidden = j !== i;
      btns[j].setAttribute('aria-selected', String(j === i));
    });
    at = i;
    tickle();
    if (tabs[i][1] === next.root) next.update();
    if (i === 0) street.start();
  }
  list.setAttribute('role', 'tablist');
  list.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
  d.append(
    el(
      'header',
      {},
      h,
      list,
      b('Back to the ride', () => {
        d.close();
      }),
    ),
    ...tabs.map((t) => t[1]),
  );
  document.body.append(d);
  d.onclose = () => {
    street.stop();
    clearInterval(poll);
  };
  d.onkeydown = (e) => {
    if (e.key.toLowerCase() === 'i' && !e.repeat && !e.metaKey && !e.ctrlKey) {
      e.stopPropagation();
      d.close();
    }
  };
  d.onclick = (e) => {
    if (e.target === d) d.close();
  };
  const showTab = (i: number) => {
    d.showModal();
    h.focus();
    d.scrollTop = 0;
    open(i);
    poll = setInterval(tickle, 500);
  };
  button.onclick = () => {
    button.blur();
    showTab(0);
  };
  return showTab;
}
