// "What's nearby": the closest grocery store, school, park and so on from a home or from where you stand. The lists come from
// pipeline/nearby.py, one file per county, and are fetched when the first card opens, never before. Loaded with the home card.
import type { NearFile, NearPlace, SchoolsFile } from './formats.ts';
import type { Point, Rider, Spot } from './types.ts';
import { nearby as fetchPlaces, schools as fetchSchools } from './files.ts';
import { index, tiles } from './world.ts';
import { counties, countyAt } from './county.ts';
import { S } from './tile-mesh.ts';
import { toLatLon } from './geo.ts';
import { away as distance } from './searchbox.ts';
import { ui } from './config.ts';
import { away, el, estimate, opener } from './home-parts.ts';
import type { Child } from './home-parts.ts';
import { icon } from './home-icons.ts';
import { ASK, ASK_ANY, closestSchools } from './schools.ts';
import type { Close } from './schools.ts';
import { LONGER, quickestOf, timeOf, walksTo } from './walks.ts';
import type { Goal, Walk } from './walks.ts';
export const KINDS: [kind: string, label: string][] = [
  ['grocery', 'Grocery store'],
  ['pharmacy', 'Pharmacy'],
  ['cafe', 'Cafe'],
  ['restaurant', 'Restaurant'],
  ['gym', 'Gym'],
  ['park', 'Park'],
  ['playground', 'Playground'],
  ['school', 'School'],
  ['daycare', 'Daycare or preschool'],
  ['doctor', 'Doctor or clinic'],
  ['hospital', 'Hospital'],
  ['train', 'Train or subway'],
  ['bus', 'Bus stop'],
];
// What the card shows at once, in everyday words. School is the last, because it opens, and what it opens comes below.
export const QUICK: [kind: string, label: string][] = [
  ['grocery', 'Groceries'],
  ['park', 'Park'],
  ['cafe', 'Coffee'],
  ['school', 'School'],
];
// Moves the rider, and says what went wrong, if anything.
export type Go = (spot: Spot) => string | undefined;
// far is in metres. A kind without a place on the map has none.
interface Near {
  kind: string;
  label: string;
  name: string;
  x: number;
  y: number;
  far: number;
  county: string;
}
type Spotted = Pick<Near, 'name' | 'x' | 'y' | 'county'>;
// The point of an outline closest to a spot, or the spot itself when it lies inside. The outline is a first point and then steps.
export function edge(steps: number[], x: number, y: number): Point {
  const p: Point[] = [];
  let a = 0,
    b = 0,
    hit = false,
    best: Point = [0, 0],
    far = Infinity;
  for (let i = 0; i < steps.length; i += 2) {
    a += steps[i];
    b += steps[i + 1];
    p.push([a, b]);
  }
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [u, v] = p[j],
      [s, t] = p[i],
      dx = s - u,
      dy = t - v;
    if (v > y !== t > y && x < ((s - u) * (y - v)) / (t - v) + u) hit = !hit;
    const f = Math.max(0, Math.min(1, ((x - u) * dx + (y - v) * dy) / (dx * dx + dy * dy || 1))),
      X = u + dx * f,
      Y = v + dy * f,
      d = Math.hypot(X - x, Y - y);
    if (d < far) {
      far = d;
      best = [X, Y];
    }
  }
  return hit ? [x, y] : best;
}
const TRIED = 5; // of each kind. The closest in a straight line is not always the quickest to walk to
// The closest few of each kind: [{kind, label, name, x, y, far, county}, ...], the closest first and far in metres as the crow flies.
export function closestFew(data: Pick<NearFile, 'kinds'>, x: number, y: number, count = TRIED): Near[][] {
  const kinds: Record<string, NearPlace[] | undefined> = data.kinds;
  return KINDS.map(([kind, label]) => {
    const few: Near[] = [];
    for (const r of kinds[kind] ?? []) {
      const park = kind === 'park',
        [X, Y] = park && r[4] ? edge(r[4], x, y) : r,
        far = Math.hypot(X - x, Y - y);
      if (few.length === count && far >= few[count - 1].far) continue;
      const at = few.findIndex((p) => far < p.far);
      few.splice(at < 0 ? few.length : at, 0, { kind, label, name: r[2], x: X, y: Y, far, county: r[3] || '' });
      few.length = Math.min(few.length, count);
    }
    return few;
  });
}
// In words: "4 min walk", and "~4 min walk" when it is a guess.
export function timeTo(far: number, walk?: Walk | null) {
  const t = timeOf(far, walk);
  return t ? `${t.guess ? '~' : ''}${t.min} min ${t.by}` : 'right here';
}
// All that is known of what is near a spot. The card and the list of saved homes both go by it, so that they say the same.
export interface Look {
  places: NearFile | null;
  taught: SchoolsFile | null;
  found: Near[][]; // the closest few of each kind that has any
  schools: Close[];
  walks: Map<Goal, Walk | null> | null; // along the streets. null until they are here, and where there are none
  walked: Promise<void>; // once that is settled
}
async function lookNow(x: number, y: number): Promise<Look> {
  const code = countyAt(x, y),
    [places, taught] = await Promise.all([fetchPlaces(code), fetchSchools(code)]),
    schools = taught ? closestSchools(taught, x, y) : [],
    // The list of schools says more than the map does, so where it is here the school of the map goes.
    found = (places ? closestFew(places, x, y) : []).filter(
      (few) => few.length && !(schools.length && few[0].kind === 'school'),
    ),
    look: Look = { places, taught, found, schools, walks: null, walked: Promise.resolve() };
  look.walked = walksTo(code, [x, y], [...found.flat(), ...schools]).then((walks) => {
    look.walks = walks;
  });
  return look;
}
let last: { at: string; look: Promise<Look> } | null = null;
export function lookAround(x: number, y: number): Promise<Look> {
  const at = `${countyAt(x, y)} ${x} ${y}`;
  if (last?.at === at) return last.look;
  const made = { at, look: lookNow(x, y) };
  last = made;
  // What did not come is asked for again next time.
  void made.look.then(async (look) => {
    await look.walked;
    if (last === made && !(look.places && look.walks)) last = null;
  });
  return made.look;
}
// The one of each kind that the card shows: metres in a straight line, and the walk.
export function shownOf({ found, schools, walks }: Look): [kind: string, far: number, walk?: Walk | null][] {
  const all: [string, Goal[]][] = found.map((few) => [few[0].kind, few]);
  if (schools.length) all.push(['school', schools]);
  return all.map(([kind, goals]) => {
    const p = quickestOf(goals, walks);
    return [kind, p.far, walks?.get(p)];
  });
}
// The closest spot on a street, looking at the place: nobody wants to land inside a store. Only squares that are loaded are known.
export function onStreet(x: number, y: number, far = 250) {
  let best: [x: number, y: number, heading: number] | null = null,
    bd = far;
  for (const t of tiles.values()) {
    const X = x - t.i * S,
      Y = y - t.j * S;
    if (!t.g || X < -bd || Y < -bd || X > S + bd || Y > S + bd) continue;
    for (const [P] of t.lines ?? [])
      for (let i = 0; i + 1 < P.length; i++) {
        const [a, b] = P[i],
          dx = P[i + 1][0] - a,
          dy = P[i + 1][1] - b,
          f = Math.max(0, Math.min(1, ((X - a) * dx + (Y - b) * dy) / (dx * dx + dy * dy || 1))),
          u = a + dx * f,
          v = b + dy * f,
          d = Math.hypot(u - X, v - Y);
        if (d < bd) {
          bd = d;
          best = [u + t.i * S, v + t.j * S, Math.atan2(X - u, Y - v)];
        }
      }
  }
  return best;
}
const there = (x: number, y: number) => index().set.has(`${Math.floor(x / S)}_${Math.floor(y / S)}`);
let wide = false, // whether the long list was open last time, so the next home shows it at once
  taught = false, // and the schools
  trip = 0,
  lists = 0;
// The part of the card for a spot: a few kinds at a glance, and a longer list with names. go([x, y, heading]) moves the rider. whole: only the long list.
interface Trip {
  me: Rider;
  go: Go;
  whole?: boolean;
}
const GUESS =
    'A time with ~ is a guess: the straight distance plus 30%, because streets bend, at 3 mph on foot, and by car at 20 mph in town and 50 mph beyond. ',
  MISSING =
    'What is missing here is not on the map, which does not mean there is none. The closest school may not be the one for this address.',
  WALKS = 'Walks follow the streets and paths of the map, at 3 mph. Hills are not counted. ';
export function nearbyPart([x, y]: Point, { me, go, whole = false }: Trip) {
  const quick = el('ul', { className: 'quick' }),
    list = el('ul', { className: 'all', id: `near${++lists}` }),
    school = el('div', { className: 'schools', id: `schools${lists}`, hidden: true }),
    say = el('p', { className: 'say' }),
    back = el('button', { type: 'button', className: 'back', hidden: true, textContent: 'Back to where you were' }),
    more = el('button', { type: 'button', className: 'more', hidden: true }),
    how = el('span'),
    [mark, note] = estimate('A time with ~', GUESS + MISSING, '~ is a guess'),
    root = el(
      'section',
      { className: 'near' },
      el('div', { className: 'top' }, el('h3', { textContent: 'Nearby' }), mark),
      note,
      say,
      ...(whole ? [list, quick, school] : [quick, school, list]),
      back,
    );
  let from: Pick<Rider, 'x' | 'y' | 'a' | 'z'> | null = null;
  note?.append(how);
  let walks: Look['walks'] = null;
  const again: (() => void)[] = []; // what to draw a second time then
  // Something that is drawn now, and once more in the same place when the walks are here. Who had it in focus keeps it there.
  const live = <E extends HTMLElement>(make: () => E) => {
    let now = make();
    again.push(() => {
      const then = make(),
        had = now.contains(document.activeElement);
      now.replaceWith(then);
      now = then;
      if (had) then.querySelector<HTMLElement>('button,a')?.focus();
    });
    return now;
  };
  say.setAttribute('role', 'status');
  const set = opener(more, list, (open) => {
    more.textContent = open ? 'Fewer places' : 'More places';
    if (open && !whole) list.scrollIntoView({ block: 'nearest' });
    if (!whole) wide = open;
  });
  set(whole || wide);
  back.onclick = () => {
    trip++;
    Object.assign(me, { v: 0, vz: 0, h: null }, from);
    from = null;
    back.hidden = true;
    root.querySelector<HTMLElement>('li button')?.focus();
  };
  const visit = async (p: Spotted) => {
    const mine = ++trip;
    from ??= { x: me.x, y: me.y, a: me.a, z: me.z };
    if (go([p.x, p.y, Math.atan2(p.x - me.x, p.y - me.y)])) return;
    back.hidden = false;
    // Its square may still have to arrive. Then step out of the building and onto the street.
    const k = `${Math.floor(p.x / S)}_${Math.floor(p.y / S)}`;
    for (let n = 0; n < 80 && !tiles.get(k)?.g; n++) await new Promise((r) => setTimeout(r, 100));
    const s = mine === trip && Math.hypot(me.x - p.x, me.y - p.y) < 5 && onStreet(p.x, p.y);
    if (s) go(s);
  };
  // In a county whose map is not here. One next door mostly is, see lines.ts.
  const elsewhere = (p: Spotted) => p.county && !counties().includes(p.county);
  // A row is a button when one can go there, a link when that is another map, and plain text when it is on none.
  const row = (p: Spotted, ...parts: Child[]) => {
    const name = p.name || 'no name on the map';
    const off = elsewhere(p);
    if (!off && there(p.x, p.y))
      return el(
        'li',
        {},
        el('button', { type: 'button', title: `Go there: ${name}`, onclick: () => void visit(p) }, ...parts),
      );
    if (!off) return el('li', {}, el('div', { title: name }, ...parts));
    // Another county has a map of its own, so it opens beside this one and the way back is not lost.
    const [lat, lon] = toLatLon(p.x, p.y),
      href = `?town=${p.county}&near=${lat.toFixed(5)},${lon.toFixed(5)}`,
      title = `${name}, in the next county. Opens a new tab`;
    return el('li', {}, el('a', { href, title, target: '_blank', rel: 'noopener' }, ...parts));
  };
  const line = (className: string, ...parts: Child[]) => el('span', { className }, ...parts);
  // A small picture of a walk or a car and the minutes, which line up below each other. Aloud it is "6 minute walk".
  // ~ stands before a guess.
  const time = (p: Goal) => {
    const t = timeOf(p.far, walks?.get(p));
    if (!t) return line('time', line('min', 'here'));
    const words = `${t.guess ? 'about ' : ''}${t.min} minute ${t.by}`,
      e = line('time', icon(t.by), line('min', `${t.guess ? '~' : ''}${t.min} min`));
    e.setAttribute('role', 'img');
    e.setAttribute('aria-label', words);
    return e;
  };
  // Another map opens in a tab of its own, and then the row says so.
  const tab = (p: Spotted) => elsewhere(p) && line('sub', 'In the next county, opens a new tab'),
    short = (p: Near, word: string) => row(p, icon(p.kind), line('name', word, tab(p)), time(p)),
    long = (p: Near) =>
      row(
        p,
        icon(p.kind),
        line(
          'name',
          p.name || p.label,
          line(
            'sub',
            `${p.name && `${p.label}, `}${distance(walks?.get(p)?.metres ?? p.far * LONGER, ui.units === 'mph').replace(' ', '\u00a0')}`,
          ),
          tab(p),
        ),
        time(p),
      );
  // A school is two lines. A click shows the rest of it, and closes the one that was open.
  let shut: ((open: boolean) => void) | null = null;
  const schoolRow = (s: Close, from: SchoolsFile, n: number) => {
    const button = el(
        'button',
        { type: 'button' },
        line('grades', line('sr', `${s.level} `), s.grades || s.level),
        line('name', s.name),
        live(() => time(s)),
        s.facts && line('sub', s.facts),
      ),
      go_ = row(s, elsewhere(s) ? 'Open its map in a new tab' : 'Go there'),
      more = el(
        'div',
        { className: 'more-of', id: `${school.id}_${n}`, hidden: true },
        ...s.more.map((textContent) => el('p', { textContent })),
        el('p', {}, 'Source: ', away(from.source, from.url)),
        ...(there(s.x, s.y) || elsewhere(s) ? go_.children : []),
      );
    const set = opener(button, more, (open) => {
      if (!open) return;
      if (shut !== set) shut?.(false);
      shut = set;
      more.scrollIntoView({ block: 'nearest' });
    });
    set(false);
    return el('li', {}, button, more);
  };
  // The line Schools opens the closest ones below it.
  const schoolLine = (found: Close[]) => {
    const button = el(
      'button',
      { type: 'button', className: 'fold' },
      icon('school'),
      line('name', 'Schools', line('turn')),
      live(() => time(quickestOf(found, walks))),
    );
    opener(button, school, (open) => {
      if (!whole) taught = open;
      if (open) school.scrollIntoView({ block: 'nearest' });
    })(whole || taught);
    return el('li', {}, button);
  };
  // The guess stands there until the streets are here, and stays where there are none.
  const settle = async (seen: Look) => {
    const source = seen.places ? ` Source: OpenStreetMap, ${seen.places.updated}.` : '',
      tell = () => {
        how.textContent = walks ? ` ${WALKS}${source}` : source;
      };
    tell();
    if (walks) return;
    await seen.walked;
    walks = seen.walks;
    tell();
    if (walks) for (const draw of again) draw();
  };
  const load = async () => {
    say.textContent = 'Looking\u2026';
    const seen = await lookAround(x, y),
      { taught: all, found, schools } = seen;
    walks = seen.walks;
    if (!found.length && !schools.length) {
      // On a card about a home, what is not known is left out.
      if (whole) say.textContent = 'There is no list of places for this area yet.';
      else root.hidden = true;
      return;
    }
    say.hidden = true;
    for (const [kind, word] of whole ? [] : QUICK) {
      const few = found.find(([p]) => p.kind === kind);
      if (few) quick.append(live(() => short(quickestOf(few, walks), word)));
    }
    if (all && schools.length) {
      quick.append(schoolLine(schools));
      school.append(
        el('ul', {}, ...schools.map((s, n) => schoolRow(s, all, n))),
        el('p', { className: 'ask', textContent: whole ? ASK_ANY : ASK }),
      );
    }
    list.replaceChildren(...found.map((few) => live(() => long(quickestOf(few, walks)))));
    more.hidden = whole || !found.length;
    await settle(seen);
  };
  void load();
  // more: the button that opens the long list. It goes in the last row of the card.
  return { root, more };
}
