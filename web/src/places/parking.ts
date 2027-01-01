// Parking deck: open floors with dark gaps, a ramp showing on one side, a low entrance.
import { K, CONCRETE, DARK, rgb, plane, at, wallQuad, board, shell, flatRoof, letter } from './common.js';

export function plan(P, e, n, tile) {
  const S = shell(P, e, n, tile);
  if (!S) return null;
  S.floors = Math.max(1, Math.round((S.H - 1) / 3.05));
  S.fh = (S.H - 1.05) / S.floors;
  S.ramp = S.edges.filter((x) => x !== S.front && x.l > 18).sort((a, b) => b.l - a.l)[0];
  const f = S.front;
  if (f.l > 8) {
    S.door = { s0: f.l / 2 - 3.6, s1: f.l / 2 + 3.6 };
    letter(S, f.W, f.l / 2, S.fh + 0.52, 'Parking', 0.8, 7, '#26384d', 0.02);
  }
  const p = at(f.W, 3.2, 0, -3.2);
  S.stair = { x: p[0], y: p[1], ux: f.W.dx, uy: f.W.dy };
  return S;
}

export function draw(k, S, near) {
  const { fh, floors, H } = S,
    tone = rgb('#beb8ab');
  k.frame(0, 0, S.z, 1, 0);
  const back = near ? -1.1 : 0;
  for (const e of S.edges) {
    const { W, l } = e,
      door = e === S.front && S.door,
      sl = e === S.ramp && { a: l * 0.2, b: Math.min(l * 0.8, l * 0.2 + 34) };
    for (let f = 0; f < floors; f++) {
      const h0 = f * fh + (f ? 1.05 : 0.75),
        h1 = (f + 1) * fh;
      k.ink(rgb('#34342f'), K.GLOW, 200, 7);
      wallQuad(k, W, 0, l, f ? h0 - 0.4 : 0, h1, back); // the gap: dark by day, dimly lit at night
      if (near) {
        k.ink(CONCRETE);
        k.shade(0.45);
        k.quad(at(W, 0, h1, -1.1), at(W, l, h1, -1.1), at(W, l, h1, 0), at(W, 0, h1, 0));
        k.shade(0.8);
        k.quad(at(W, 0, h0, 0), at(W, l, h0, 0), at(W, l, h0, -1.1), at(W, 0, h0, -1.1));
        k.shade(1);
      }
      k.ink(tone, K.STONE);
      const y = f * fh,
        slab = (a, b) =>
          b - a > 0.1 &&
          (near ? board(k, W, a, b, f ? y : S.low, h0, 0.12) : wallQuad(k, W, a, b, f ? y : S.low, h0, 0.06));
      if (!f && door) {
        slab(0, door.s0);
        slab(door.s1, l);
      } else slab(0, l);
      if (sl) {
        // one floor's worth of slope, across the gap
        const p = (s, h) => at(W, s, h, 0.16);
        k.ink(tone, K.STONE);
        k.shade(0.9);
        k.quad(p(sl.a, y + 0.1), p(sl.b, y + fh + 0.1), p(sl.b, y + fh + 1), p(sl.a, y + 1), sl.a, 0, sl.b, 1);
        k.shade(1);
      }
    }
    k.ink(tone, K.STONE);
    near ? board(k, W, 0, l, H - 1.05, H, 0.12, -0.2) : wallQuad(k, W, 0, l, H - 1.05, H, 0.06); // parapet of the top deck
    const m = Math.max(1, Math.round(l / 8.5));
    k.ink(CONCRETE, K.STONE);
    for (let i = 0; i <= m; i++) {
      const s = Math.min(l - 0.3, Math.max(0.3, (i * l) / m));
      if (door && s > door.s0 && s < door.s1) continue;
      near
        ? board(k, W, s - 0.3, s + 0.3, S.low, H - 0.5, 0.05, -0.6)
        : wallQuad(k, W, s - 0.3, s + 0.3, S.low, H - 0.5, 0.08);
    }
    if (door) {
      k.ink(rgb('#d0a93a'));
      board(k, W, door.s0, door.s1, Math.min(2.35, fh - 0.3), Math.min(2.6, fh - 0.05), 0.3, 0.1);
      k.ink(DARK);
      for (let i = 0; i < 6; i++)
        wallQuad(
          k,
          W,
          door.s0 + i * 1.2 + 0.3,
          door.s0 + i * 1.2 + 0.8,
          Math.min(2.35, fh - 0.3),
          Math.min(2.6, fh - 0.05),
          0.31,
        );
    }
  }
  flatRoof(k, S.P, H - 1, rgb('#a5a198'), K.STONE);
  const s = S.stair;
  k.frame(s.x, s.y, S.z, s.ux, s.uy);
  k.ink(tone, K.STONE);
  k.box(-2.4, 2.4, -2.4, 2.4, H - 1, H + 2.6);
}
