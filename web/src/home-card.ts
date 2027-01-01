// The card about one home. With it come a label over its roof (home-label.ts) and a line around it (home-outline.ts). Loaded with the first
// move of the mouse or the first tap. homes.ts finds the facts, home-words.ts makes them short.
// open(home) takes a building from homes.ts; openAt(x, y) finds the one at a spot, in metres, and says whether there was one.
import type { Home, Point, Rider, Vec3 } from './types.ts';
import type * as T from '../vendor/three.module.min.js';
import { homes as homesSold, numbers, numbersOf, originOf } from './files.ts';
import { town } from './town.ts';
import { at, onNews, tiles } from './world.ts';
import { countyAt } from './county.ts';
import { S } from './tile-mesh.ts';
import { zipAt, toLatLon, toLocal } from './geo.ts';
import { recheck } from './sold-homes.ts';
import { ui } from './config.ts';
import { prices } from './prices.ts';
import { lookedUp } from './target.ts';
import { numberAt } from './addresses.ts';
import { nearbyPart } from './nearby.ts';
import { away, el, estimate, opener } from './home-parts.ts';
import { farAway } from './home-far.ts';
import { homeLabel } from './home-label.ts';
import { outline } from './home-outline.ts';
import { words } from './home-words.ts';
import type { Said, Source } from './home-words.ts';
import { rideOn } from './keys.ts';
import { saveButton, showSaved } from './saved-home.ts';
import type { Go } from './nearby.ts';
import {
  buildings,
  facts,
  hit,
  homeAt,
  homeOf,
  nearest,
  ahead,
  flatNamed,
  sameFlat,
  whatIs,
  withFlat,
} from './homes.ts';
import type { Piece } from './lit-flats.ts';
// The address a home most likely has. New York's own files have no house numbers, so it asks the county map of Manhattan.
const MANHATTAN = '36061';
// It is read off the street the front door faces: at a corner the other street may be just as close.
async function numberOf({ t, n, at: middle }: Home) {
  const door = t.doors?.[n],
    at: Point = door ? [t.i * S + door[0], t.j * S + door[1]] : middle;
  const code = countyAt(...at);
  if (code) return numberAt(await numbers(code), ...at);
  if (town !== 'nyc') return '';
  const [list, origin] = await Promise.all([numbersOf(MANHATTAN), originOf(MANHATTAN)]);
  return origin ? numberAt(list, ...toLocal(...toLatLon(...at), origin)) : '';
}
// The same home as its square has it now. That may have been made again since, with more buildings in it.
function standing(q: Home): Home {
  const t = tiles.get(`${q.t.i}_${q.t.j}`),
    close = (b: Home) => b.kind === q.kind && Math.hypot(b.at[0] - q.at[0], b.at[1] - q.at[1]) < 1;
  const now = t && buildings(t).find(close);
  return now ? sameFlat(now, q.flat) : q;
}
interface Ray {
  from: Vec3;
  way: Vec3;
}
// Something said, with a mark behind it when it is an estimate. The reason goes further down, where there is room for it.
function said({ text, why }: Said, notes: Node[], name: 'span' | 'h2' | 'b' = 'span', id = '') {
  const [mark, note] = estimate(text, why),
    e = el(name, { textContent: text, ...(id && { id, tabIndex: -1 }) });
  if (note) notes.push(note);
  return mark ? [e, '\u00a0', mark] : [e];
}
const OSM = 'OpenStreetMap',
  site = ([text, href]: [string, string]) => away(text, href, { title: 'Opens a new tab' });
function sourceList(all: Source[]) {
  const from = ({ from, url }: Source) => {
    if (from === OSM) return away('\u00a9 OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright');
    return url ? away(from, url) : from;
  };
  return el('ul', { id: 'homesrc', className: 'src' }, ...all.map((s) => el('li', {}, `${s.what}: `, from(s))));
}
// go moves the rider, and says what went wrong, if anything.
export function homeCard(
  scene: T.Scene,
  cam: T.PerspectiveCamera,
  me: Rider,
  before = () => {},
  go: Go = () => undefined,
) {
  let around: Node | null = null,
    keep: ReturnType<typeof saveButton> | null = null,
    now: Home | { id: string } | null = null, // only an id: the card is about a spot
    lit: ReturnType<typeof outline> | null = null,
    seen = new Set<string>(),
    known: Parameters<typeof facts>[1] | null = null, // what the open card was made from, once all of it is here
    turn = 0;
  const body = el('div', { className: 'in' }),
    box = el(
      'aside',
      { id: 'home', className: 'p', hidden: true },
      el('button', {
        type: 'button',
        className: 'x',
        textContent: '\u00d7',
        title: 'Close',
        ariaLabel: 'Close this card',
        onclick: () => {
          close();
        },
      }),
      body,
    );
  box.setAttribute('aria-labelledby', 'homet');
  showSaved();
  rideOn(box);
  document.getElementById('set')?.before(box);
  const label = homeLabel(document.getElementById('marks') ?? document.body, cam, box);
  addEventListener('keydown', (e) => {
    const typing = e.target instanceof Element && e.target.matches('input,select');
    if (e.key === 'Escape' && now && !typing && !document.querySelector('dialog[open]')) close();
  });
  const dark = () => {
    lit?.clear();
    lit = null;
    label.clear();
  };
  // On a phone the card covers the lower half, where the home is. So the whole picture moves up, by half of what is covered.
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let covered = 0,
    up = 0;
  const cover = () => {
    covered =
      !box.hidden && box.offsetWidth > innerWidth * 0.7 ? Math.round(box.getBoundingClientRect().height / 2) : 0;
  };
  new ResizeObserver(cover).observe(box);
  addEventListener('resize', () => {
    cover();
    up = NaN; // the window has another shape, so set it again
  });
  // While a card is open the readout at the top shows less, see style.css.
  const reveal = (open: boolean) => {
    box.hidden = !open;
    document.documentElement.toggleAttribute('data-card', open);
    if (open) box.scrollTop = 0;
  };
  let onRoof: readonly [string, string] = ['', ''];
  const far = farAway(box, {
    me,
    go,
    close,
    fold: (yes) => {
      reveal(!yes);
      if (yes) label.clear();
      else if (now && 't' in now) label.say(now, onRoof);
    },
  });
  function move() {
    if (up !== covered) {
      const step = (covered - up) * 0.2;
      up = calm.matches || !(Math.abs(step) > 0.2) ? covered : up + step;
      if (up) cam.setViewOffset(innerWidth, innerHeight, 0, up, innerWidth, innerHeight);
      else cam.clearViewOffset();
    }
    far.move();
    if (!far.folded()) label.move();
  }
  function close() {
    turn++;
    now = null;
    far.watch(null);
    dark();
    const on = document.activeElement;
    if (on instanceof HTMLElement && box.contains(on)) on.blur();
    reveal(false);
  }
  const heading = (title: Said) => {
    const notes: Node[] = [];
    return el('header', {}, ...said(title, notes, 'h2', 'homet'), ...notes);
  };
  function show(q: Home, f: ReturnType<typeof facts>) {
    const w = words(f),
      why: Node[] = [],
      cost: Node[] = [],
      sources = sourceList(w.sources),
      more = el('button', { type: 'button', textContent: 'Sources' });
    opener(more, sources, (open) => {
      if (open) sources.scrollIntoView({ block: 'nearest' });
    })(false);
    const on = document.activeElement?.id;
    body.replaceChildren(
      heading(w.title),
      el(
        'div',
        { className: 'cost', hidden: !w.price && !w.also },
        w.price && el('p', {}, ...said({ text: w.price.big, why: w.price.why }, cost, 'b')),
        w.price && el('p', { textContent: w.price.what }),
        w.also && el('p', { className: 'also', textContent: w.also }),
        ...cost,
      ),
      el('ul', { className: 'facts', hidden: !w.facts.length }, ...w.facts.map((s) => el('li', {}, ...said(s, why)))),
      ...why,
      ...(keep ? [keep.root] : []),
      ...(around ? [around] : []),
      el(
        'nav',
        { ariaLabel: 'Listing sites and sources' },
        ...f.links.slice(0, 2).map(site),
        more,
        ...f.links.slice(2).map(site),
      ),
      sources,
    );
    if (on === 'homet') document.getElementById('homet')?.focus();
    onRoof = w.label;
    if (!far.folded()) label.say(q, onRoof);
  }
  // All that is known, on the card and for the button that saves it.
  function tell(q: Home, known: Parameters<typeof facts>[1]) {
    const all = facts(q, known);
    show(q, all);
    keep?.know(all);
  }
  async function open(q: Home | null | undefined, focus?: boolean) {
    if (!q || whatIs(q).home === false) {
      close();
      return false;
    }
    const mine = ++turn;
    now = q;
    far.watch(q);
    known = null;
    dark();
    around = nearbyPart(q.at, { me, go });
    keep = saveButton(q);
    lit = outline(q);
    scene.add(lit.all);
    before();
    const zip = zipAt(...q.at),
      found = lookedUp(),
      about = {
        zip,
        prices: ui.prices ? prices : null,
        ...(found?.t === q.t && found.n === q.n && { asked: found.title, by: found.by }),
      };
    reveal(true);
    show(q, facts(q, about));
    if (focus) document.getElementById('homet')?.focus();
    // The names of the sources and the house numbers, which may also move a sale to the other side of the street.
    const sold = await homesSold(countyAt(...q.at));
    if (sold.source) await recheck(tiles, numbers);
    const number = await numberOf(q);
    if (mine !== turn) return true;
    const same = standing(q);
    now = same;
    known = { ...about, sold, number };
    tell(same, known);
    return true;
  }
  // Its square learned something after that: a sale on this home goes on the open card too.
  onNews((t) => {
    if (!known || !now || !('t' in now) || now.t.i !== t.i || now.t.j !== t.j) return;
    const same = standing(now),
      more = (same.sales?.length ?? 0) !== (now.sales?.length ?? 0);
    now = same;
    if (more) tell(same, known);
  });
  const under = (ray: Ray) => {
    const q = hit(ray.from, ray.way, at);
    return q && whatIs(q).home !== false ? q : null;
  };
  // Only what is nearby, from where the rider is.
  const spot = () => {
    turn++;
    far.watch(null);
    dark();
    before();
    now = { id: '' };
    body.replaceChildren(heading({ text: 'Around this spot' }), nearbyPart([me.x, me.y], { me, go, whole: true }));
    reveal(true);
    document.getElementById('homet')?.focus();
  };
  return {
    open,
    spot,
    close,
    move, // once a frame
    shown: () => now,
    under,
    tap: (ray: Ray) => open(under(ray)),
    openOutline: (P: Point[], flat?: Piece) => {
      const q = homeOf(P);
      return open(q && withFlat(q, flat));
    },
    // flat: the key of one in that building. Without it, or when its sale is no longer on record, the card is about the building.
    openAt: (x: number, y: number, flat = '') => {
      const q = homeAt(x, y);
      return open(q && flatNamed(q, flat));
    },
    // The closest home, for the keyboard. Asked again while a card is open, it goes on to the next one. A rider
    // who stands still turns to face it.
    nearest() {
      if (!now || far.folded()) seen = new Set();
      const l = now ? null : lookedUp(),
        sought = l && buildings(l.t).find((b) => b.n === l.n);
      let q =
        sought && ahead(sought, me) && Math.hypot(sought.at[0] - me.x, sought.at[1] - me.y) < 90
          ? sought
          : nearest(me, seen);
      if (!q && seen.size) {
        seen = new Set();
        q = nearest(me, seen);
      }
      if (q) {
        seen.add(q.id);
        if (!ahead(q, me) && Math.abs(me.v) < 1) me.a = Math.atan2(q.at[0] - me.x, q.at[1] - me.y);
      }
      return open(q, true);
    },
  };
}
