// The same borders on the small map, in the same patterns. What is on view is worked out piece by piece, and kept.
import type { Areas, Box, Kind, Run } from './areas.ts';
import { on } from './sources.ts';
import { KINDS, dividing, switchOf } from './areas.ts';
import { DASHES } from './border-looks.ts';
// What the small map says about a paint. v: pixels for each metre, and the metres in its middle. r: pixels of the screen for one of the page.
export interface Paint {
  w: number;
  h: number;
  r: number;
  v: { k: number; x: number; y: number };
}
const CELL = 2048, // metres, and for a large county twice as much, or four times, and so on
  ACROSS = 16, // so that no more than about this many lie side by side
  PIECE = 96,
  LONG = 384,
  TIME = 4; // ms for each paint. A whole county takes some of them
const isOn = (k: Kind) => on(switchOf(k));
// On a dark map, on a light one, and how wide.
const INK: Record<Kind, [dark: string, light: string, wide: number]> = {
  counties: ['#5df0b4', '#0b7a55', 2.2],
  districts: ['#a8f7d5', '#0b7a55', 2],
  highs: ['#a8f7d5', '#0b7a55', 1.5],
  uppers: ['#d9fff0', '#0b7a55', 1.5],
  middles: ['#d9fff0', '#0b7a55', 1.5],
  firsts: ['#d9fff0', '#0b7a55', 1.5],
  cities: ['#ffffff', '#1b1f24', 1.5],
  zips: ['#c3f5e2', '#0b7a55', 1.8],
};
export function borderMap() {
  let areas: Areas = {},
    cells = new Map<string, Run[]>(),
    was = '';
  // A town or a county stands still on the map, and then its lines are drawn once, on a sheet of their own.
  const sheet = { c: document.createElement('canvas'), key: '' };
  const cell = (i: number, j: number, size: number, until: number) => {
    const k = `${i}_${j}_${size}`,
      old = cells.get(k);
    if (old) return old;
    if (performance.now() > until) return null;
    const box: Box = [i * size, j * size, (i + 1) * size, (j + 1) * size],
      made = dividing(areas, box, isOn, Math.min(LONG, (PIECE * size) / CELL));
    cells.set(k, made);
    return made;
  };
  const paths = ({ w, h, v }: Paint) => {
    const until = performance.now() + TIME,
      wide = w / 2 / v.k,
      high = h / 2 / v.k,
      size = CELL * 2 ** Math.max(0, Math.ceil(Math.log2((2 * wide) / CELL / ACROSS))),
      out = new Map<Kind, Path2D>();
    let missing = 0;
    for (let i = Math.floor((v.x - wide) / size); i * size < v.x + wide; i++)
      for (let j = Math.floor((v.y - high) / size); j * size < v.y + high; j++) {
        const made = cell(i, j, size, until);
        if (!made) missing++;
        for (const { kind, points } of made ?? []) {
          const p = out.get(kind) ?? new Path2D();
          out.set(kind, p);
          points.forEach(([x, y], n) => {
            const a = w / 2 + (x - v.x) * v.k,
              b = h / 2 - (y - v.y) * v.k;
            if (n) p.lineTo(a, b);
            else p.moveTo(a, b);
          });
        }
      }
    return missing ? null : out;
  };
  const ink = (g: CanvasRenderingContext2D, now: Paint, light: boolean) => {
    const all = paths(now);
    if (!all) return; // all at once a moment later, rather than one piece after the other
    g.save();
    g.setTransform(now.r, 0, 0, now.r, 0, 0);
    g.lineJoin = 'round';
    for (const k of [...KINDS].reverse()) {
      const p = all.get(k),
        [dark, onLight, size] = INK[k];
      if (!p) continue;
      g.lineCap = k === 'zips' ? 'round' : 'butt';
      g.setLineDash(DASHES[k]);
      // A rim sets it apart from the streets.
      g.globalAlpha = 0.6;
      g.strokeStyle = light ? '#fff' : '#06120e';
      g.lineWidth = size + 2;
      g.stroke(p);
      g.globalAlpha = 1;
      g.strokeStyle = light ? onLight : dark;
      g.lineWidth = size;
      g.stroke(p);
    }
    g.restore();
  };
  return {
    know(a: Areas) {
      areas = a;
      cells = new Map();
      was = sheet.key = '';
    },
    draw(g: CanvasRenderingContext2D, now: Paint) {
      const { w, h, r, v } = now;
      if (!areas.counties || !v.k) return;
      const light = document.documentElement.dataset.theme === 'simple',
        key = [w, h, r, v.k, v.x, v.y, cells.size, light].join(),
        still = key === was;
      was = key;
      if (!still) {
        ink(g, now, light);
        return;
      }
      if (sheet.key !== key) {
        sheet.c.width = w * r;
        sheet.c.height = h * r;
        const s = sheet.c.getContext('2d');
        if (!s) return;
        ink(s, now, light);
        sheet.key = key;
      }
      g.drawImage(sheet.c, 0, 0, w, h);
    },
  };
}
