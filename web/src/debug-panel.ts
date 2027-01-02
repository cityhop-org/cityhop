// The developer tools, a panel with two tabs. "This ride": where everything around you comes from (xray.ts), and how fast it runs. "Cityhop": how
// the whole site is doing (numbers.ts), fetched with the first look at that tab. Loaded with the first click on its button.
// Closed it does nothing at all: closing it also switches the X-ray view off.
import type * as T from '../vendor/three.module.min.js';
import type { Rider, Vec3 } from './types.ts';
import type { Answer, Line } from './xray.ts';
import type { Fact } from './origins.ts';
import { NEAR, xray } from './xray.ts';
import { KINDS, shares } from './origins.ts';
import { isCoverage } from './formats.ts';
import { gz, latency, net } from './net.ts';
import { county, town } from './town.ts';
import { frameStrip, summary } from './framestrip.ts';
import { size } from './sourcepanel.ts';
import { ui } from './config.ts';
import { el } from './element.ts';
import { panel } from './panel.ts';
// Its looks come with it, so that no start waits for them. Colours and shapes are the variables at the top of style.css.
const CSS = `
#debug{--panel:var(--bg);zoom:var(--k,1);position:fixed;z-index:2;right:16px;top:70px;width:340px;max-width:calc(100vw - 32px);max-height:calc((100vh - 150px)/var(--k,1));overflow:auto;padding:0 0 6px;font-size:13px;line-height:1.5}
#debug h2{margin:0;padding:12px 48px 4px 16px;font:600 16px/1.35 var(--ui);letter-spacing:0;text-transform:none;color:var(--text);outline:0;position:sticky;top:0;z-index:1;background:var(--bg)}/* The tabs, which look like those of the small map, stay in sight below the title. */#debug .seg{position:sticky;top:38px;z-index:1;padding:0 16px;gap:20px;background:var(--bg);box-shadow:0 1px var(--line-strong)}#debug .seg button{flex:none;min-height:40px;font-size:13px}
#debug h3{margin:0 0 6px;font-size:13px}#debug section{scroll-margin-top:80px;padding:12px 16px;border-top:1px solid var(--line)}#debug .seg+*>section:first-child{border-top-color:transparent}#riding :is(p,ul,dl,dd){margin:0;padding:0;list-style:none}#riding small{display:block;font-size:12px;color:var(--muted)}
#riding .on{display:flex;gap:12px;align-items:center;min-height:40px;cursor:pointer;color:var(--text);font-weight:600}#riding .on small{font-weight:400}
#riding i{flex:none;display:inline-block;width:12px;height:12px;border-radius:2px}#riding .key{display:grid;grid-template-columns:auto auto;gap:5px 14px;padding:8px 0 6px;color:var(--text)}#riding .key li{display:flex;gap:9px;align-items:center}
#riding .near{display:grid;gap:9px}#riding .near div{display:flex;justify-content:space-between;gap:10px;color:var(--text)}#riding .bar{display:flex;gap:2px;height:8px;margin:3px 0}#riding .bar i{width:auto;height:100%;min-width:3px;border-radius:0}
#riding .facts{display:grid;gap:9px}#riding .facts li{display:flex;gap:10px;align-items:baseline}#riding .facts span{min-width:0;overflow-wrap:anywhere}#riding .facts b{font-weight:600;color:var(--text)}
#riding .pace canvas{width:100%;height:26px;margin-bottom:4px}#riding .pace{font:12px/1.5 var(--data);color:var(--muted);margin-bottom:8px}#riding dl{display:grid;grid-template-columns:1fr auto;gap:3px 12px}#riding dt{color:var(--muted)}#riding dd{text-align:right;color:var(--text);font-variant-numeric:tabular-nums}
#debug:not([hidden])~#help,.xrayed #marks{display:none}
@media(min-width:1091px){body:has(#debug:not([hidden])) #home{right:372px}}
@media(max-width:1090px){body:has(#debug:not([hidden])) #home{display:none}}
@media(max-width:700px){#debug{left:0;right:0;top:auto;bottom:0;width:auto;max-width:none;max-height:calc(50dvh/var(--k,1));padding-bottom:env(safe-area-inset-bottom)}body:has(#debug:not([hidden])) :is(#fly,#foot,#corner,#go){display:none}#debug .on{min-height:44px}}
`;
const FRESH = 60e3, // ms that the numbers of the other tab stay
  TABS = { ride: 'This ride', city: 'Cityhop' };
type Tab = keyof typeof TABS;
const swatch = (kind: Fact['kind']) => {
  const i = el('i', { title: KINDS[kind].name });
  i.style.background = KINDS[kind].colour;
  return i;
};
// When the data behind a fact is from. dates: of the sources that only say so for a whole place.
export function dated(f: Fact, dates: Map<string, string>) {
  if (f.date) return f.date;
  const when = f.row && dates.get(f.row);
  if (!when) return 'Date not known';
  // Of street photos only the newest in the whole place is written down, not the one that shows this thing.
  return f.row === 'objects' ? `The newest photo of this place is from ${when}` : `Data from ${when}`;
}
// How old each source is here, from the list behind "What covers this place". Asked for with the first click on something.
async function agesHere() {
  const [m, data] = await Promise.all([import('./coverage.ts'), gz('coverage.json.gz', isCoverage)]);
  return new Map(
    m
      .rows(data, county ?? town)
      .filter((r) => r.there && r.from && r.from !== 'Not known')
      .map((r): [string, string] => [r.id, r.from]),
  );
}
const factRow = (f: Fact, dates: Map<string, string> | null) => {
  const when = dates ? dated(f, dates) : (f.date ?? 'Looking up the date');
  // Nobody needs the date of a guess, and where nobody knows the source there is none.
  const from = f.kind > 1 ? f.by : `${f.by}. ${when}`;
  return el(
    'li',
    {},
    swatch(f.kind),
    el(
      'span',
      {},
      el('b', { textContent: f.what }),
      `: ${f.value}`,
      el('small', { textContent: `${KINDS[f.kind].name}. ${from}` }),
    ),
  );
};
const nearRow = (l: Line) => {
  const bar = el('span', { className: 'bar', ariaHidden: 'true' }),
    words = shares(l.tally);
  for (const k of KINDS)
    if (l.tally[k.kind]) {
      const i = swatch(k.kind);
      i.style.flex = `${l.tally[k.kind]} 1 0`;
      bar.append(i);
    }
  return el(
    'li',
    {},
    el('div', {}, el('span', { textContent: l.name }), el('span', { textContent: l.count })),
    bar,
    el('small', { textContent: words || 'None here' }),
  );
};
export interface Numbers {
  firstMs: number;
  loaded: number;
  calls: number;
  tris: number;
}
interface Hands {
  scene: T.Scene;
  me: Rider;
  stats: () => Numbers;
  plain: (on: boolean) => void; // takes the weather away while the view is on
}
export function debugPanel(button: HTMLElement, { scene, me, stats, plain }: Hands) {
  document.head.append(el('style', { textContent: CSS }));
  const view = xray(scene, me),
    near = el('ul', { className: 'near' }),
    clicked = el('section'),
    strip = el('div', { className: 'pace' }),
    numbers = el('dl'),
    drawStrip = frameStrip(strip, false);
  const sw: HTMLInputElement = el('input', {
      type: 'checkbox',
      onchange: () => {
        void show(sw.checked);
      },
    }),
    key = el('ul', { className: 'key' }, ...KINDS.map((k) => el('li', { title: k.about }, swatch(k.kind), k.name))),
    around = el(
      'section',
      {},
      el('h3', {
        textContent: `Drawn within ${ui.units === 'mph' ? `${Math.round((NEAR * 3.281) / 50) * 50} ft` : `${NEAR} m`} of you`,
      }),
      near,
    );
  const note = el('small', {
    textContent: 'Buildings have the color of their height. Unknown: the map file does not say where it is from.',
  });
  const riding = el(
    'div',
    { id: 'riding' },
    el(
      'section',
      {},
      el(
        'label',
        { className: 'on' },
        sw,
        el('span', {}, 'X-ray', el('small', { textContent: 'Colors by where things come from' })),
      ),
      key,
      note,
    ),
    clicked,
    around,
    el('section', {}, el('h3', { textContent: 'Speed' }), strip, numbers),
  );
  // The other tab. Its numbers are fetched when someone looks at it, and never in the background.
  const city = el('div', { id: 'numbers', hidden: true });
  let asked = -Infinity;
  const ask = () => {
    if (performance.now() - asked < FRESH) return;
    asked = performance.now();
    void import('./numbers.ts')
      .then((m) => m.numbers(city))
      .catch((e: unknown) => {
        console.warn('The numbers did not come', e);
        asked = -Infinity;
        city.replaceChildren(
          el('section', {}, el('p', { textContent: 'This did not load. Close the panel and try again.' })),
        );
      });
  };
  let tab: Tab = 'ride',
    poll = 0;
  const tabOf = (name: Tab) =>
      el('button', {
        type: 'button',
        textContent: TABS[name],
        onclick: () => {
          turnTo(name);
        },
      }),
    tabs = { ride: tabOf('ride'), city: tabOf('city') },
    row = el('div', { className: 'seg' }, tabs.ride, tabs.city);
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'What to look at');
  const { box, toggle } = panel(
    {
      id: 'debug',
      title: 'Developer tools',
      what: 'the developer tools',
      button,
      letter: 'x',
      changed(open) {
        clearInterval(poll);
        if (!open) {
          sw.checked = false;
          void show(false);
          return;
        }
        if (tab === 'city') ask();
        pulse();
        poll = setInterval(pulse, 250);
      },
    },
    row,
    riding,
    city,
  );
  function turnTo(name: Tab) {
    tab = name;
    riding.hidden = name !== 'ride';
    city.hidden = name !== 'city';
    tabs.ride.ariaPressed = String(name === 'ride');
    tabs.city.ariaPressed = String(name === 'city');
    box.scrollTop = 0;
    if (!box.hidden && name === 'city') ask();
  }
  turnTo('ride');
  clicked.setAttribute('aria-live', 'polite');
  let dates: Map<string, string> | null = null,
    asking: Promise<void> | null = null,
    answer: Answer | null = null,
    missed = false,
    beat = 0;
  function tell() {
    const hint = missed
      ? 'Nothing was found there. Try something closer.'
      : 'Click a building, a tree or anything else to see its source.';
    clicked.replaceChildren(
      el('h3', { textContent: answer ? answer.title : 'Where is this from?' }),
      answer
        ? el('ul', { className: 'facts' }, ...answer.facts.map((f) => factRow(f, dates)))
        : el('p', { textContent: hint }),
    );
  }
  function parts() {
    for (const e of [key, note, clicked, around]) e.hidden = !view.isOn();
  }
  async function show(yes: boolean) {
    if (yes) await view.learn();
    const really = yes && sw.checked && !box.hidden;
    view.show(really);
    document.body.classList.toggle('xrayed', really);
    plain(really);
    answer = null;
    missed = false;
    tell();
    parts();
    if (really) setTimeout(tally, 300); // the squares close by are looked at with the next pictures
  }
  function tally() {
    if (view.isOn()) near.replaceChildren(...view.count().map(nearRow));
  }
  function speed() {
    drawStrip();
    const s = summary(),
      q = stats(),
      rows: [string, string][] = [
        ['Frames a second', String(s.fps)],
        ['Late frames in 4 s', String(s.late)],
        ['Squares loaded', String(q.loaded)],
        ['Downloaded', size(net.bytes) || '0 KB'],
        ['Files', String(net.files)],
        ['Wait for a file', `${latency() ?? 0} ms`],
        ['First picture after', `${(q.firstMs / 1000).toFixed(1)} s`],
        ['Triangles drawn', `${(q.tris / 1e6).toFixed(1)} million`],
        ['Draw calls', String(q.calls)],
      ];
    numbers.replaceChildren(...rows.flatMap(([t, v]) => [el('dt', { textContent: t }), el('dd', { textContent: v })]));
  }
  function pulse() {
    if (tab === 'ride') speed();
    if (beat++ % 4 || !view.isOn()) return;
    void view.learn(); // a source may have been switched
    view.tidy();
    tally();
  }
  parts();
  return {
    toggle,
    // Opens it on the tab about the whole site.
    city() {
      turnTo('city');
      toggle(true);
    },
    // A click on the city. False when it is not for us.
    tap(ray: { from: Vec3; way: Vec3 }) {
      if (!view.isOn()) return false;
      answer = view.ask(ray);
      missed = !answer;
      tell();
      if (tab !== 'ride') turnTo('ride');
      clicked.scrollIntoView({ block: 'nearest' });
      asking ??= agesHere()
        .then((d) => {
          dates = d;
        })
        .catch((e: unknown) => {
          console.warn('The dates of the sources did not come', e);
          dates = new Map();
        })
        .then(tell);
      return true;
    },
  };
}
