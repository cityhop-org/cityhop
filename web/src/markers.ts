// Place markers: a small icon for the type of place, with its name when there is room. Drawn as HTML over the 3D view,
// so text stays sharp and nearer places can push away farther ones instead of piling up.
import type { Config } from './config.ts';
import type { Place, Point, Rider, Tile } from './types.ts';
import type { LayerPlace } from './layers.ts';
import * as T from '../vendor/three.module.min.js';
import { lookUp } from './links.ts';
import { zipAt } from './geo.ts';
import { layerPlaces } from './layers.ts';
import { TYPES, typeOf } from './place-types.ts';
export { TYPES, typeOf };
const ALL: typeof TYPES = { ...TYPES, layer: ['Layer', '#ffd166', TYPES.civic[2]] };
// Choose what to show, nearest first. Boxes are [x, y, name width] in pixels; a name that would overlap is dropped to its icon, an icon that would overlap is hidden.
type Box = [x0: number, y0: number, x1: number, y1: number];
interface Icon {
  x: number;
  y: number;
  w: number;
  d: number;
  p?: { type?: string };
}
export function layout<I extends Icon>(items: I[], mode: Config['markers'], size = 1, busy: Box[] = []) {
  const taken = [...busy],
    out: { m: I; named: boolean }[] = [],
    clash = (b: Box) => taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]),
    r = 15 * size;
  for (const m of items) {
    const icon: Box = [m.x - r, m.y - r, m.x + r, m.y + r];
    if (clash(icon)) continue;
    const wants = mode === 'names' || (mode === 'near' && m.d < (m.p?.type === 'home' ? 60 : 130)),
      full: Box = [icon[0], icon[1], m.x + r + m.w * size + 12, icon[3]],
      named = wants && !clash(full);
    const b = named ? full : icon;
    taken.push([b[0] - 4, b[1] - 4, b[2] + 4, b[3] + 4]);
    out.push({ m, named });
    if (out.length >= 24) break;
  }
  return out;
}
const NS = 'http://www.w3.org/2000/svg',
  ruler = 'document' in globalThis ? document.createElement('canvas').getContext('2d') : null;
type Spot = Place | LayerPlace;
function about(p: Spot, label: string) {
  if (p.address) return `${p.address}: search for its listing`;
  return 'layer' in p ? `${p.name}\n${p.layer.source}, ${p.layer.updated}` : `${p.name}, ${label}`;
}
interface Seen {
  p: Spot;
  d: number;
}
// The places of a square that may show, added to near.
function addPlaces(
  near: Seen[],
  t: Tile,
  me: Pick<Rider, 'x' | 'y' | 'z'>,
  ui: Config,
  skip: (x: number, y: number) => boolean,
) {
  for (const p of t.places ?? []) {
    p.type ??= typeOf(p.cat);
    const home = p.type === 'home';
    if (!ui.types[p.type] || (home && (p.listed ??= skip(p.x, p.y)))) continue;
    const d = Math.hypot(p.x - me.x, p.y - me.y);
    if (home ? d < 110 && me.z < 70 : d < ui.distance) near.push({ p, d });
  }
}
// A layer says more than the plain map name, so a school that is in one loses its own.
function addLayers(near: Seen[], extra: Seen[]) {
  const schools = extra.filter(({ p }) => p.cat === 'school');
  for (let i = near.length; i--;) {
    const q = near[i].p;
    if (q.cat === 'school' && schools.some(({ p }) => Math.hypot(p.x - q.x, p.y - q.y) < 60)) near.splice(i, 1);
  }
  near.push(...extra);
}
export function markers(root: HTMLElement, tiles: Map<string, Tile>, cam: T.Camera) {
  const live = new Map<Spot, HTMLElement>(),
    v = new T.Vector3();
  const make = (p: Spot) => {
    const [label, color, d] = ALL[p.type ?? typeOf(p.cat)],
      e = document.createElement(p.address ? 'a' : 'div'),
      i = document.createElement('i'),
      s = document.createElementNS(NS, 'svg'),
      q = document.createElementNS(NS, 'path'),
      n = document.createElement('span');
    s.setAttribute('viewBox', '0 0 24 24');
    q.setAttribute('d', p.cat === 'school' ? 'M2 9l10-5 10 5-10 5zM6 12v5l6 3 6-3v-5M22 9v8' : d);
    s.append(q);
    i.append(s);
    n.textContent = p.name;
    e.className = 'mk';
    e.title = about(p, label);
    if (p.address)
      Object.assign(e, { href: lookUp(p.address, zipAt(p.x, p.y)), target: '_blank', rel: 'noopener noreferrer' });
    e.style.setProperty('--c', color);
    e.append(i, n);
    root.append(e);
    return e;
  };
  const screen = (p: Spot): Point | null => {
    v.set(p.x, p.z, -p.y).project(cam);
    return v.z < 1 ? [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight] : null;
  };
  // How wide the name of a place is, measured once.
  const widthOf = (p: Spot) => {
    if (!p.w && ruler) {
      ruler.font = '600 13px system-ui';
      p.w = Math.min(190, ruler.measureText(p.name).width);
    }
    return p.w ?? 0;
  };
  // Those on the screen, without a second one of the same name close by.
  const inView = (near: Seen[]) => {
    const items: (Icon & { p: Spot })[] = [],
      seen: Spot[] = [];
    for (const { p, d } of near) {
      if (p.type !== 'home' && seen.some((q) => q.name === p.name && Math.hypot(q.x - p.x, q.y - p.y) < 70)) continue;
      const at = screen(p);
      if (!at || at[0] < -40 || at[0] > innerWidth + 40 || at[1] < -40 || at[1] > innerHeight + 40) continue;
      seen.push(p);
      items.push({ p, d, x: at[0], y: at[1], w: widthOf(p) });
    }
    return items;
  };
  return {
    pick(me: Rider, ui: Config, busy: Box[], skip: (x: number, y: number) => boolean = () => false) {
      const near: Seen[] = [];
      if (ui.markers !== 'off') {
        for (const t of tiles.values()) addPlaces(near, t, me, ui, skip);
        addLayers(near, layerPlaces(me, ui.distance));
      }
      near.sort((a, b) => a.d - b.d);
      const chosen = layout(inView(near), ui.markers, ui.scale, busy);
      const keep = new Set(chosen.map((c) => c.m.p));
      for (const [p, e] of live)
        if (!keep.has(p)) {
          e.remove();
          live.delete(p);
        }
      for (const { m, named } of chosen) {
        let e = live.get(m.p);
        if (!e) live.set(m.p, (e = make(m.p)));
        e.classList.toggle('named', named);
        e.style.opacity = String(Math.min(1, Math.max(0.35, 1.25 - m.d / ui.distance)));
      }
    },
    move() {
      for (const [p, e] of live) {
        const at = screen(p);
        e.style.visibility = at ? 'visible' : 'hidden';
        if (at) e.style.transform = `translate(${at[0].toFixed(1)}px,${at[1].toFixed(1)}px)`;
      }
    },
    count: () => live.size,
  };
}
