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
import { morePart } from './more-part.ts';
import { schoolPart } from './school-part.ts';
import { riskPart } from './risk-part.ts';
import { peoplePart } from './people-part.ts';
import { hasRecords, recordOf } from './home-facts.ts';
import { nearbyPart } from './nearby.ts';
import { ownTrips } from './own-trips.ts';
import { away, el, estimate, opener } from './home-parts.ts';
import { farAway } from './home-far.ts';
import { homeLabel } from './home-label.ts';
import { outline } from './home-outline.ts';
import { words } from './home-words.ts';
import type { Said, Source, Words } from './home-words.ts';
import { placeOf } from './home-place.ts';
import { dress } from './home-look.ts';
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
import { closer } from './panel.ts';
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
function said({ text, why }: Said, notes: Node[], name: 'span' | 'h2' = 'span', id = '') {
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
  const terms = ({ terms: t }: Source) => (t ? [', terms: ', away(...t)] : []);
  return el(
    'ul',
    { id: 'homesrc', className: 'src' },
    ...all.map((s) => el('li', {}, `${s.what}: `, from(s), ...terms(s), s.credit && `. ${s.credit}`)),
  );
}
// go moves the rider, and says what went wrong, if anything.
export function homeCard(
  scene: T.Scene,
  cam: T.PerspectiveCamera,
  me: Rider,
  before = () => {},
  go: Go = () => undefined,
) {
  let around: ReturnType<typeof nearbyPart> | null = null,
    place = el('p', { className: 'where' }),
    school: Node | null = null,
    risk: Node | null = null,
    area: Node | null = null,
    keep: ReturnType<typeof saveButton> | null = null,
    now: Home | { id: string } | null = null, // only an id: the card is about a spot
    lit: ReturnType<typeof outline> | null = null,
    seen = new Set<string>(),
    known: Parameters<typeof facts>[1] | null = null, // what the open card was made from, once all of it is here
    taxed = false, // there are tax records for this county, which need two lines
    turn = 0;
  const trips = ownTrips(),
    body = el('div', { className: 'in' }),
    box = el(
      'aside',
      { id: 'home', className: 'p', hidden: true },
      closer('this card', () => {
        close();
      }),
      body,
    );
  dress();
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
  // The top row: the name, and beside it the one thing to do. Below it where that is, once it is known.
  const heading = (title: Said, button: Node | null = null, where: Node | null = null) => {
    const notes: Node[] = [];
    return el(
      'header',
      {},
      el('div', { className: 'row' }, el('div', {}, ...said(title, notes, 'h2', 'homet')), button),
      where,
      ...notes,
    );
  };
  // One or two numbers of the same weight, each with what it is above it. That of a sale has the colour it has in the city.
  const numbersOf = (w: Words) => {
    const notes: Node[] = [],
      wide = w.prices.some((p) => /\u00b7 Unit /.test(p.label));
    return el(
      'div',
      { className: 'cost', hidden: !w.prices.length },
      el(
        'dl',
        { className: wide ? 'wide' : '' },
        ...w.prices.map((p) => {
          const big = el('dd', { className: /^\$/.test(p.big) ? '' : 'word' }, p.big);
          if (p.colour) {
            big.classList.add('own');
            big.style.setProperty('--age', p.colour);
          }
          return el('div', {}, el('dt', {}, ...said({ text: p.label, why: p.why }, notes)), big);
        }),
      ),
      w.note && el('p', { className: 'of', textContent: w.note }),
      ...notes,
    );
  };
  // "3 sold here" opens all of them.
  const othersOf = (w: Words): [item: Node | null, list: Node | null] => {
    if (!w.sales.length) return [null, null];
    const list = el(
        'ul',
        { id: 'homesales', className: 'sales' },
        ...w.sales.map((s) => {
          const li = el(
            'li',
            {},
            el('span', { textContent: s.name || 'Unit not known' }),
            el('small', { textContent: s.month }),
            s.price,
          );
          li.style.setProperty('--age', s.colour);
          return li;
        }),
      ),
      button = el('button', { type: 'button', textContent: `${w.sales.length} sold here` });
    opener(button, list)(false);
    return [el('li', {}, button), list];
  };
  // What is known of the home, and below it or behind it the sidewalk of its street.
  const factsList = (w: Words, others: (Node | null)[], why: Node[]) =>
    el(
      'ul',
      {
        className: taxed ? 'facts two' : 'facts',
        hidden: !w.facts.length && !others.some(Boolean) && !taxed && !w.sidewalk,
      },
      ...w.facts.map((s) => el('li', {}, ...said(s, why))),
      ...others,
      w.sidewalk ? el('li', { className: 'walk', textContent: w.sidewalk }) : null,
    );
  function show(q: Home, f: ReturnType<typeof facts>) {
    const w = words(f),
      why: Node[] = [],
      sources = sourceList(w.sources),
      open = el('button', { type: 'button', textContent: 'Sources' }),
      [others, sales] = othersOf(w),
      [item, more] = morePart(w.more);
    // The search for the address is one more way to look things up, and rarely the first.
    sources.append(...f.links.slice(2).map((l) => el('li', {}, site(l))));
    opener(open, sources, (is) => {
      if (is) sources.scrollIntoView({ block: 'nearest' });
    })(false);
    const on = document.activeElement?.id;
    body.replaceChildren(
      heading(w.title, keep?.button, place),
      numbersOf(w),
      factsList(w, [item, others], why),
      ...why,
      ...[more, sales].filter((e) => !!e),
      ...(keep ? [keep.rest] : []),
      school ?? '',
      risk ?? '',
      area ?? '',
      ...(around ? [around.root, trips.root] : []),
      el(
        'nav',
        { ariaLabel: 'More places, listing sites and sources' },
        around?.more,
        ...f.links.slice(0, 2).map(site),
        open,
      ),
      sources,
    );
    trips.place(around?.root);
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
    school = schoolPart(q.at);
    risk = riskPart(q.at);
    area = peoplePart(q.at);
    around = nearbyPart(q.at, { me, go });
    keep = saveButton(q);
    trips.about(q);
    // Its line is there from the start, so nothing moves when the words come.
    const line = (place = el('p', { className: 'where', textContent: '\u00a0' })),
      record = recordOf(q);
    void placeOf(q.at).then((text) => {
      line.textContent = text;
      line.hidden = !text;
    });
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
    taxed = false;
    show(q, facts(q, about));
    // Two lines for what the records may say, from before the card is painted. So nothing moves when the words come.
    void hasRecords(countyAt(...q.at)).then((yes) => {
      if (mine !== turn) return;
      taxed = yes;
      const line = body.querySelector<HTMLElement>('.facts');
      line?.classList.toggle('two', yes);
      if (yes && line) line.hidden = false;
    });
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
    const tax = await record;
    if (mine !== turn || !tax) return true;
    known = { ...known, record: tax };
    tell(standing(same), known);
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
    body.replaceChildren(heading({ text: 'Around this spot' }), nearbyPart([me.x, me.y], { me, go, whole: true }).root);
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
