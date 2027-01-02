// Draws flood zones and wildfire on any canvas: on the small map, and on the sheet that lies over the ground in the city. Patterns keep their
// size in pixels, whatever the scale. Also their legend. risk-kinds.ts says how each looks.
import type { Point } from './types.ts';
import type { FireMap, FloodMap } from './risk-files.ts';
import type { Look, Pattern } from './risk-kinds.ts';
import { el } from './element.ts';
import { FIRE_LOOK, FLOOD_LOOK, NO_FIRE } from './risk-kinds.ts';
// k: pixels for each metre. x, y: the metres in the middle. w, h: pixels.
export interface View {
  w: number;
  h: number;
  k: number;
  x: number;
  y: number;
}
const SIZE = 12; // pixels of one piece of a pattern
const DRAW: Record<Pattern, (g: CanvasRenderingContext2D) => void> = {
  bars: (g) => {
    g.lineWidth = 4.5;
    for (const x of [-SIZE, 0, SIZE]) {
      g.moveTo(x - 2, -2);
      g.lineTo(x + SIZE + 2, SIZE + 2);
    }
  },
  blots: (g) => {
    for (const [x, y] of [
      [3, 3],
      [9, 9],
    ]) {
      g.moveTo(x, y);
      g.arc(x, y, 3.6, 0, 7);
    }
    g.fill();
  },
  waves: (g) => {
    g.lineWidth = 2;
    for (const y of [3, 9]) {
      g.moveTo(-3, y);
      for (let x = -3; x < SIZE + 3; x += 6) {
        g.quadraticCurveTo(x + 1.5, y - 3, x + 3, y);
        g.quadraticCurveTo(x + 4.5, y + 3, x + 6, y);
      }
    }
    g.strokeStyle = '#fff';
  },
  lines: (g) => {
    g.lineWidth = 2.5;
    for (const x of [-SIZE, 0, SIZE]) {
      g.moveTo(x - 2, SIZE + 2);
      g.lineTo(x + SIZE + 2, -2);
    }
  },
  dots: (g) => {
    for (const [x, y] of [
      [3, 3],
      [9, 9],
    ]) {
      g.moveTo(x, y);
      g.arc(x, y, 1.9, 0, 7);
    }
    g.fill();
  },
  grid: (g) => {
    g.lineWidth = 2;
    for (const a of [3, 9]) {
      g.moveTo(a, 0);
      g.lineTo(a, SIZE);
      g.moveTo(0, a);
      g.lineTo(SIZE, a);
    }
  },
  cross: (g) => {
    g.lineWidth = 1.6;
    g.moveTo(3, 3);
    g.lineTo(9, 9);
    g.moveTo(9, 3);
    g.lineTo(3, 9);
  },
};
const tiles = new Map<Look, HTMLCanvasElement>();
function tile(look: Look) {
  const known = tiles.get(look);
  if (known) return known;
  const c = el('canvas', { width: SIZE, height: SIZE }),
    g = c.getContext('2d');
  tiles.set(look, c);
  if (!g) return c;
  g.fillStyle = look.ink;
  g.globalAlpha = look.fill;
  g.fillRect(0, 0, SIZE, SIZE);
  g.globalAlpha = 0.85;
  g.strokeStyle = look.ink;
  g.beginPath();
  DRAW[look.pattern](g);
  g.stroke();
  return c;
}
// The lines of a zone, end to end, as closed shapes. Where several meet, any way round gives the same area.
export function closed(lines: Point[][]) {
  const key = ([x, y]: Point) => `${x},${y}`,
    ends = new Map<string, number[]>(),
    used = new Set<number>(),
    out: Point[][] = [];
  lines.forEach((l, n) => {
    for (const k of [key(l[0]), key(l[l.length - 1])]) {
      const at = ends.get(k);
      if (at) at.push(n);
      else ends.set(k, [n]);
    }
  });
  lines.forEach((first, n) => {
    if (used.has(n)) return;
    used.add(n);
    const ring = [...first],
      start = key(first[0]);
    for (;;) {
      const end = key(ring[ring.length - 1]);
      if (end === start) break;
      const next = ends.get(end)?.find((m) => !used.has(m));
      if (next === undefined) break;
      used.add(next);
      const l = lines[next];
      ring.push(...(key(l[0]) === end ? l : [...l].reverse()).slice(1));
    }
    out.push(ring);
  });
  return out;
}
const paths = new WeakMap<FloodMap, Map<Look, Path2D>>();
function pathsOf(d: FloodMap) {
  const known = paths.get(d);
  if (known) return known;
  const made = new Map<Look, Path2D>();
  for (const z of d.zones) {
    if (z.kind === 'water') continue;
    const look = FLOOD_LOOK[z.kind],
      p = made.get(look) ?? new Path2D();
    made.set(look, p);
    for (const ring of closed(z.lines)) {
      ring.forEach(([x, y], i) => {
        if (i) p.lineTo(x, y);
        else p.moveTo(x, y);
      });
      p.closePath();
    }
  }
  paths.set(d, made);
  return made;
}
// Sets the canvas to metres of a county, and gives the way to fill there with a pattern that stays as large as it was.
function begin(g: CanvasRenderingContext2D, v: View, move: FloodMap['move']) {
  const before = g.getTransform();
  g.translate(v.w / 2 + (move.x - v.x) * v.k, v.h / 2 - (move.y - v.y) * v.k);
  g.scale(move.s * v.k, -move.s * v.k);
  const undo = g.getTransform().inverse().multiply(before);
  return (look: Look) => {
    const p = g.createPattern(tile(look), 'repeat');
    p?.setTransform(undo);
    return p ?? look.ink;
  };
}
// land: the county's own outline, in which nothing is known when there is no digital map.
export function drawFlood(g: CanvasRenderingContext2D, v: View, d: FloodMap) {
  g.save();
  const fill = begin(g, v, d.move);
  for (const [look, p] of pathsOf(d)) {
    g.fillStyle = fill(look);
    g.fill(p, 'evenodd');
  }
  g.restore();
}
// Land of a county that is not on the digital map: crosses, and never nothing. lines: its outline, in metres of this page.
export function drawUnknown(g: CanvasRenderingContext2D, v: View, rings: Point[][]) {
  g.save();
  const fill = begin(g, v, { s: 1, x: 0, y: 0 }),
    p = new Path2D();
  for (const r of rings) {
    r.forEach(([x, y], i) => {
      if (i) p.lineTo(x, y);
      else p.moveTo(x, y);
    });
    p.closePath();
  }
  g.fillStyle = fill(FLOOD_LOOK.unmapped);
  g.fill(p, 'evenodd');
  g.restore();
}
// '.' lies in another county.
function lookOf(c: string) {
  if (c === '-') return NO_FIRE;
  return c === '.' ? null : FIRE_LOOK[Number(c)];
}
export function drawFire(g: CanvasRenderingContext2D, v: View, d: FireMap) {
  g.save();
  const { move, cell } = d,
    fill = begin(g, v, move),
    made = new Map<Look, Path2D>(),
    // What is in view, in squares.
    x = ((v.x - move.x) / move.s - d.x) / cell,
    y = (d.y - (v.y - move.y) / move.s) / cell,
    wide = v.w / 2 / v.k / move.s / cell + 1,
    high = v.h / 2 / v.k / move.s / cell + 1;
  for (let j = Math.max(0, Math.floor(y - high)); j < Math.min(d.rows.length, y + high); j++) {
    const row = d.rows[j],
      last = Math.min(row.length, Math.ceil(x + wide));
    for (let i = Math.max(0, Math.floor(x - wide)); i < last;) {
      const c = row[i],
        from = i;
      while (i < last && row[i] === c) i++;
      const look = lookOf(c);
      if (!look) continue;
      const p = made.get(look) ?? new Path2D();
      made.set(look, p);
      p.rect(d.x + from * cell, d.y - (j + 1) * cell, (i - from) * cell, cell);
    }
  }
  for (const [look, p] of made) {
    g.fillStyle = fill(look);
    g.fill(p);
  }
  g.restore();
}
const CSS = `.risk-key{margin:0;padding:5px 12px 7px;border-top:1px solid var(--line);font:12px/17px var(--ui);color:var(--text)}.risk-key ul{display:flex;flex-wrap:wrap;gap:0 9px;margin:0;padding:0;list-style:none}.risk-key b{font-weight:600}.risk-key i{display:inline-block;width:16px;height:11px;margin-right:4px;vertical-align:-1px;border:1px solid color-mix(in srgb,var(--text) 55%,transparent);background-color:#d9d6cc;background-size:12px 12px}.risk-key p{margin:0;color:var(--muted)}#layered .risk-key{padding:0 16px 12px;border:0}@media(max-height:780px){#map.big:has(.risk-key) canvas{height:128px}}`;
let worn = false;
// What the patterns mean. short: on the small map, where a layer has one line and only what is drawn somewhere near is named. Each pattern is
// named in full beside the switches, see sourcepanel.ts.
export function legend(flooded: Look[] | null, burned: Look[] | null, short: boolean) {
  if (!worn) document.head.append(el('style', { textContent: CSS }));
  worn = true;
  const line = (title: string, looks: Look[], empty: string) =>
    el(
      'ul',
      {},
      el('li', {}, el('b', { textContent: title })),
      !looks.length && el('li', { textContent: empty }),
      ...looks.map((look) => {
        const i = el('i');
        i.style.backgroundImage = `url(${tile(look).toDataURL()})`;
        return el('li', { title: look.name }, i, short ? look.short : look.name);
      }),
    );
  return el(
    'div',
    { className: 'risk-key' },
    flooded && line('Flood', flooded, 'minimal hazard'),
    burned && line('Wildfire', burned, 'low all over'),
    el('p', {
      textContent: short
        ? 'No pattern: low, not \u201cno risk\u201d'
        : 'No pattern: FEMA says minimal hazard, the Forest Service low. Neither says \u201cno risk\u201d.',
    }),
  );
}
// All there are, in order, each look once.
export const FLOODED = [FLOOD_LOOK.high, FLOOD_LOOK.coast, FLOOD_LOOK.moderate, FLOOD_LOOK.levee, FLOOD_LOOK.unmapped];
export const BURNED = [...FIRE_LOOK.filter((l) => l !== null), NO_FIRE];
// Those that a county has anywhere.
export const looksIn = (floods: FloodMap[], fires: FireMap[], unknown: boolean): [flood: Look[], fire: Look[]] => {
  const kinds = new Set(floods.flatMap((d) => d.zones.map((z) => (z.kind === 'water' ? '' : FLOOD_LOOK[z.kind].name)))),
    letters = new Set(fires.flatMap((d) => d.rows.flatMap((r) => [...new Set(r)]))),
    has = (l: Look) => kinds.has(l.name) || (unknown && l === FLOOD_LOOK.unmapped);
  return [
    FLOODED.filter(has),
    BURNED.filter((l) => (l === NO_FIRE ? letters.has('-') : FIRE_LOOK.some((m, i) => m === l && letters.has(`${i}`)))),
  ];
};
