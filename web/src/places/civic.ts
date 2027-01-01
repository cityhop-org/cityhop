// School and fire station: brick, with the parts people know them by.
import type { PlaceBuilding } from '../formats.ts';
import type { Point } from '../types.ts';
import type * as T from '../../vendor/three.module.min.js';
import type { Kit } from '../buildings/kit.ts';
import type { PlaceSite, Shell } from './common.ts';
import {
  K,
  WHITE,
  STEEL,
  BRICKS,
  rgb,
  rng,
  at,
  board,
  wallQuad,
  shell,
  flatRoof,
  letter,
  coping,
  walls,
  windows,
  nearest,
} from './common.ts';

const RED = rgb('#8e2f28');
interface FireStation extends Shell {
  fire: true;
  color: T.Color;
  bays: { a: number; b: number }; // where the doors start and end along the front
  tower: { x: number; y: number };
}
interface School extends Shell {
  fire: false;
  color: T.Color;
  porch: { s0: number; s1: number } | null;
  pole: { x: number; y: number; h: number };
}
export type Civic = FireStation | School;

export function plan(P: Point[], e: PlaceBuilding, n: number, tile: PlaceSite): Civic | null {
  const base = shell(P, e, n, tile);
  if (!base) return null;
  const r = rng(base.seed),
    f = base.front,
    m = f.l / 2,
    color = BRICKS[(r() * 4) | 0];
  if (e[4] === 'fire_station') {
    const bays = Math.max(1, Math.min(4, Math.floor((f.l - 1) / 5))),
      g = Math.min(5.4, f.l / bays),
      a = m - (bays * g) / 2;
    for (let i = 0; i < bays; i++)
      f.ops.push({
        t: 'garage',
        s0: a + i * g + 0.55,
        s1: a + (i + 1) * g - 0.55,
        h0: 0.03,
        h1: 4.2,
        color: RED,
        trim: WHITE,
        style: 1,
        lit: 255,
      });
    const b = a + bays * g,
      c = at(f.W, Math.min(f.l - 2.2, b + 1.9), 0, -2.6);
    const S: FireStation = {
      ...base,
      H: Math.max(base.H, 5.6),
      fire: true,
      color,
      bays: { a, b },
      tower: { x: c[0], y: c[1] },
    };
    const own = f.ops;
    f.ops = [];
    windows(S, 1, 4.5, { w: 1.3, tall: 1.5, sill: 1, trim: WHITE, skip: (x) => x === f });
    f.ops = own;
    letter(S, f.W, m, 4.95, S.name.split(' - ').pop() ?? '', 0.7, f.l - 1, '#f1eee6', -0.02);
    const p = at(f.W, m, 0, 1),
      st = nearest(tile.streets, p[0], p[1], 45);
    if (st && f.face > 0.5)
      tile.drives.push([
        [
          [p[0], p[1]],
          [st.x, st.y],
        ],
        bays * g,
      ]); // apron out to the street
    return S;
  } else {
    const floors = Math.max(1, Math.round(base.H / 4.6)),
      w = Math.min(11, f.l * 0.5),
      p = at(f.W, m + w / 2 + 3, 0, 7);
    const S: School = {
      ...base,
      fire: false,
      color,
      porch: f.l > 9 ? { s0: m - w / 2, s1: m + w / 2 } : null,
      pole: { x: p[0], y: p[1], h: tile.ground(p[0], p[1]) - base.z },
    };
    windows(S, floors, 5.2, {
      w: 3.5,
      tall: 1.75,
      sill: 1,
      style: 2,
      trim: WHITE,
      skip: (x, q, s) => x === f && !q && S.porch !== null && Math.abs(s - m) < w / 2 + 1.8,
    });
    if (S.porch)
      for (let i = 0; i < 3; i++)
        f.ops.push({
          t: 'shop',
          s0: m - 2.9 + i * 2,
          s1: m - 1.1 + i * 2,
          h0: 0.03,
          h1: 2.7,
          color: WHITE,
          trim: WHITE,
          style: 1,
          lit: 90,
        });
    letter(S, f.W, m, 3.62, S.name || 'School', 0.6, w - 0.6, '#26384d', 3.05);
    return S;
  }
}

export function draw(k: Kit, S: Civic, near: boolean) {
  const f = S.front,
    { H } = S;
  k.frame(0, 0, S.z, 1, 0);
  walls(k, S, H, near, S.color, K.BRICK);
  flatRoof(k, S.P, H - 0.4, S.roofC);
  coping(k, S, H);
  if (S.fire) {
    k.ink(RED);
    board(k, f.W, S.bays.a, S.bays.b, 4.5, 5.4, 0.16);
    if (near) {
      k.ink(rgb('#c9a43a'));
      for (let s = S.bays.a; s <= S.bays.b + 0.1; s += (S.bays.b - S.bays.a) / Math.max(1, f.ops.length))
        board(k, f.W, s - 0.1, s + 0.1, S.low, 1.1, 1.1, 0.9);
    }
    k.frame(S.tower.x, S.tower.y, S.z, f.W.dx, f.W.dy);
    k.ink(S.color, K.BRICK);
    k.box(-1.9, 1.9, -1.9, 1.9, H - 0.5, H + 4.6);
    k.ink(WHITE);
    k.box(-2.05, 2.05, -2.05, 2.05, H + 4.6, H + 4.85, true);
    return;
  }
  k.ink(rgb('#c8bda6'), K.STONE);
  for (const e of S.edges) wallQuad(k, e.W, 0, e.l, S.low, 0.5, 0.04);
  if (S.porch) {
    const { s0, s1 } = S.porch;
    k.ink(WHITE);
    board(k, f.W, s0, s1, 3.1, 4.1, 3.2);
    k.ink(S.color, K.BRICK);
    for (const s of [s0 + 0.4, s1 - 0.4]) board(k, f.W, s - 0.35, s + 0.35, S.low, 3.1, 3.1, 2.4);
  }
  const p = S.pole;
  k.frame(p.x, p.y, S.z + p.h, f.W.dx, f.W.dy);
  k.ink(STEEL);
  k.box(-0.06, 0.06, -0.06, 0.06, -0.3, 9.5);
  k.ink(rgb('#44546a'));
  k.quad([0.06, 0, 7.9], [2.3, 0.25, 7.8], [2.3, 0.25, 9.1], [0.06, 0, 9.3]);
}
