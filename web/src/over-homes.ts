// Shows something over the homes other than what they sold for: colors them by it, labels those close by, and keeps the legend on the screen.
// Loaded with the first choice that needs it, and idle while homes sold show. What each home is worth saying is found in home-lens.ts.
import type { Item, Looker, Pin, Tile } from './types.ts';
import type { Shown } from './sold.ts';
import type { Known, Said } from './home-lens.ts';
import type { Coat, Ink } from './paint.ts';
import { active, changed } from './filter.ts';
import { onConfig } from './config.ts';
import { raised } from './buildings/detail.ts';
import { onEnter } from './county.ts';
import { timed } from './frames.ts';
import { findTimes, known, passing, placeFor, say } from './home-lens.ts';
import { lensOf } from './lenses.ts';
import { lensNow } from './over-need.ts';
import { inkOf, paintItem, paintTile, unpaint } from './paint.ts';
import { hidden } from './sold.ts';
import { tiles, world } from './world.ts';
import { S } from './tile-mesh.ts';
import { onMine } from './my-places.ts';
import { el } from './element.ts';
import * as T from '../vendor/three.module.min.js';
import { glow } from './sold-homes.ts';
import { hgt } from './tile-mesh.ts';
import { mGlow } from './materials.ts';
const BUDGET = 3; // ms a frame for coloring
// PROTOTYPE: three looks to choose from.
const LOOK = localStorage.getItem('so-look') ?? 'b',
  MOST = { a: 14, b: 8, c: 3 }[LOOK] ?? 8;
interface Worn {
  stamp: string;
  coat: Coat | null;
  labels: { k: Known; said: Said; pin: Pin | null }[];
  extra?: T.Object3D;
}
const worn = new WeakMap<Tile, Worn>(),
  inks = new Map<string, Ink>();
const inkFor = (color: string) => {
  let i = inks.get(color);
  if (!i) inks.set(color, (i = inkOf(color)));
  return i;
};
let more = 0; // goes up when something more is known
const learned = () => {
  more++;
};
// The tax records of a square came: what sold there can now be filtered by them.
let news = false;
const arrived = () => {
  news = true;
};
function dress(t: Tile, stamp: string) {
  const show = lensNow(),
    sq = known(t, arrived),
    was = worn.get(t);
  was?.extra?.removeFromParent();
  if (!show) {
    if (was?.coat) unpaint(t);
    worn.set(t, { stamp, coat: null, labels: [] });
    return;
  }
  const of = new Map<number, Ink | null>(),
    rows = new Map<number, { x: number; y: number; ink: Ink | null }[]>(),
    labels: Worn['labels'] = [];
  for (const k of sq.homes) {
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
    },
    now: Worn = { stamp, coat, labels };
  if (LOOK === 'b') paintTile(t, coat);
  else {
    now.extra = LOOK === 'a' ? halo(t, labels) : dots(t, labels);
    if (now.extra) t.g?.add(now.extra);
  }
  worn.set(t, now);
}
// PROTOTYPE, look a: the glow of homes sold, in the color of the scale.
function halo(t: Tile, labels: Worn['labels']) {
  if (!t.H) return undefined;
  const land = { H: t.H },
    m = glow(
      labels.map(({ k }) => ({ P: k.q.P, high: k.q.top - k.q.lo, strength: 1 })),
      (x, y) => hgt(land, x, y),
      mGlow,
    );
  if (!m) return undefined;
  const c = m.geometry.attributes.color,
    ink = new T.Color();
  let v = 0;
  for (const { k, said } of labels) {
    ink.set(said.step.color);
    const n =
      k.q.P.filter(([x, y], i) => {
        const [u, w] = k.q.P[(i + 1) % k.q.P.length];
        return Math.hypot(u - x, w - y) >= 0.05;
      }).length * 12;
    for (const end = v + n; v < end; v++) c.setXYZ(v, ink.r, ink.g, ink.b);
  }
  return m;
}
// PROTOTYPE, look c: a small stone over each home.
const stone = new T.BufferGeometry();
{
  const p = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ].flat(),
    i = [0, 2, 4, 4, 2, 1, 1, 2, 5, 5, 2, 0, 4, 3, 0, 1, 3, 4, 5, 3, 1, 0, 3, 5];
  stone.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  stone.setIndex(i);
  stone.computeVertexNormals();
}
const mStone = new T.MeshLambertMaterial({ emissive: '#333' });
function dots(t: Tile, labels: Worn['labels']) {
  const m = new T.InstancedMesh(stone, mStone, labels.length),
    at = new T.Matrix4(),
    ink = new T.Color();
  labels.forEach(({ k: { q }, said }, i) => {
    at.makeScale(1.7, 1.7, 1.7).setPosition((q.x0 + q.x1) / 2, q.top + 5, -(q.y0 + q.y1) / 2);
    m.setMatrixAt(i, at);
    m.setColorAt(i, ink.set(said.step.color));
  });
  m.frustumCulled = false;
  return m;
}
let chosen = ''; // the choice and the filters
const stampNow = (t: Tile) => `${chosen} ${more} ${known(t, arrived).ready}`;
let busy = false;
// Colors the squares that are not up to date, the nearest first, a few at a time, so that no frame is late because of it.
function work(me: Looker) {
  busy = false;
  const t0 = performance.now(),
    far = (t: Tile) => Math.hypot((t.i + 0.5) * S - me.x, (t.j + 0.5) * S - me.y);
  timed('colors over homes', () => {
    const list = [...tiles.values()].filter((t) => t.g && t.H).sort((a, b) => far(a) - far(b));
    for (const t of list) {
      if (performance.now() - t0 > BUDGET) {
        later(me);
        return;
      }
      const stamp = stampNow(t);
      if (worn.get(t)?.stamp !== stamp) dress(t, stamp);
    }
  });
}
function later(me: Looker) {
  if (busy) return;
  busy = true;
  requestAnimationFrame(() => {
    work(me);
  });
}
const pinOf = (l: Worn['labels'][number]): Pin => {
  const { q } = l.k,
    lens = lensOf(lensNow() ?? 'none');
  return {
    d: { kind: 'unit', x: q.at[0], y: q.at[1], text: lens.guess ? `${lens.over}. ${lens.guess}` : lens.over },
    price: l.said.text,
    more: '',
    z: q.top + 2,
    colour: l.said.step.color,
    ink: l.said.step.ink,
    outline: q.P,
  };
};
// The labels to show now: the homes in front, or one for each area.
function near(me: Looker): Shown[] {
  const show = lensNow();
  if (!show) return [];
  const reach = Math.min(700, 190 + (me.z ?? 0) * 4),
    sin = Math.sin(me.a ?? 0),
    cos = Math.cos(me.a ?? 0),
    eye: [number, number, number] = [me.x, me.y, (me.h ?? 0) + (me.z ?? 0) + 3],
    around = [...tiles.values()].filter(
      (t) => Math.hypot((t.i + 0.5) * S - me.x, (t.j + 0.5) * S - me.y) < reach + S * 0.71,
    ),
    found: { l: Worn['labels'][number]; far: number }[] = [];
  for (const t of around)
    for (const l of worn.get(t)?.labels ?? []) {
      const [x, y] = l.k.q.at,
        dx = x - me.x,
        dy = y - me.y,
        flat = Math.hypot(dx, dy),
        far = Math.hypot(flat, l.k.q.top - eye[2]);
      if (far <= reach && dx * sin + dy * cos >= flat * 0.5) found.push({ l, far });
    }
  found.sort((a, b) => a.far - b.far);
  const out: Shown[] = [],
    named = new Set<string>();
  for (const { l, far } of found) {
    if (out.length >= MOST) break;
    if (l.said.area && named.has(l.said.area)) continue;
    const pin = (l.pin ??= pinOf(l));
    if (hidden(eye, [pin.d.x ?? 0, pin.d.y ?? 0, pin.z ?? 0], l.k.q.t.hulls?.[l.k.q.n] ?? null, around)) continue;
    named.add(l.said.area);
    out.push({ o: pin, far, q: null });
  }
  return out;
}
// The legend on the screen: what the colors mean, and the way to the panel.
function legend() {
  const box = el('button', {
    id: 'overkey',
    type: 'button',
    className: 'p',
    hidden: true,
    title: 'Choose what shows over homes',
    onclick: () => document.getElementById('filt')?.click(),
  });
  document.getElementById('marks')?.after(box);
  const draw = () => {
    const show = lensNow(),
      lens = show && lensOf(show);
    box.hidden = !lens || LOOK === 'a';
    if (!lens) return;
    const place = show && placeFor(show);
    box.replaceChildren(
      el('b', { textContent: place ? `Minutes to ${place.name}` : lens.over }),
      ...(lens.scale?.steps ?? []).map((s) => {
        const i = el('i');
        i.style.background = s.color;
        return el('span', {}, i, s.text);
      }),
      el('span', {}, el('i', { className: 'none' }), 'Not known'),
    );
  };
  onConfig(draw);
  onMine(draw);
}
export function overHomes() {
  legend();
  onMine(learned);
  onEnter(learned);
  raised.tell = (t: Tile, it: Item) => {
    const coat = LOOK === 'b' ? worn.get(t)?.coat : null;
    if (coat) paintItem(it, coat);
  };
  onConfig((u) => {
    chosen = JSON.stringify([lensNow(), u.filter]);
  });
  let tick = 0;
  return {
    near,
    // A few times a second.
    look(me: Looker) {
      if (!world.firstMs) return;
      if (news && tick % 4 === 0) {
        news = false;
        if (active().some((f) => f.fact)) changed();
      }
      later(me);
      const show = lensNow();
      if (show && placeFor(show) && tick % 4 === 0) void findTimes(show, me, learned);
      tick++;
    },
  };
}
