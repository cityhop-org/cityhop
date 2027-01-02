// Shows something over the homes other than what they sold for: colors them by it, labels those close by, and keeps the legend on the screen.
// Loaded with the first choice that needs it, and idle while homes sold show. What each home is worth saying is found in home-lens.ts.
import type { Show } from './config.ts';
import type { Item, Looker, Pin, Tile, Vec3 } from './types.ts';
import type { Shown } from './sold.ts';
import type { Known, Said } from './home-lens.ts';
import type { Coat, Ink } from './paint.ts';
import { active, changed } from './filter.ts';
import { onConfig } from './config.ts';
import { raised } from './buildings/detail.ts';
import { countyAt, onEnter } from './county.ts';
import { timed } from './frames.ts';
import { entered, findTimes, known, lookUp, missing, passing, placeFor, saidIn, say } from './home-lens.ts';
import { OTHERS, lensOf } from './lenses.ts';
import { lensNow } from './over-need.ts';
import { inkOf, paintItem, paintTile, unpaint } from './paint.ts';
import { hidden } from './sold.ts';
import { tiles, world } from './world.ts';
import { S } from './tile-mesh.ts';
import { onMine } from './my-places.ts';
import { el } from './element.ts';
const BUDGET = 3, // ms a frame for coloring
  MOST = 8, // labels at once: more cannot be read
  TRIED = 40, // homes that are looked at for them
  FAR = 700, // metres to the farthest home with one
  WIDE = 2000; // and to the farthest area
interface Label {
  k: Known;
  said: Said;
  pin: Pin | null;
}
// What a square wears. areas: the label of each area in it, on the home closest to the middle of its homes there.
interface Worn {
  stamp: string;
  coat: Coat | null;
  labels: Label[];
  areas: Label[];
}
const worn = new WeakMap<Tile, Worn>(),
  inks = new Map<string, Ink>();
const inkFor = (color: string) => {
  let i = inks.get(color);
  if (!i) inks.set(color, (i = inkOf(color)));
  return i;
};
let more = 0, // goes up when something more is known
  chosen = '', // the choice and the filters
  asks = false, // whether they need the tax records
  news = false; // those of a square came: what sold there can now be filtered by them
const learned = () => {
    more++;
  },
  arrived = () => {
    news = true;
  };
function middles(labels: Label[]): Label[] {
  const all = new Map<string, Label[]>();
  for (const l of labels) {
    const own = all.get(l.said.area);
    if (own) own.push(l);
    else all.set(l.said.area, [l]);
  }
  return [...all.values()].map((own) => {
    const x = own.reduce((sum, l) => sum + l.k.q.at[0], 0) / own.length,
      y = own.reduce((sum, l) => sum + l.k.q.at[1], 0) / own.length,
      off = ({ k }: Label) => Math.hypot(k.q.at[0] - x, k.q.at[1] - y);
    return own.reduce((a, b) => (off(b) < off(a) ? b : a));
  });
}
const SOME = 50; // homes between two looks at the clock
function* dress(t: Tile, show: Show, stamp: string): Generator<undefined, void> {
  const of = new Map<number, Ink | null>(),
    rows = new Map<number, { x: number; y: number; ink: Ink | null }[]>(),
    labels: Label[] = [];
  const { homes } = known(t);
  yield;
  let n = 0;
  for (const k of homes) {
    if (++n % SOME === 0) yield;
    const { q } = k,
      said = passing(k) ? say(show, k, learned) : null,
      ink = said && inkFor(said.step.color),
      row = rows.get(q.n) ?? [];
    row.push({ x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2, ink });
    rows.set(q.n, row);
    of.set(q.n, ink);
    if (said) labels.push({ k, said, pin: null });
  }
  const coat: Coat = {
    of: (n) => of.get(n) ?? null,
    row: (n) => {
      const r = rows.get(n);
      return r && r.length > 1 ? r : undefined;
    },
  };
  yield* paintTile(t, coat);
  const areas = labels.filter((l) => l.said.area);
  worn.set(t, { stamp, coat, labels: areas.length ? [] : labels, areas: middles(areas) });
}
// The color of a building now, by its place in the list of its square. For the tests.
export const inkAt = (t: Tile, n: number) => worn.get(t)?.coat?.of(n);
// What is being done to a square, and what for.
interface Job {
  t: Tile;
  stamp: string;
  steps: Generator<undefined, void>;
}
const stampOf = (t: Tile) => `${chosen} ${more} ${asks && known(t).ready}`;
// What a square needs to be up to date, null when it is.
function jobFor(t: Tile): Job | null {
  const show = lensNow(),
    was = worn.get(t);
  if (asks) void lookUp(t, arrived);
  if (!show) {
    if (!was) return null;
    unpaint(t);
    worn.delete(t);
    return null;
  }
  const stamp = stampOf(t);
  return was?.stamp === stamp ? null : { t, stamp, steps: dress(t, show, stamp) };
}
let busy = false,
  job: Job | null = null;
// Colors the squares that are not up to date, the nearest first, a few at a time, so that no frame is late because of it.
function work(me: Looker) {
  busy = false;
  const end = performance.now() + BUDGET,
    far = (t: Tile) => Math.hypot((t.i + 0.5) * S - me.x, (t.j + 0.5) * S - me.y);
  timed('colors over homes', () => {
    // Something else was chosen, or the square went away, in the middle of it.
    if (job && (!lensNow() || !job.t.g?.parent || job.stamp !== stampOf(job.t))) job = null;
    const list = job ? [] : [...tiles.values()].filter((t) => t.g && t.H).sort((a, b) => far(a) - far(b));
    for (const t of list) {
      job = jobFor(t);
      if (job || performance.now() > end) break;
    }
    if (!job) return;
    while (performance.now() < end)
      if (job.steps.next().done) {
        job = null;
        break;
      }
    later(me);
  });
}
function later(me: Looker) {
  if (busy) return;
  busy = true;
  requestAnimationFrame(() => {
    work(me);
  });
}
function pinOf(l: Label): Pin {
  const { q } = l.k,
    { over, guess } = lensOf(lensNow() ?? 'none');
  return (l.pin ??= {
    d: { kind: 'over', x: q.at[0], y: q.at[1], text: [over, guess].filter(Boolean).join('. ') },
    price: l.said.text,
    more: '',
    z: q.top + 2,
    colour: l.said.step.color,
    ink: l.said.step.ink,
    outline: q.P,
  });
}
interface Found {
  l: Label;
  far: number;
}
// Those in front of someone within a distance, the nearest first.
function ahead(labels: (w: Worn) => Label[], me: Looker, reach: number): Found[] {
  const sin = Math.sin(me.a ?? 0),
    cos = Math.cos(me.a ?? 0),
    eye = (me.h ?? 0) + (me.z ?? 0),
    found: Found[] = [];
  for (const t of tiles.values()) {
    if (Math.hypot((t.i + 0.5) * S - me.x, (t.j + 0.5) * S - me.y) > reach + S * 0.71) continue;
    const w = worn.get(t);
    for (const l of w ? labels(w) : []) {
      const [x, y] = l.k.q.at,
        dx = x - me.x,
        dy = y - me.y,
        flat = Math.hypot(dx, dy),
        far = Math.hypot(flat, l.k.q.top - eye);
      if (far <= reach && dx * sin + dy * cos >= flat * 0.5) found.push({ l, far });
    }
  }
  return found.sort((a, b) => a.far - b.far);
}
// One for each area. Nothing in front hides them: they name what is around.
function areasAhead(me: Looker): Found[] {
  const names = new Set<string>();
  return ahead((w) => w.areas, me, WIDE)
    .filter(({ l }) => !names.has(l.said.area) && names.add(l.said.area))
    .slice(0, MOST);
}
function homesAhead(me: Looker): Found[] {
  const eye: Vec3 = [me.x, me.y, (me.h ?? 0) + (me.z ?? 0) + 3],
    reach = Math.min(FAR, 190 + (me.z ?? 0) * 4),
    near = [...tiles.values()].filter(
      (t) => Math.hypot((t.i + 0.5) * S - me.x, (t.j + 0.5) * S - me.y) < reach + S * 0.71,
    ),
    out: Found[] = [];
  for (const f of ahead((w) => w.labels, me, reach).slice(0, TRIED)) {
    if (out.length >= MOST) break;
    const { q } = f.l.k;
    if (!hidden(eye, [q.at[0], q.at[1], q.top + 2], q.t.hulls?.[q.n] ?? null, near)) out.push(f);
  }
  return out;
}
// The legend on the screen: what the colors mean, and the way to the panel.
function legend() {
  let named: Found[] = [],
    lack = '', // why nothing of it is known where someone is
    was = '';
  const box = el('button', {
      id: 'overkey',
      type: 'button',
      className: 'p',
      hidden: true,
      title: 'Choose what shows over homes',
      onclick: () => document.getElementById('filt')?.click(),
    }),
    row = (color: string, text: string) => {
      const i = el('i');
      i.style.background = color;
      return el('span', {}, i, text);
    };
  document.getElementById('compass')?.after(box);
  const draw = () => {
    const show = lensNow();
    box.hidden = !show;
    if (!show) return;
    const lens = lensOf(show),
      place = placeFor(show),
      steps = lens.scale?.steps ?? named.slice(0, 4).map(({ l }) => l.said.step),
      title = place ? `Minutes to ${place.name}` : lens.over,
      rest = lack || (active().length ? 'All others' : 'Not known'),
      now = [title, rest, ...steps.map((s) => s.text)].join('|');
    if (now === was) return;
    was = now;
    box.replaceChildren(el('b', { textContent: title }), ...steps.map((s) => row(s.color, s.text)), row(OTHERS, rest));
  };
  onConfig(draw);
  onMine(draw);
  return {
    name(f: Found[]) {
      named = f;
      draw();
    },
    lacks(why: string) {
      lack = why;
      draw();
    },
  };
}
export function overHomes() {
  const key = legend();
  let asked = '';
  // Whether this county has what is chosen. Asked again in another one, and once its records say more than before.
  const check = (me: Looker, show: Show) => {
    const code = countyAt(me.x, me.y),
      now = [show, code, saidIn(code).size].join();
    if (asked === now) return;
    asked = now;
    void missing(me).then((m) => {
      if (asked === now) key.lacks(m[show] ?? '');
    });
  };
  onMine(learned);
  onEnter(() => {
    learned();
    if (asks) entered();
  });
  raised.tell = (t: Tile, it: Item) => {
    const coat = worn.get(t)?.coat;
    if (coat) paintItem(t, it, coat);
  };
  onConfig((u) => {
    const show = lensNow();
    chosen = JSON.stringify([show, u.filter]);
    asks = show === 'year' || show === 'size' || active().some((f) => f.fact);
  });
  let tick = 0;
  return {
    // The labels to show now.
    near(me: Looker): Shown[] {
      const show = lensNow();
      if (!show) return [];
      const areas = areasAhead(me),
        all = areas.length ? areas : homesAhead(me);
      key.name(areas);
      return all.map(({ l, far }) => ({ o: pinOf(l), far, q: null }));
    },
    // A few times a second.
    look(me: Looker) {
      if (!world.firstMs) return;
      if (news && tick % 4 === 0) {
        news = false;
        if (active().some((f) => f.fact)) changed();
      }
      later(me);
      const show = lensNow();
      if (show && tick % 4 === 0) check(me, show);
      if (show && placeFor(show) && tick % 4 === 0) void findTimes(show, me, learned);
      tick++;
    },
  };
}
