import { system } from './system.js';
import { dataTab } from './datatab.js';
import { conversion, delivery, schema } from './howdata.js';
import { finding } from './howaddress.js';
import { buildStreet } from './stack.js';
import { goal } from './goal.js';
// The "How it works" window: a street that builds itself from its sources, how the parts connect, and what is real and what is guessed.
const facts = [
  [
    'Real',
    [
      'Streets and building outlines (OpenStreetMap)',
      'Building heights, where the map or a county has them',
      'Past sales in Manhattan (NYC Open Data)',
      'Typical values and rents by zip code (Zillow Research, US Census)',
      'Sea, lakes and rivers (US Census), beaches (OpenStreetMap)',
      'Hills (AWS terrain tiles)',
      'Roof and ground colours (USGS aerials)',
      'Shop names (OpenStreetMap)',
      'Street lights, signals and bins around Madison Square in New York (Mapillary)',
    ],
  ],
  [
    'Estimated',
    [
      'Windows, doors and walls. They follow what is usual in each part of the country',
      'Building types, from shape and roof',
      'Tree positions, from green spots in the aerials',
      'Hedges, flowering trees, tall pines, car park islands, parked cars, lamp posts, worn brick and asphalt, and street lights and stop signs where street photos show none. Rules place them close to you, always in the same spot. P switches them off',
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
const el = (t, p = {}, ...k) => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
export function about(button, stats, squares, scene) {
  const d = el('dialog', { id: 'about' }),
    h = el('h2', { id: 'at', textContent: 'How it works', tabIndex: -1 });
  d.setAttribute('aria-labelledby', 'at');
  let poll = 0;
  const b = (textContent, f) => el('button', { type: 'button', textContent, onclick: f });
  const street = buildStreet(),
    sys = system(stats, squares),
    data = dataTab(scene),
    plan = schema(),
    next = goal(),
    tabs = [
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
  const open = (i) => {
      street.stop();
      tabs.forEach(([, p], j) => {
        p.hidden = j !== i;
        btns[j].setAttribute('aria-selected', j === i);
      });
      at = i;
      tickle();
      if (tabs[i][1] === next.root) next.update();
      if (i === 0) street.start();
    },
    btns = tabs.map(([t, p], i) => {
      p.classList.add('tab');
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-label', t);
      const x = b(t, () => open(i));
      x.setAttribute('role', 'tab');
      return x;
    }),
    list = el('div', {}, ...btns);
  list.setAttribute('role', 'tablist');
  list.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
  d.append(
    el(
      'header',
      {},
      h,
      list,
      b('Back to the ride', () => d.close()),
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
  const showTab = (i) => {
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
