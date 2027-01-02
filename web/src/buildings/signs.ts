// All shop signs of one tile, on one shared picture, so a tile's signs cost one draw call. Two kinds: a dark board with an icon
// and light letters, like the labels over the view, for ordinary shops; and plain bold letters for places with a look of their own.
import * as T from '../../vendor/three.module.min.js';
import { mSign, once } from '../materials.ts';
import { TYPES } from '../place-types.ts';
import { at } from './kit.ts';
import type { Plane } from './kit.ts';

// One sign as plan() makes it: its wall, the middle along that wall, size, height of the middle, and the words.
export interface SignBoard {
  W: Plane;
  s: number;
  w: number;
  h: number;
  z: number;
  name: string;
  color: string;
  board?: string | false; // the type of place for a dark board, else plain letters
  at?: Plane; // the wall itself, where W stands in front of it
}
// Where a sign lies on the shared picture.
interface Spot {
  x: number;
  y: number;
  w: number;
}

const ROW = 72,
  WIDE = 2048,
  FONT = '700 52px system-ui, sans-serif',
  MONO = '600 34px "JetBrains Mono", ui-monospace, Menlo, monospace',
  LETTER = 20.6,
  PAD = 18;
export const BOARD = 0.92; // metres high, the same for every shop, so a row of shops looks like one row
export const boardWidth = (name: string) => ((ROW + 2 * PAD + name.length * LETTER) * BOARD) / ROW;
// The name, cut with an ellipsis when it is longer than the room for it. Letters may be squeezed to three quarters first.
export function shorten(name: string, room: number) {
  const n = Math.floor(room / LETTER / 0.75);
  if (name.length <= n) return name;
  return n < 2 ? '' : name.slice(0, n - 1).trimEnd() + '\u2026';
}

function board(g: CanvasRenderingContext2D, type: string, s: SignBoard, o: Spot) {
  const [, color, icon] = TYPES[type],
    text = shorten(s.name, o.w - ROW - 2 * PAD);
  g.fillStyle = '#131416';
  g.fillRect(o.x, o.y, o.w, ROW);
  g.strokeStyle = '#4b4e55';
  g.lineWidth = 3;
  g.strokeRect(o.x + 1.5, o.y + 1.5, o.w - 3, ROW - 3);
  if (text) {
    g.fillStyle = '#4b4e55';
    g.fillRect(o.x + ROW - 1, o.y, 2, ROW);
  }
  g.save();
  g.translate(o.x + (text ? ROW : o.w) / 2 - 21, o.y + ROW / 2 - 21);
  g.scale(1.75, 1.75);
  g.strokeStyle = color;
  g.lineWidth = 2;
  g.lineJoin = g.lineCap = 'round';
  if ('Path2D' in globalThis) g.stroke(new Path2D(icon));
  g.restore();
  g.font = MONO;
  g.fillStyle = '#f4f4f1';
  g.fillText(text, o.x + ROW + PAD, o.y + ROW / 2 + 2, o.w - ROW - 2 * PAD);
}

export function signs(list: SignBoard[]) {
  if (!list.length) return null;
  const c = document.createElement('canvas'),
    g = c.getContext('2d');
  if (!g) return null;
  let x = 0,
    y = 0;
  c.width = WIDE;
  g.font = FONT; // resizing a canvas resets its font
  const spots = list.map((s): Spot => {
    const w = Math.min(WIDE - 8, s.board ? Math.round((s.w * ROW) / s.h) : Math.ceil(g.measureText(s.name).width) + 12);
    if (x + w > WIDE) {
      x = 0;
      y += ROW + 2;
    }
    const o = { x, y, w };
    x += w + 4;
    return o;
  });
  c.height = Math.min(4096, y + ROW);
  g.textBaseline = 'middle';
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  list.forEach((s, i) => {
    const o = spots[i];
    if (o.y + ROW > c.height) return;
    if (s.board) board(g, s.board, s, o);
    else {
      g.font = FONT;
      g.fillStyle = s.color;
      g.fillText(s.name, o.x + 6, o.y + ROW / 2, o.w - 12);
    }
    const w = s.board ? s.w : Math.min(s.w, (s.h * 1.9 * o.w) / ROW),
      h = (w * ROW) / o.w,
      n = pos.length / 3; // keep the letters' shape
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const p = at(s.W, s.s + (a * w) / 2, s.z + (b * h) / 2, 0.24);
      pos.push(p[0], p[2], -p[1]);
      nor.push(s.W.dy, 0, s.W.dx);
      uv.push((o.x + (a > 0 ? o.w : 0)) / WIDE, 1 - (o.y + (b < 0 ? ROW : 0)) / c.height);
    }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  });
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  once(t, c);
  const b = new T.BufferGeometry();
  b.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  b.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  b.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  b.setIndex(idx);
  return new T.Mesh(b, mSign(t));
}
