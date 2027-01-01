// "What's nearby": the closest grocery store, school, park and so on from a home or from where you stand. The lists come from
// pipeline/nearby.py, one file per county, and are fetched when the first card opens, never before. Loaded with the home card.
import type { NearFile, NearPlace } from './formats.ts';
import type { Point, Rider, Spot } from './types.ts';
import { nearby as fetchPlaces, schools as fetchSchools } from './files.ts';
import { index, tiles } from './world.ts';
import { counties, countyAt } from './county.ts';
import { S } from './tile-mesh.ts';
import { toLatLon } from './geo.ts';
import { away as distance } from './searchbox.ts';
import { ui } from './config.ts';
import { away, el, estimate, opener } from './home-parts.ts';
import { ASK, closestSchools, yearOf } from './schools.ts';
import type { Close } from './schools.ts';
// Streets do not go in a straight line: on average the way is about this much longer. And a person walks some 80 metres a minute.
export const LONGER = 1.3,
  PACE = 80,
  WALK = 60, // WALK: minutes beyond which nobody thinks of walking
  STROLL = 20; // and beyond which most people take the car
// Metres a car gets on in a minute: about 20 mph in town with its lights, and 50 mph on the part of the way beyond that.
const TOWN = 550,
  TOWN_WAY = 5000,
  ROAD = 1300;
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
interface None {
  kind: string;
  label: string;
  far?: undefined;
}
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
// The closest of each kind: [{kind, label, name, x, y, far, county}], far in metres as the crow flies. Without one: {kind, label}.
export function closestOf(data: Pick<NearFile, 'kinds'>, x: number, y: number): (Near | None)[] {
  const kinds: Record<string, NearPlace[] | undefined> = data.kinds;
  return KINDS.map(([kind, label]) => {
    let best: Near | null = null;
    for (const r of kinds[kind] ?? []) {
      const park = kind === 'park',
        [X, Y] = park && r[4] ? edge(r[4], x, y) : r,
        far = Math.hypot(X - x, Y - y);
      if (!best || far < best.far) best = { kind, label, name: r[2], x: X, y: Y, far, county: r[3] || '' };
    }
    return best ?? { kind, label };
  });
}
const rounded = (min: number) => (min < 10 ? Math.max(1, Math.round(min)) : Math.round(min / 5) * 5);
// "about 0.5 mi, 8 min on foot". Never more exact than it is.
export function wayTo(far: number, miles = true) {
  if (far < 25) return 'right here';
  const way = far * LONGER,
    min = Math.max(1, Math.round(way / PACE));
  return `about ${distance(way, miles)}${min <= WALK ? `, ${rounded(min)} min on foot` : ''}`;
}
// The same for someone in a hurry: "4 min drive". On foot when that is a short walk.
export function timeTo(far: number) {
  if (far < 25) return 'right here';
  const way = far * LONGER,
    walk = rounded(way / PACE);
  if (walk <= STROLL) return `${walk} min walk`;
  return `${rounded(Math.min(way, TOWN_WAY) / TOWN + Math.max(0, way - TOWN_WAY) / ROAD)} min drive`;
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
const HOW =
  'Not a route. The times come from the straight distance plus 30%, because streets bend, at 3 mph on foot, and by car at 20 mph in town and 50 mph beyond. ' +
  'What is missing here is not on the map, which does not mean there is none. The closest school may not be the one for this address.';
export function nearbyPart([x, y]: Point, { me, go, whole = false }: Trip) {
  const quick = el('ul', { className: 'quick' }),
    list = el('ul', { className: 'all', id: `near${++lists}` }),
    school = el('div', { className: 'schools', id: `schools${lists}`, hidden: true }),
    say = el('p', { className: 'say' }),
    back = el('button', { type: 'button', className: 'back', hidden: true, textContent: 'Back to where you were' }),
    more = el('button', { type: 'button', className: 'more', hidden: true }),
    how = el('span'),
    [mark, note] = estimate('Every time here', HOW),
    root = el(
      'section',
      { className: 'near' },
      el('div', { className: 'top' }, el('h3', { textContent: 'Nearby' }), mark),
      note,
      say,
      !whole && quick,
      !whole && school,
      !whole && more,
      back,
      list,
    );
  let from: Pick<Rider, 'x' | 'y' | 'a' | 'z'> | null = null;
  note?.append(how);
  say.setAttribute('role', 'status');
  const set = opener(more, list, (open) => {
    more.textContent = open ? 'Fewer' : 'More, with names';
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
  const row = (p: Spotted, ...parts: (Node | string)[]) => {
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
  const label = (textContent: string) => el('span', { textContent }),
    about = (far: number) => {
      const time = timeTo(far);
      return el('b', {}, time !== 'right here' && el('small', { textContent: 'about ' }), time);
    },
    short = (p: Near, word: string) => row(p, label(word), about(p.far)),
    long = (p: Near) =>
      row(
        p,
        label(p.label),
        el('b', { textContent: p.name || 'No name on the map' }),
        el('small', {
          textContent: wayTo(p.far, ui.units === 'mph') + (elsewhere(p) ? ', in the next county (new tab)' : ''),
        }),
      );
  const schoolRow = (s: Close) => {
    const time = timeTo(s.far),
      li = row(
        s,
        label(s.level),
        el('small', {
          textContent: (time === 'right here' ? '' : 'about ') + time + (elsewhere(s) ? ', new tab' : ''),
        }),
        el('b', { textContent: s.name }),
        s.facts && label(s.facts),
        s.run && el('small', { textContent: s.run }),
      );
    li.className = 'one';
    return li;
  };
  // The line School of the card: a click shows the closest ones below it.
  const schoolLine = (found: Close[]) => {
    const line = el('button', { type: 'button' }, label('School'), about(Math.min(...found.map((s) => s.far))));
    opener(line, school, (open) => {
      taught = open;
      if (open) school.scrollIntoView({ block: 'nearest' });
    })(taught);
    return el('li', {}, line);
  };
  const load = async () => {
    say.textContent = 'Looking\u2026';
    const code = countyAt(x, y),
      [d, all] = await Promise.all([fetchPlaces(code), fetchSchools(code)]),
      schools = all ? closestSchools(all, x, y) : [],
      // The list of schools says more than the map does, so where it is here the school of the map goes.
      found = (d ? closestOf(d, x, y) : [])
        .filter((p) => p.far !== undefined)
        .filter((p) => !schools.length || p.kind !== 'school');
    if (!found.length && !schools.length) {
      // On a card about a home, what is not known is left out.
      if (whole) say.textContent = 'There is no list of places for this area yet.';
      else root.hidden = true;
      return;
    }
    say.hidden = true;
    for (const [kind, word] of QUICK) {
      const p = found.find((p) => p.kind === kind);
      if (p) quick.append(short(p, word));
    }
    const rows = found.map(long);
    if (all && schools.length) {
      const taughtHere = schools.map(schoolRow),
        ask = el('p', { textContent: ASK(whole ? 'an address' : 'this home') }),
        from = el('p', {}, el('small', {}, `${yearOf(all, schools)} `, away(all.source, all.url)));
      if (whole) {
        const before = KINDS.findIndex(([kind]) => kind === 'school'),
          at = found.findIndex((p) => KINDS.findIndex(([kind]) => kind === p.kind) > before);
        rows.splice(at < 0 ? rows.length : at, 0, ...taughtHere);
        list.after(el('div', { className: 'schools' }, ask, from));
      } else {
        quick.append(schoolLine(schools));
        school.append(el('ul', { className: 'all' }, ...taughtHere), ask, from);
      }
    }
    list.replaceChildren(...rows);
    more.hidden = whole || !found.length;
    how.textContent = d ? ` Source: OpenStreetMap, ${d.updated}.` : '';
  };
  void load();
  return root;
}
