// The label over the home whose card is open: address and price above the roof, with a thin line down to it. It keeps its size, stays
// inside the part of the window that is free, and hides while the home is behind the rider. It is SVG because that takes its place as
// numbers, so moving it every frame makes no text and no objects.
import type { Home, Vec3 } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { S } from './tile-mesh.ts';
import { chosen } from './listings.ts';
import { ui } from './config.ts';
// What is free of panels, in pixels.
export interface Free {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
// Where the middle of the label's lower edge goes, and whether there is room for the line to the roof.
export interface Spot {
  x: number;
  y: number;
  line: boolean;
}
const GAP = 26,
  PAD = 12,
  ROOF = 2.6, // metres from the walls to the top of a steep roof, and to where the line ends
  TIP = 0.9,
  clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
// tip: the middle of the roof on the screen. high: the highest point of the home, so the label stands above all of it.
export function place(out: Spot, tipX: number, tipY: number, high: number, wide: number, tall: number, free: Free) {
  out.x = Math.round(clamp(tipX, free.left + wide / 2, Math.max(free.left, free.right - wide / 2)));
  out.y = Math.round(clamp(high - GAP, free.top + tall, Math.max(free.top + tall, free.bottom)));
  out.line = tipY > out.y + 4;
}
// As much of a text as fits.
export function shorten(text: string, room: number, width: (s: string) => number) {
  if (width(text) <= room) return text;
  let s = text;
  while (s.length > 4 && width(s + '…') > room) s = s.slice(0, -1).trimEnd();
  return s + '…';
}
const NS = 'http://www.w3.org/2000/svg',
  part = <K extends keyof SVGElementTagNameMap>(kind: K, name: string): SVGElementTagNameMap[K] => {
    const e = document.createElementNS(NS, kind);
    e.setAttribute('class', name);
    return e;
  };
// The short lines in the corners that every panel has.
const corners = (w: number, h: number, l = 9) =>
  [
    [0, 0, 1, 1],
    [w, 0, -1, 1],
    [0, h, 1, -1],
    [w, h, -1, -1],
  ]
    .map(([x, y, a, b]) => `M${x + a * l} ${y}H${x}V${y + b * l}`)
    .join('');
const sloping = (q: Home) => q.kind === 1 || q.kind === 2;
// Where its line ends: in the middle of the roof, or on the flat that was clicked.
function tipOf(q: Home): Vec3 {
  const x = (q.x0 + q.x1) / 2,
    y = (q.y0 + q.y1) / 2;
  if (!q.flat) return [x, y, q.top + (sloping(q) ? TIP : 0)];
  const [walls] = q.flat.paths,
    at = walls.closed ? [x, y] : walls.points[walls.points.length >> 1];
  return [at[0], at[1], q.flat.high];
}
export function homeLabel(root: HTMLElement, cam: T.Camera, card: HTMLElement) {
  const svg = part('svg', 'over'),
    under = part('line', 'under'),
    line = part('line', 'down'),
    tag = part('g', 'tag'),
    back = part('rect', 'back'),
    ticks = part('path', 'ticks'),
    title = part('text', 'name'),
    price = part('text', 'say'),
    move = svg.createSVGTransform(),
    v = new T.Vector3(),
    spot: Spot = { x: 0, y: 0, line: false },
    free: Free = { left: 0, top: 0, right: 0, bottom: 0 };
  let home: Home | null = null,
    tip: Vec3 = [0, 0, 0],
    said: readonly [string, string] = ['', ''],
    wide = 0,
    tall = 0,
    shown = false;
  svg.id = 'homelabel';
  svg.setAttribute('aria-hidden', 'true'); // the card says all of it
  move.setTranslate(0, 0);
  tag.transform.baseVal.appendItem(move);
  const at = tag.transform.baseVal.getItem(0);
  tag.append(back, ticks, title, price);
  svg.append(under, line, tag);
  root.append(svg);
  const show = (yes: boolean) => {
    if (yes === shown) return;
    shown = yes;
    svg.style.visibility = yes ? 'visible' : 'hidden';
    if (!yes) chosen.box.fill(0);
  };
  // The panels around the free part. Read when something changed size, never while riding.
  function look() {
    const edge = 8,
      b = card.getBoundingClientRect(),
      sheet = b.width > innerWidth * 0.7;
    free.left = edge;
    free.right = (b.width && !sheet ? b.left : innerWidth) - edge;
    free.bottom = (b.width && sheet ? b.top : innerHeight) - edge;
    free.top = edge;
    for (const id of ['hud', 'go', 'compass']) {
      const p = document.getElementById(id)?.getBoundingClientRect();
      if (p && p.height && p.top < innerHeight / 4) free.top = Math.max(free.top, p.bottom + edge);
    }
  }
  function draw() {
    if (!home) return;
    look();
    const k = ui.scale,
      room = free.right - free.left - 2 * PAD * k,
      fill = (e: SVGTextElement, text: string) => {
        e.textContent = shorten(text, room, (s) => {
          e.textContent = s;
          return e.getComputedTextLength();
        });
        return e.getComputedTextLength();
      };
    wide = Math.ceil(Math.max(fill(title, said[0]), fill(price, said[1])) + 2 * PAD * k);
    tall = Math.round((said[1] ? 50 : 30) * k);
    // The group hangs from the middle of its lower edge.
    for (const [name, n] of [
      ['x', -wide / 2],
      ['y', -tall],
      ['width', wide],
      ['height', tall],
    ] as const)
      back.setAttribute(name, String(n));
    ticks.setAttribute('d', corners(wide, tall));
    ticks.setAttribute('transform', `translate(${-wide / 2} ${-tall})`);
    title.setAttribute('y', String(20 * k - tall));
    price.setAttribute('y', String(39 * k - tall));
  }
  addEventListener('resize', draw);
  new ResizeObserver(draw).observe(card);
  // Where a point of the home is on the screen, in v. False when it is behind the eye.
  const see = (q: Home, x: number, y: number, z: number) => {
    v.set(q.t.i * S + x, z, -(q.t.j * S + y)).project(cam);
    v.x = ((v.x + 1) / 2) * innerWidth;
    v.y = ((1 - v.y) / 2) * innerHeight;
    return v.z < 1;
  };
  // The highest spot on the screen of its roof, whose middle is at y.
  const roofOf = (q: Home, y: number) => {
    let high = y;
    if (sloping(q) && see(q, tip[0], tip[1], q.top + ROOF)) high = v.y;
    for (let i = 0; i < 4; i++) if (see(q, i & 1 ? q.x0 : q.x1, i & 2 ? q.y0 : q.y1, q.top)) high = Math.min(high, v.y);
    return high;
  };
  const end = (e: SVGLineElement, x: number, y: number, X: number, Y: number) => {
    e.x1.baseVal.value = x;
    e.y1.baseVal.value = y;
    e.x2.baseVal.value = X;
    e.y2.baseVal.value = Y;
  };
  return {
    say(q: Home, words: readonly [string, string]) {
      home = chosen.home = q;
      tip = tipOf(q);
      said = words;
      draw();
    },
    clear() {
      home = chosen.home = null;
      show(false);
    },
    // Once a frame.
    move() {
      const q = home;
      if (!q) return;
      if (!q.t.g?.parent || !see(q, ...tip)) {
        show(false);
        return;
      }
      const x = v.x,
        y = v.y,
        high = q.flat ? y : roofOf(q, y);
      place(spot, x, y, high, wide, tall, free);
      at.setTranslate(spot.x, spot.y);
      const Y = spot.line ? y : spot.y,
        X = spot.line ? x : spot.x;
      end(under, spot.x, spot.y, X, Y);
      end(line, spot.x, spot.y, X, Y);
      const { box } = chosen;
      box[0] = spot.x - wide / 2;
      box[1] = spot.y - tall;
      box[2] = spot.x + wide / 2;
      box[3] = spot.y;
      show(true);
    },
  };
}
