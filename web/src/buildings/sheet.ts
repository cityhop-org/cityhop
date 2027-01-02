// The letters of all shop signs, on one picture that every square shares. A square only keeps which letters its signs have, two bytes each: a
// picture of all its signs took up to 44 MB of the graphics chip. See mSign in materials.ts for how a sign is put together from them.
import * as T from '../../vendor/three.module.min.js';
import { TYPES } from '../place-types.ts';

// A part of the sheet: where it begins, and how wide it is, in pixels.
export interface Cell {
  x: number;
  y: number;
  w: number;
}
export interface Placed {
  cell: Cell;
  from: number;
}
export const ROW = 72, // pixels, as high as a sign
  WIDE = 2048,
  HIGH = 1024,
  ICON = 48, // pixels, as wide as an icon
  STEP = 8; // where a cell may begin, so that its place fits in a byte
const PAD = 12, // empty pixels around a cell, or the one beside it would show in a sign seen from far away
  BOLD = '700 52px system-ui, sans-serif',
  MONO = '600 34px "JetBrains Mono", ui-monospace, Menlo, monospace',
  // Latin, Greek and Cyrillic: one letter after another, whatever stands beside it. Others join their letters, or write to the left.
  PLAIN = /^[ -~\u00a0-\u024f\u0370-\u03ff\u0400-\u04ff\u2010-\u2026\u20ac\u2122]$/,
  // Chinese, Japanese and Korean: as wide as two others.
  BROAD = /^[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]$/,
  SINGLE =
    /^[ -~\u00a0-\u024f\u0370-\u03ff\u0400-\u04ff\u2010-\u2026\u20ac\u2122\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]*$/;

export class Sheet {
  declare texture: T.Texture;
  declare step: number;
  declare users: number;
  declare private g: CanvasRenderingContext2D;
  declare private cells: Map<string, Cell>;
  declare private widths: Map<string, number>;
  declare private x: number;
  declare private y: number;
  constructor() {
    const c = document.createElement('canvas'),
      g = c.getContext('2d', { willReadFrequently: true });
    if (!g) throw Error('This browser cannot draw signs');
    c.width = WIDE;
    c.height = HIGH;
    g.textBaseline = 'middle';
    g.fillStyle = g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.lineJoin = g.lineCap = 'round';
    g.font = MONO;
    this.g = g;
    this.step = g.measureText('M').width || 20.4; // as wide as every letter on a board
    this.cells = new Map();
    this.widths = new Map();
    this.x = this.y = this.users = 0;
    const t = (this.texture = new T.CanvasTexture(c));
    // How much of a pixel is letter: one byte. The colours are added by the shader.
    t.format = T.RedFormat;
    t.premultiplyAlpha = true;
    t.flipY = false;
    t.anisotropy = 8;
    for (const type of Object.keys(TYPES)) this.icon(type);
  }
  // Room for something new, or null when the sheet is full.
  private room(w: number): Cell | null {
    const all = w + 2 * PAD;
    if (this.x + all > WIDE) {
      this.x = 0;
      this.y += ROW;
    }
    if (this.y + ROW > HIGH) return null;
    const at = { x: this.x + 2 * STEP, y: this.y, w };
    this.x += Math.ceil(all / STEP) * STEP;
    return at;
  }
  private put(key: string, w: number, draw: (at: Cell) => void) {
    const known = this.cells.get(key);
    if (known) return known;
    const at = this.room(w);
    if (!at) return null; // not kept: a narrower one may still fit
    draw(at);
    this.texture.needsUpdate = true;
    this.cells.set(key, at);
    return at;
  }
  // Where the icon of a type of place begins. All of them are in the first row.
  icon(type: string) {
    const at = this.put(`icon ${type}`, ICON, ({ x, y }) => {
      const { g } = this;
      g.save();
      g.translate(x + 3, y + ROW / 2 - 21);
      g.scale(1.75, 1.75);
      if ('Path2D' in globalThis) g.stroke(new Path2D(TYPES[type][2]));
      g.restore();
    });
    return at?.x ?? 0;
  }
  // The name on a board: a cell for each letter, all equally wide, or one for the whole name where that would not do. null: no room left.
  name(text: string): Cell[] | null {
    const all: Cell[] = [];
    for (const c of text.normalize('NFC')) {
      const broad = BROAD.test(c);
      if (!broad && !(PLAIN.test(c) && Math.abs(this.width(c, MONO) - this.step) < 0.5)) {
        const one = this.words(text, MONO, 2);
        return one && [one];
      }
      for (const half of broad ? [0, 1] : [0]) {
        const at = this.letter(c, half);
        if (!at) return null;
        all.push(at);
      }
    }
    return all;
  }
  // A name in plain bold letters, which are not equally wide. Each with where it begins. Some pairs stand closer together than they are wide:
  // that is shared out over the whole name, since asking how wide a text is takes long. Anything but single letters stays in one piece.
  bold(text: string): Placed[] | null {
    const whole = text.normalize('NFC'),
      out: Placed[] = [];
    let to = 0;
    for (const c of SINGLE.test(whole) ? whole : [whole]) {
      const cell = c === ' ' ? null : this.words(c, BOLD, 0);
      if (cell) out.push({ cell, from: to });
      else if (c !== ' ') return null;
      to += this.width(c, BOLD);
    }
    if (out.length < 2 || !to) return out;
    this.g.font = BOLD;
    const closer = this.g.measureText(whole).width / to;
    for (const o of out) o.from *= closer;
    return out;
  }
  // How wide a letter is, asked once.
  private width(c: string, font: string) {
    const key = `${font} ${c}`;
    let w = this.widths.get(key);
    if (w === undefined) {
      this.g.font = font;
      w = this.g.measureText(c).width;
      this.widths.set(key, w);
    }
    return w;
  }
  // half: which one of a letter that is as wide as two. What is left of the other goes into the empty pixels, so that no gap shows between them.
  private letter(c: string, half: number) {
    return this.put(`${half}${c}`, this.step, ({ x, y }) => {
      const { g } = this,
        from = BROAD.test(c) ? this.step - this.width(c, MONO) / 2 : 0;
      g.font = MONO;
      g.save();
      g.beginPath();
      g.rect(x - PAD, y, this.step + 2 * PAD, ROW);
      g.clip();
      g.fillText(c, x + from - half * this.step, y + ROW / 2 + 2);
      g.restore();
    });
  }
  private words(text: string, font: string, down: number) {
    const key = `${font} ${text}`,
      known = this.cells.get(key);
    if (known) return known;
    const w = Math.min(WIDE - 2 * PAD - STEP, Math.ceil(this.width(text, font)) || 1);
    return this.put(key, w, ({ x, y }) => {
      const { g } = this;
      g.font = font;
      g.fillText(text, x, y + ROW / 2 + down, w);
    });
  }
}
