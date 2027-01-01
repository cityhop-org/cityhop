// "What's nearby": the closest grocery store, school, park and so on from a home or from where you stand. The lists come from
// pipeline/nearby.py, one file per county, and are fetched when someone opens this for the first time. Loaded with the home card.
import type { NearFile, NearPlace } from './formats.ts';
import type { Point, Rider, Spot } from './types.ts';
import { nearby as fetchPlaces } from './files.ts';
import { index, tiles } from './world.ts';
import { counties, countyAt } from './county.ts';
import { S } from './tile-mesh.ts';
import { toLatLon } from './geo.ts';
import { away } from './searchbox.ts';
import { ui } from './config.ts';
// Streets do not go in a straight line: on average the way is about this much longer. And a person walks some 80 metres a minute.
export const LONGER = 1.3,
  PACE = 80,
  WALK = 60; // WALK: minutes beyond which nobody thinks of walking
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
// "about 0.5 mi, 8 min on foot". Never more exact than it is.
export function wayTo(far: number, miles = true) {
  if (far < 25) return 'right here';
  const way = far * LONGER,
    min = Math.max(1, Math.round(way / PACE));
  return `about ${away(way, miles)}${min <= WALK ? `, ${min < 10 ? min : Math.round(min / 5) * 5} min on foot` : ''}`;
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
const there = (x: number, y: number) => index().set.has(`${Math.floor(x / S)}_${Math.floor(y / S)}`),
  el = <K extends keyof HTMLElementTagNameMap>(
    t: K,
    p: Partial<HTMLElementTagNameMap[K]> = {},
    ...k: (Node | string)[]
  ): HTMLElementTagNameMap[K] => {
    const e = Object.assign(document.createElement(t), p);
    e.append(...k.filter(Boolean));
    return e;
  };
let wide = false,
  trip = 0; // whether it was open last time, so the next home shows it at once
// The part of the card for a spot. go([x, y, heading]) moves the rider. open: show it at once.
interface Trip {
  me: Rider;
  go: Go;
  open?: boolean;
}
export function nearbyPart([x, y]: Point, { me, go, open = wide }: Trip) {
  const list = el('ul'),
    say = el('p', { className: 'src' }),
    back = el('button', { type: 'button', className: 'back', hidden: true, textContent: 'Back to where you were' }),
    root = el(
      'details',
      { className: 'near', open },
      el('summary', { textContent: 'What\u2019s nearby' }),
      back,
      list,
      say,
    );
  let asked = false,
    from: Pick<Rider, 'x' | 'y' | 'a' | 'z'> | null = null;
  say.setAttribute('role', 'status');
  back.onclick = () => {
    trip++;
    Object.assign(me, { v: 0, vz: 0, h: null }, from);
    from = null;
    back.hidden = true;
    list.querySelector('button')?.focus();
  };
  const visit = async (p: Near) => {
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
  const row = (p: Near | None) => {
    if (p.far === undefined)
      return el(
        'li',
        {},
        el('div', {}, el('span', { textContent: p.label }), el('b', { textContent: 'None on the map' })),
      );
    const name = p.name || 'No name on the map',
      way = el('small', { textContent: wayTo(p.far, ui.units === 'mph') }),
      parts = [el('span', { textContent: p.label }), el('b', { textContent: name }), way];
    if ((!p.county || counties().includes(p.county)) && there(p.x, p.y)) {
      const b = el('button', { type: 'button', onclick: () => void visit(p) }, ...parts);
      b.title = 'Go there';
      return el('li', {}, b);
    }
    // Another county has a map of its own, so it opens beside this one and the way back is not lost.
    if (p.county) {
      const [lat, lon] = toLatLon(p.x, p.y),
        a = el(
          'a',
          { href: `?town=${p.county}&near=${lat.toFixed(5)},${lon.toFixed(5)}`, target: '_blank', rel: 'noopener' },
          ...parts,
        );
      way.append(', in the next county (new tab)');
      return el('li', {}, a);
    }
    return el('li', {}, el('div', {}, ...parts));
  };
  const load = async () => {
    if (asked) return;
    asked = true;
    say.textContent = 'Looking\u2026';
    const d = await fetchPlaces(countyAt(x, y) ?? '');
    if (!d) {
      asked = false;
      say.textContent = 'There is no list of places for this area yet.';
      return;
    }
    list.replaceChildren(...closestOf(d, x, y).map(row));
    say.replaceChildren(
      `Distances are a straight line plus 30%, because streets bend, at 3 mph. It is not a route. None on the map does not mean there is none. Closest school does not mean the school for this address. Places: `,
      el('a', {
        href: 'https://www.openstreetmap.org/copyright',
        target: '_blank',
        rel: 'noopener noreferrer',
        textContent: 'OpenStreetMap',
      }),
      `, ${d.updated}.`,
    );
  };
  root.ontoggle = () => {
    if (root.isConnected) wide = root.open;
    if (root.open) void load();
  };
  if (open) void load();
  return root;
}
