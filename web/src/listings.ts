// Homes for rent and for sale. Reads data/listings.json; where that file comes from is the pipeline's job, not the viewer's.
// One entry: {"kind":"rent"|"sale"|"sold","x":..,"y":..,"a":..,"text":"$2,400, 3 bed","source":"..."} in metres and radians.
// A pin of a home sold opens its card.
// Each home gets a soft glow in the 3D scene and a price pin: HTML over the view, on a thin stem down to its roof.
import { ask } from './net.js';
import { DATA } from './town.js';
import * as T from '../vendor/three.module.min.js';
import { at } from './world.js';
import { lookUp } from './links.js';
import { zipAt } from './geo.js';
import { soldNear } from './sold.js';
import { targetNear } from './target.js';
const COL = { rent: '#12a150', sale: '#1f6feb', sold: '#8b93a1' },
  WORD = { rent: 'For rent', sale: 'For sale', sold: 'Sold', unit: 'Sold', here: 'You looked up' },
  ROOF = 9,
  HIGH = 26,
  STEMS = [30, 64, 98];
let all = [];
export async function loadListings(scene) {
  const r = await ask(DATA + 'listings.json').catch(() => null);
  if (!r?.ok) return 0;
  all = (await r.json()).map((d) => {
    const glow = new T.Mesh(
      new T.BoxGeometry(d.w || 7.4, 13, d.d || 13),
      new T.MeshBasicMaterial({ color: COL[d.kind] || COL.rent, transparent: true, opacity: 0.24, depthWrite: false }),
    );
    glow.rotation.y = -(d.a || 0);
    glow.visible = false;
    scene.add(glow);
    const [price, ...rest] = String(d.text)
      .split(', ')
      .reduce(
        (a, s) =>
          /^\d{3}\D*$/.test(s) && a.length === 1 && /\d$/.test(a[0]) && !/bed/.test(s) ? [a[0] + ',' + s] : [...a, s],
        [],
      );
    return { d, glow, price, more: rest.join(', '), ground: null };
  });
  return all.length;
}
// How far a pin can be seen: across town from the air, a few blocks for rentals, only next door for past sales.
export const reach = (kind, z) => (kind === 'sold' ? 90 : kind === 'sale' ? (z > 25 ? 2000 : 1200) : 400);
export function showListings(me, on = true) {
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
// Nearest first. A pin that would cover a nearer one stands on a taller stem; if that is taken too, it shrinks to a dot.
export function pinLayout(items, size = 1) {
  const taken = [],
    out = [],
    clash = (b) => taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
  for (const m of items) {
    const w = ((m.w + 20) * size) / 2,
      box = (s) => [m.x - w - 3, m.y - s - HIGH * size - 3, m.x + w + 3, m.y - s + 3],
      stem = STEMS.find((s) => !clash(box(s)));
    if (stem !== undefined) taken.push(box(stem));
    out.push({ m, stem: stem ?? 0, dot: stem === undefined });
  }
  return { out, taken };
}
export function pins(root, cam, open) {
  const v = new T.Vector3(),
    live = new Map(),
    ruler = document.createElement('canvas').getContext('2d');
  const screen = (o) => {
    v.set(o.d.x, o.z ?? o.ground + ROOF, -o.d.y).project(cam);
    return v.z < 1 ? [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight] : null;
  };
  const wide = (s) => {
    ruler.font = '700 14px ui-monospace,Menlo,monospace';
    return ruler.measureText(s).width;
  };
  const make = (o) => {
    const { d } = o,
      e = document.createElement(d.address ? 'a' : 'div'),
      stem = document.createElement('i'),
      tag = document.createElement('b'),
      more = document.createElement('small');
    e.className = 'pin ' + (WORD[d.kind] ? d.kind : 'rent');
    tag.append(o.price, more);
    more.textContent = o.more;
    if (o.colour) {
      e.style.setProperty('--p', o.colour);
      e.style.setProperty('--on-ink', o.ink);
    }
    e.append(stem, tag);
    e.title = [WORD[d.kind], d.text, d.address].filter(Boolean).join(' · ');
    if (d.address)
      Object.assign(e, { href: lookUp(d.address, zipAt(d.x, d.y)), target: '_blank', rel: 'noopener noreferrer' });
    if (o.outline || d.kind === 'here') e.onclick = () => open?.(o.outline, [d.x, d.y]);
    root.append(e);
    return e;
  };
  return {
    // Returns the screen boxes in use, so place markers can keep clear of them.
    pick(me, ui) {
      const near = [];
      if (ui.listings)
        for (const o of all) {
          const far = Math.hypot(o.d.x - me.x, o.d.y - me.y);
          if (o.ground == null || far > reach(o.d.kind, me.z)) continue;
          const p = screen(o);
          if (!p || p[0] < -60 || p[0] > innerWidth + 60 || p[1] < -20 || p[1] > innerHeight + 120) continue;
          const close = far < 220 && !!o.more;
          near.push({ o, far, close, x: p[0], y: p[1], w: wide(o.price) + (close ? wide(o.more) + 8 : 0) });
        }
      for (const { o, far, q } of soldNear(me, ui.listings)) {
        o.outline = q.P;
        const p = screen(o);
        if (p && p[0] > -60 && p[0] < innerWidth + 60 && p[1] > -20 && p[1] < innerHeight + 120)
          near.push({
            o,
            far,
            close: far < 140,
            x: p[0],
            y: p[1],
            w: wide(o.price) + (far < 140 ? wide(o.more) + 8 : 0),
          });
      }
      for (const { o, far } of targetNear(me)) {
        const p = screen(o);
        if (p && p[0] > -60 && p[0] < innerWidth + 60 && p[1] > -20 && p[1] < innerHeight + 120)
          near.push({
            o,
            far: Math.min(far, 1) - 2,
            close: true,
            x: p[0],
            y: p[1],
            w: wide(o.price) + wide(o.more) + 8,
          });
      } // the house looked up goes before all others
      near.sort((a, b) => a.far - b.far);
      const { out, taken } = pinLayout(near, ui.scale),
        keep = new Set(near.map((n) => n.o));
      for (const [o, e] of live)
        if (!keep.has(o)) {
          e.remove();
          live.delete(o);
        }
      out.forEach(({ m, stem, dot }, i) => {
        let e = live.get(m.o);
        if (!e) live.set(m.o, (e = make(m.o)));
        e.classList.toggle('dot', dot);
        e.classList.toggle('close', m.close);
        e.style.setProperty('--stem', stem + 'px');
        e.style.zIndex = 99 - i;
        e.style.opacity = m.far < 400 ? 1 : 0.85;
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
export const isListed = (x, y) => all.some(({ d }) => Math.hypot(d.x - x, d.y - y) < 12);
