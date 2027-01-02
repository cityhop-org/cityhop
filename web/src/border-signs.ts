// The names at a border: what lies behind it above, this side below, and between them the line as it is drawn. One close to the ground, a few
// from the air. They hang where you meet the line: ahead of you rather than beside you.
import type { Kind, Run } from './areas.ts';
import type { Point, Rider } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { at } from './world.ts';
import type { Crossed } from './both-sides.ts';
import { COLOURS, sample } from './border-looks.ts';
import { el } from './element.ts';
const NEAR = 170, // metres, on the ground
  FAR = 1300,
  MOST = 3,
  HIGH = 4.4, // metres over the line
  BESIDE = 36, // metres from the line to where the names, and the facts for the panel, are looked up
  STAY = 1.5, // a sign moves only for a place that is this much better
  APART = 130, // pixels
  ROOM = 90; // to a panel, for half of a sign
const PANELS = ['hud', 'map', 'home', 'layered', 'filter', 'fly', 'go', 'saved', 'sides', 'weather'];
const STYLE = `.end{position:absolute;left:0;top:0;width:max-content;max-width:290px;padding:5px 9px;border:1px solid var(--line-strong);border-radius:var(--r-in);background:var(--panel);font:600 12px/1.35 var(--ui);color:var(--text);text-align:center;white-space:pre-line;letter-spacing:0;text-transform:none;min-height:0;cursor:pointer;pointer-events:auto}.end:is(:hover,:focus-visible){border-color:var(--text);background:var(--bg)}.end span{display:block}
.end small{display:block;font:inherit;font-weight:400;color:var(--muted)}.end svg{display:block;width:0;min-width:100%;height:4px;margin:4px 0 3px;overflow:visible;stroke:var(--c);stroke-width:2.5}[data-theme=simple] .end svg{stroke:#0f8a63}`;
export interface Met {
  x: number;
  y: number;
  nx: number;
  ny: number;
  kind: Kind;
  cost: number;
}
// The best place for a sign on each line within reach and in view, best first. What lies ahead counts as closer.
export function meet(
  me: Pick<Rider, 'x' | 'y' | 'a'>,
  runs: Run[],
  reach: number,
  seen: (x: number, y: number) => boolean = () => true,
): Met[] {
  const out: Met[] = [];
  for (const { kind, points } of runs) {
    let best: Met | null = null;
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1],
        [bx, by] = points[i],
        l = Math.hypot(bx - ax, by - ay);
      if (Math.hypot(ax - me.x, ay - me.y) > reach + l) continue;
      for (const t of [0.17, 0.5, 0.83]) {
        const x = ax + (bx - ax) * t,
          y = ay + (by - ay) * t,
          d = Math.hypot(x - me.x, y - me.y),
          ahead = d ? ((x - me.x) * Math.sin(me.a) + (y - me.y) * Math.cos(me.a)) / d : 1,
          cost = d * (1 + 2 * (1 - ahead));
        if (d < reach && (!best || cost < best.cost) && seen(x, y))
          best = { x, y, nx: (ay - by) / l, ny: (bx - ax) / l, kind, cost };
      }
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => a.cost - b.cost);
}
// A spot on each side of a line: behind it as seen from the rider, and before it.
export function across(me: Pick<Rider, 'x' | 'y'>, { x, y, nx, ny, kind }: Omit<Met, 'cost'>): Crossed {
  const side = (me.x - x) * nx + (me.y - y) * ny > 0 ? BESIDE : -BESIDE;
  return { kind, there: [x - nx * side, y - ny * side], here: [x + nx * side, y + ny * side] };
}
function board(kind: Kind, there: string, here: string) {
  const e = el(
    'button',
    { type: 'button', className: 'end', title: 'Compare both sides' },
    el('span', { textContent: there }),
    sample(kind),
    el('small', { textContent: here }),
  );
  e.style.setProperty('--c', COLOURS[kind]);
  return e;
}
interface Sign extends Met {
  e: HTMLElement;
  z: number;
}
// A short piece of line around a sign, to weigh its place again.
const around = ({ kind, x, y, nx, ny }: Met): Run => ({
  kind,
  from: 0,
  points: [
    [x - ny, y + nx],
    [x + ny, y - nx],
  ],
});
// open: shows what is known about both sides.
export function signs(root: HTMLElement, cam: T.Camera, open: (c: Crossed) => void) {
  const live = new Map<string, Sign>(),
    v = new T.Vector3(),
    style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);
  let size = 1,
    panels: DOMRect[] = []; // a sign behind one would only be seen in part
  const screen = (x: number, y: number, z: number): Point | null => {
    v.set(x, z, -y).project(cam);
    return v.z < 1 ? [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight] : null;
  };
  const over = (q: Pick<Met, 'x' | 'y'>) => (at(q.x, q.y) ?? 0) + HIGH;
  const inView = (q: Pick<Met, 'x' | 'y'>): Point | null => {
    const p = screen(q.x, q.y, over(q));
    if (!p || p[0] < 60 || p[0] > innerWidth - 60 || p[1] < 90 || p[1] > innerHeight - 40) return null;
    return panels.some((b) => p[0] > b.left - ROOM && p[0] < b.right + ROOM && p[1] > b.top && p[1] < b.bottom + 50)
      ? null
      : p;
  };
  type Names = (there: Point, here: Point, kind: Kind) => [string, string];
  // Hangs it up, or leaves it where it hangs while that is about as good.
  const hang = (me: Rider, key: string, q: Met, there: string, here: string) => {
    const old = live.get(key),
      now = old && inView(old) && meet(me, [around(old)], FAR).at(0);
    if (now && now.cost < q.cost * STAY + 6) return;
    const e = old?.e ?? board(q.kind, there, here);
    if (!old) root.append(e);
    const where = across(me, q);
    e.onclick = () => {
      e.blur(); // the space bar is for the ride
      open(where);
    };
    live.set(key, { ...q, e, z: over(q) });
  };
  return {
    // names: what lies at two spots, one on each side.
    pick(me: Rider, runs: Run[], names: Names, scale: number) {
      size = scale;
      const words = ({ there, here, kind }: Crossed) => names(there, here, kind);
      panels = PANELS.flatMap((id) => document.getElementById(id)?.getBoundingClientRect() ?? []);
      const used = new Set<string>(),
        taken: Point[] = [],
        most = me.z > 40 ? MOST : 1;
      for (const q of meet(me, runs, Math.min(FAR, NEAR + 5 * me.z), (x, y) => inView({ x, y }) !== null)) {
        if (used.size >= most) break;
        const p = inView(q);
        if (!p || taken.some((o) => Math.hypot(o[0] - p[0], o[1] - p[1]) < APART)) continue;
        const [there, here] = words(across(me, q)),
          key = [q.kind, there, here].join('|');
        if (!there || !here || used.has(key)) continue;
        used.add(key);
        taken.push(p);
        hang(me, key, q, there, here);
      }
      for (const [k, q] of live)
        if (!used.has(k)) {
          q.e.remove();
          live.delete(k);
        }
    },
    // Once a frame.
    move() {
      for (const q of live.values()) {
        const p = screen(q.x, q.y, q.z);
        q.e.style.visibility = p ? 'visible' : 'hidden';
        if (p)
          q.e.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px) scale(${size}) translate(-50%,-100%)`;
      }
    },
  };
}
