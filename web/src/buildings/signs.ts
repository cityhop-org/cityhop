// All shop signs of one tile, in one mesh, so they cost one draw call. Two kinds: a dark board with an icon and light letters, like the labels
// over the view, for ordinary shops; and plain bold letters for places with a look of their own. The letters are on a sheet, see sheet.ts.
import * as T from '../../vendor/three.module.min.js';
import { onlyOnChip } from '../chip.ts';
import { mSign } from '../materials.ts';
import { TYPES } from '../place-types.ts';
import { at } from './kit.ts';
import type { Plane } from './kit.ts';
import { ROW, STEP, Sheet } from './sheet.ts';
import type { Cell } from './sheet.ts';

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

const LETTER = 20.6,
  PAD = 18,
  EDGE = 6; // pixels beside plain letters
export const BOARD = 0.92; // metres high, the same for every shop, so a row of shops looks like one row
export const boardWidth = (name: string) => ((ROW + 2 * PAD + name.length * LETTER) * BOARD) / ROW;
// The name, cut with an ellipsis when it is longer than the room for it. Letters may be squeezed to three quarters first.
export function shorten(name: string, room: number) {
  const n = Math.floor(room / LETTER / 0.75);
  if (name.length <= n) return name;
  return n < 2 ? '' : name.slice(0, n - 1).trimEnd() + '\u2026';
}

// Two triangles of a sign: a whole board, or one plain letter. All in pixels. w: how wide it is, left: where its letters begin and wide: how wide
// each one is. from: where it begins on the sign, and of: how wide that is.
interface Written {
  s: SignBoard;
  w: number;
  from: number;
  of: number;
  left: number;
  wide: number;
  cells: Cell[];
  icon: number; // where it is on the sheet, 0 for none
  color: string;
}
function letters(sheet: Sheet, s: SignBoard): Written[] | null {
  const all = sheet.bold(s.name),
    last = all?.at(-1);
  if (!all || !last) return all && [];
  const of = last.from + last.cell.w + 2 * EDGE,
    one = { s, of, left: EDGE, icon: 0, color: s.color };
  return all.map(({ cell, from }) => ({ ...one, from, w: cell.w + 2 * EDGE, wide: cell.w, cells: [cell] }));
}
function board(sheet: Sheet, s: SignBoard, type: string): Written[] | null {
  const w = Math.round((s.w * ROW) / s.h),
    room = w - ROW - 2 * PAD,
    text = shorten(s.name, room),
    cells = text ? sheet.name(text) : [];
  if (!cells) return null;
  // Letters are squeezed when there are too many.
  const own = cells.reduce((n, c) => n + c.w, 0),
    wide = cells.length ? Math.min(own, room) / cells.length : 1;
  const [, color] = TYPES[type];
  return [{ s, w, from: 0, of: w, left: text ? ROW + PAD : 0, wide, cells, icon: sheet.icon(type), color }];
}
const write = (sheet: Sheet, s: SignBoard) => (s.board ? board(sheet, s, s.board) : letters(sheet, s));
// The sheet in use. When it is full the next square begins another, and the old one goes with the last square that has signs from it.
let current: Sheet | null = null;
function writeAll(list: SignBoard[]) {
  let sheet = (current ??= new Sheet()),
    all = list.map((s) => write(sheet, s));
  if (all.includes(null) && sheet.users) {
    sheet = current = new Sheet();
    all = list.map((s) => write(sheet, s));
  }
  return { sheet, all: all.flatMap((o) => o ?? []) };
}
// Where the corners of each sign end in such a shape, for who takes a whole sign away.
export const ends = new WeakMap<T.BufferGeometry, number[]>();
const WIDE = 256; // letters in a row of the picture that says which ones they are
export function signs(list: SignBoard[]) {
  const written = list.length ? writeAll(list) : null;
  if (!written?.all.length) return null;
  const { all } = written,
    n = all.length,
    pos = new Float32Array(n * 12),
    nor = new Int8Array(n * 16),
    uv = new Float32Array(n * 8),
    col = new Uint8Array(n * 16),
    line = new Float32Array(n * 16),
    size = new Float32Array(n * 8),
    idx: number[] = [],
    count = all.reduce((sum, o) => sum + o.cells.length, 0),
    which = new Uint8Array(WIDE * Math.max(1, Math.ceil(count / WIDE)) * 2),
    shade = new T.Color();
  let first = 0;
  all.forEach((o, i) => {
    const { s } = o,
      w = s.board ? s.w : Math.min(s.w, (s.h * 1.9 * o.of) / ROW), // keep the letters' shape
      k = w / o.of, // metres a pixel
      h = k * ROW;
    const rgb = shade.set(o.color).getHex(),
      begin = s.s - w / 2 + o.from * k,
      own = o.cells[0]?.w ?? 1;
    for (let c = 0; c < 4; c++) {
      const right = c === 1 || c === 2,
        low = c < 2,
        p = at(s.W, begin + (right ? o.w * k : 0), s.z + (low ? -h : h) / 2, 0.24),
        v = i * 4 + c,
        q = v * 4;
      pos[v * 3] = p[0];
      pos[v * 3 + 1] = p[2];
      pos[v * 3 + 2] = -p[1];
      nor[q] = s.W.dy * 127;
      nor[q + 2] = s.W.dx * 127;
      uv[v * 2] = right ? o.w : 0;
      uv[v * 2 + 1] = low ? ROW : 0;
      col[q] = rgb >> 16;
      col[q + 1] = (rgb >> 8) & 255;
      col[q + 2] = rgb & 255;
      col[q + 3] = o.icon / STEP;
      line[q] = first;
      line[q + 1] = o.cells.length;
      line[q + 2] = o.wide;
      line[q + 3] = own;
      size[v * 2] = o.w;
      size[v * 2 + 1] = o.left;
    }
    for (const c of o.cells) {
      which[first * 2] = c.x / STEP;
      which[first * 2 + 1] = c.y / ROW;
      first++;
    }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const t = new T.DataTexture(which, WIDE, which.length / 2 / WIDE, T.RGFormat);
  t.needsUpdate = true;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.BufferAttribute(nor, 4, true));
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setAttribute('aInk', new T.BufferAttribute(col, 4));
  g.setAttribute('aLine', new T.BufferAttribute(line, 4));
  g.setAttribute('aSize', new T.BufferAttribute(size, 2));
  g.setIndex(idx);
  onlyOnChip(g, ['position', 'normal']); // parts-signs.ts takes some away
  // Plain letters are several pieces that belong together.
  const last: number[] = [];
  all.forEach((o, i) => {
    if (all[i + 1]?.s !== o.s) last.push(i * 4 + 4);
  });
  ends.set(g, last);
  return new T.Mesh(g, mSign(written.sheet, t));
}
