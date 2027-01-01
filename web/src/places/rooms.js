// Buildings full of rooms: blocks of flats and hotels.
import {
  K,
  WHITE,
  CONCRETE,
  STEEL,
  BRICKS,
  PALE,
  rgb,
  rng,
  at,
  board,
  wallQuad,
  shell,
  mainRect,
  flatRoof,
  letter,
  coping,
  walls,
  windows,
} from './common.js';
import { roof } from '../buildings/kit.js';

export function plan(P, e, n, tile) {
  const S = shell(P, e, n, tile),
    R = mainRect(P);
  if (!S || !R) return null;
  const r = rng(Math.round((e[2] & 0xf0f0f0) / 7) + (S.H | 0)),
    hotel = e[4] === 'hotel',
    f = S.front,
    m = f.l / 2; // same roof and height: same complex, same look
  S.hotel = hotel;
  S.R = R;
  S.floors = Math.max(1, Math.round(S.H / (hotel ? 3.2 : 2.9)));
  const brick = r() < 0.5;
  S.color = brick && !hotel ? BRICKS[(r() * 4) | 0] : PALE[(r() * 4) | 0];
  S.kind = brick && !hotel ? K.BRICK : S.H < 16 && !hotel ? K.SIDING : K.STUCCO;
  const fh = S.H / S.floors;
  if (hotel) {
    const top = S.H;
    S.H -= 1.5; // the band at the top carries the name
    windows(S, S.floors, 3.9, {
      w: 2.1,
      tall: 1.75,
      sill: 0.75,
      style: 0,
      trim: rgb('#5a5d60'),
      skip: (x, q, s) => x === f && !q && Math.abs(s - m) < 6.5,
    });
    S.H = top;
    const w = Math.min(11, f.l * 0.7);
    S.porch = { s0: m - w / 2, s1: m + w / 2 };
    for (let i = 0; i < 4; i++)
      f.ops.push({
        t: 'shop',
        s0: m - 4 + i * 2 + 0.06,
        s1: m - 2 + i * 2 - 0.06,
        h0: 0.03,
        h1: Math.min(2.8, fh - 0.3),
        color: rgb('#33383c'),
        trim: rgb('#33383c'),
        style: i === 1 || i === 2 ? 1 : 0,
        lit: 60 + i * 40,
      });
    const p = [at(f.W, m - w / 2 - 4, 0, 4.4), at(f.W, m + w / 2 + 4, 0, 4.4)];
    if (!tile.blocked(p[0], p[1], n)) tile.drives.push([p.map((q) => q.slice(0, 2)), 6]);
    S.edges
      .filter((x) => x.l > 10)
      .sort((a, b) => b.face - a.face)
      .slice(0, 2)
      .forEach((x) => letter(S, x.W, x.l / 2, S.H - 0.75, S.name, 1.3, x.l - 2, S.accent, -0.1));
  } else {
    S.balcony = [];
    const hall = S.H < 16 && R.fill > 0.9;
    windows(S, S.floors, S.H > 24 ? 4.4 : 3.3, {
      w: 1.35,
      tall: 1.45,
      sill: 0.85,
      style: 1,
      trim: WHITE,
      skip: (x, q, s) => x.l > 12 && Math.round(s / 3.3) % 4 === 2 && (S.balcony.push({ W: x.W, s, h: q * fh }), true),
    });
    for (const b of S.balcony)
      S.edges
        .find((x) => x.W === b.W)
        .ops.push({
          t: 'window',
          s0: b.s - 1,
          s1: b.s + 1,
          h0: b.h + 0.08,
          h1: b.h + Math.min(2.2, fh - 0.3),
          trim: WHITE,
          style: 0,
          lit: ((b.s * 37 + b.h * 91) % 255) | 0,
        });
    S.pitched = hall && R.D < 23;
    S.roofC.lerp(rgb('#5d5a57'), 0.4);
  }
  return S;
}

export function draw(k, S, near) {
  const { H, R } = S,
    f = S.front,
    fh = H / S.floors;
  k.frame(0, 0, S.z, 1, 0);
  walls(k, S, H, near, S.color, S.kind);
  if (S.hotel) {
    k.ink(WHITE);
    for (const e of S.edges) {
      board(k, e.W, 0, e.l, H - 1.5, H, 0.1);
      if (near) for (let i = 1; i < S.floors; i++) board(k, e.W, 0, e.l, i * fh - 0.1, i * fh + 0.1, 0.06);
    }
    const { s0, s1 } = S.porch,
      h = 3.9;
    k.ink(WHITE);
    board(k, f.W, s0, s1, h, h + 0.7, 7.6);
    k.ink(WHITE, K.GLOW, 150);
    k.quad(
      at(f.W, s0 + 0.3, h - 0.02, 0.3),
      at(f.W, s0 + 0.3, h - 0.02, 7.3),
      at(f.W, s1 - 0.3, h - 0.02, 7.3),
      at(f.W, s1 - 0.3, h - 0.02, 0.3),
    );
    k.ink(S.color, K.STONE);
    for (const s of [s0 + 0.5, s1 - 0.5]) board(k, f.W, s - 0.35, s + 0.35, S.low, h, 7.4, 6.7);
    flatRoof(k, S.P, H - 0.5, S.roofC);
    return;
  }
  for (const b of S.balcony) {
    if (b.h < 0.1) continue;
    const { W, s, h } = b;
    k.ink(CONCRETE);
    board(k, W, s - 1.5, s + 1.5, h - 0.12, h + 0.05, 1.3);
    k.ink(near ? STEEL : WHITE);
    if (!near) {
      k.shade(0.7);
      wallQuad(k, W, s - 1.5, s + 1.5, h + 0.05, h + 1, 1.3);
      k.shade(1);
      continue;
    }
    board(k, W, s - 1.5, s + 1.5, h + 0.95, h + 1.02, 1.32, 1.26);
    for (let i = 0; i <= 12; i++) {
      const q = s - 1.47 + i * 0.245;
      board(k, W, q - 0.015, q + 0.015, h, h + 0.97, 1.31, 1.28);
    }
    for (const q of [s - 1.5, s + 1.44]) board(k, W, q, q + 0.06, h + 0.95, h + 1.02, 1.3);
  }
  if (S.pitched) {
    k.frame(R.cx, R.cy, S.z, R.ux, R.uy);
    roof(k, { x0: -R.L / 2, x1: R.L / 2, y0: -R.D / 2, y1: R.D / 2 }, 'x', {
      h: H,
      pitch: 0.42,
      ends: ['hip', 'hip'],
      roof: S.roofC,
      gable: (b) => b.ink(S.color, S.kind),
      trim: WHITE,
      near,
    });
  } else {
    flatRoof(k, S.P, H - 0.4, S.roofC);
    coping(k, S, H);
  }
}
