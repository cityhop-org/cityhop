// Homes for rent and for sale. Reads data/listings.json; where that file comes from is the pipeline's job, not the viewer's.
// One entry: {"kind":"rent"|"sale"|"sold","x":..,"y":..,"a":..,"text":"$2,400, 3 bed","source":"..."} in metres and radians.
// A pin of a home sold opens its card.
// Each home gets a soft glow in the 3D scene and a price pin: HTML over the view, on a thin stem down to its roof.
import type { Config } from './config.ts';
import type { Home, Point, Rider } from './types.ts';
import type { Piece } from './lit-flats.ts';
import { fields, isNumber, isString, maybe } from './read.ts';
import type { Of } from './read.ts';
import { ask } from './net.ts';
import { DATA } from './town.ts';
import * as T from '../vendor/three.module.min.js';
import { at } from './world.ts';
import { lookUp } from './links.ts';
import { zipAt } from './geo.ts';
import { soldNear } from './sold.ts';
import type { Shown as Seen } from './sold.ts';
import { showing } from './over-need.ts';
import { lookedUp, targetNear } from './target.ts';
const COL: Record<string, string | undefined> = { rent: '#12a150', sale: '#1f6feb', sold: '#8b93a1' },
  WORD: Record<string, string | undefined> = {
    rent: 'For rent',
    sale: 'For sale',
    sold: 'Sold',
    unit: 'Sold',
    here: 'You looked up',
    over: '', // what someone chose to show, see over-homes.ts
  },
  ROOF = 9,
  HIGH = 26,
  STEMS = [30, 64, 98];
const isListing = fields({
  x: isNumber,
  y: isNumber,
  a: maybe(isNumber),
  w: maybe(isNumber),
  d: maybe(isNumber),
  kind: maybe(isString),
  text: maybe(isString),
  address: maybe(isString),
});
type Listing = Of<typeof isListing>;
interface Listed {
  d: Listing;
  glow: T.Mesh;
  price: string;
  more: string;
  ground: number | null;
}
let all: Listed[] = [];
export async function loadListings(scene: T.Scene) {
  const r = await ask(DATA + 'listings.json').catch(() => null);
  if (!r?.ok) return 0;
  const file: unknown = await r.json();
  if (!Array.isArray(file)) throw Error('data/listings.json is not a list');
  all = file
    .filter((x) => isListing(x))
    .map((d) => {
      const glow = new T.Mesh(
        new T.BoxGeometry(d.w || 7.4, 13, d.d || 13),
        new T.MeshBasicMaterial({
          color: COL[d.kind ?? 'rent'] || COL.rent,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        }),
      );
      glow.rotation.y = -(d.a || 0);
      glow.visible = false;
      scene.add(glow);
      const [price, ...rest] = String(d.text)
        .split(', ')
        .reduce<string[]>(
          (a, s) =>
            /^\d{3}\D*$/.test(s) && a.length === 1 && /\d$/.test(a[0]) && !/bed/.test(s) ? [a[0] + ',' + s] : [...a, s],
          [],
        );
      return { d, glow, price, more: rest.join(', '), ground: null };
    });
  return all.length;
}
// How far a pin can be seen: across town from the air, a few blocks for rentals, only next door for past sales.
export function reach(kind: string | undefined, z: number) {
  if (kind === 'sold') return 90;
  if (kind !== 'sale') return 400;
  return z > 25 ? 2000 : 1200;
}
export function showListings(me: Rider, on = true) {
  for (const o of all) {
    const { d, glow } = o,
      h = at(d.x, d.y);
    glow.visible = on && h !== null;
    if (h !== null) glow.position.set(d.x, h + 6, -d.y);
    // Past the loaded squares the ground height is unknown, so the pin stands at the rider's own ground level.
    o.ground = h ?? me.h;
  }
}
export function saleMarkers() {
  return all.map(({ d }) => d).filter((d) => d.kind === 'sale');
}
type Box = [x0: number, y0: number, x1: number, y1: number];
// A home from the list, or a pin from sold.ts or target.ts. Listed homes stand on `ground`, the others say their height themselves.
interface Shown {
  d: { kind?: string; text?: string; x?: number; y?: number; address?: string };
  price: string;
  more: string;
  z?: number;
  ground?: number | null;
  colour?: string;
  ink?: string;
  outline?: Point[];
  flat?: Piece;
}
// The home whose card is open, and where its label is on the screen, see home-label.ts. The label takes the place of that home's own pin,
// and the others keep clear of it.
export const chosen: { home: Home | null; box: Box } = { home: null, box: [0, 0, 0, 0] };
const isChosen = (o: Shown) => {
  const q = chosen.home;
  if (!q) return false;
  if (o.d.kind !== 'here') return o.outline === q.P && (!q.flat || !o.flat || o.flat === q.flat);
  const l = lookedUp();
  return l?.t === q.t && l.n === q.n;
};
// Nearest first. A pin that would cover a nearer one stands on a taller stem; if that is taken too, it shrinks to a dot.
export function pinLayout<I extends { x: number; y: number; w: number }>(items: I[], size = 1, busy: Box[] = []) {
  const taken = [...busy],
    out: { m: I; stem: number; dot: boolean }[] = [],
    clash = (b: Box) => taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
  for (const m of items) {
    const w = ((m.w + 20) * size) / 2,
      box = (s: number): Box => [m.x - w - 3, m.y - s - HIGH * size - 3, m.x + w + 3, m.y - s + 3],
      stem = STEMS.find((s) => !clash(box(s)));
    if (stem !== undefined) taken.push(box(stem));
    out.push({ m, stem: stem ?? 0, dot: stem === undefined });
  }
  return { out, taken };
}
interface Near {
  o: Shown;
  far: number;
  close: boolean;
  x: number;
  y: number;
  w: number;
}
export function pins(
  root: HTMLElement,
  cam: T.Camera,
  open?: (outline: Point[] | undefined, spot: Point, flat?: Piece) => unknown,
) {
  const v = new T.Vector3(),
    live = new Map<Shown, HTMLElement>(),
    ruler = document.createElement('canvas').getContext('2d');
  const screen = (o: Shown): Point | null => {
    const { x = 0, y = 0 } = o.d;
    v.set(x, o.z ?? (o.ground ?? 0) + ROOF, -y).project(cam);
    return v.z < 1 ? [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight] : null;
  };
  const wide = (s: string) => {
    if (!ruler) return 0;
    ruler.font = '700 14px ui-monospace,Menlo,monospace';
    return ruler.measureText(s).width;
  };
  const make = (o: Shown) => {
    const { d } = o,
      { kind = '', x = 0, y = 0 } = d,
      e = document.createElement(d.address ? 'a' : 'div'),
      stem = document.createElement('i'),
      tag = document.createElement('b'),
      more = document.createElement('small');
    e.className = 'pin ' + (WORD[kind] === undefined ? 'rent' : kind);
    tag.append(o.price, more);
    more.textContent = o.more;
    if (o.colour) {
      e.style.setProperty('--p', o.colour);
      e.style.setProperty('--on-ink', o.ink ?? null);
    }
    e.append(stem, tag);
    e.title = [WORD[kind], d.text, d.address].filter(Boolean).join(' · ');
    if (d.address)
      Object.assign(e, { href: lookUp(d.address, zipAt(x, y)), target: '_blank', rel: 'noopener noreferrer' });
    if (o.outline || kind === 'here') e.onclick = () => open?.(o.outline, [d.x ?? 0, d.y ?? 0], o.flat);
    root.append(e);
    return e;
  };
  // Where a pin goes on the screen, null when that is not in view or close to it.
  const inView = (o: Shown): Point | null => {
    const p = screen(o);
    return p && p[0] > -60 && p[0] < innerWidth + 60 && p[1] > -20 && p[1] < innerHeight + 120 ? p : null;
  };
  const add = (near: Near[], o: Shown, far: number, close: boolean) => {
    const p = isChosen(o) ? null : inView(o);
    if (p) near.push({ o, far, close, x: p[0], y: p[1], w: wide(o.price) + (close ? wide(o.more) + 8 : 0) });
  };
  // Takes away the pins that are not wanted now.
  const clear = (near: Near[]) => {
    const keep = new Set(near.map((n) => n.o));
    for (const [o, e] of live)
      if (!keep.has(o)) {
        e.remove();
        live.delete(o);
      }
  };
  return {
    // Returns the screen boxes in use, so place markers can keep clear of them.
    pick(me: Rider, ui: Config, more: Seen[] = []) {
      const near: Near[] = [];
      if (ui.listings)
        for (const o of all) {
          const far = Math.hypot(o.d.x - me.x, o.d.y - me.y);
          if (o.ground != null && far <= reach(o.d.kind, me.z)) add(near, o, far, far < 220 && !!o.more);
        }
      for (const { o, far, q } of soldNear(me, showing(ui) === 'sold')) {
        if (q) o.outline = q.P;
        add(near, o, far, far < 140);
      }
      for (const { o, far } of more) add(near, o, far, far < 140);
      // the house looked up goes before all others
      for (const { o, far } of targetNear(me)) add(near, o, Math.min(far, 1) - 2, true);
      near.sort((a, b) => a.far - b.far);
      const { out, taken } = pinLayout(near, ui.scale, chosen.home ? [chosen.box] : []);
      clear(near);
      out.forEach(({ m, stem, dot }, i) => {
        let e = live.get(m.o);
        if (!e) live.set(m.o, (e = make(m.o)));
        e.classList.toggle('dot', dot);
        e.classList.toggle('close', m.close);
        e.style.setProperty('--stem', `${stem}px`);
        e.style.zIndex = String(99 - i);
        e.style.opacity = m.far < 400 ? '1' : '0.85';
      });
      return taken;
    },
    move() {
      for (const [o, e] of live) {
        const p = screen(o);
        e.style.visibility = p ? 'visible' : 'hidden';
        if (p) e.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`;
      }
    },
  };
}
// A listed home already has its price pin, so its tax-value tag would only repeat it.
export const isListed = (x: number, y: number) => all.some(({ d }) => Math.hypot(d.x - x, d.y - y) < 12);
