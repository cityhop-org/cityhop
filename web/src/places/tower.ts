// Office tower: the shared glass tower, plus a tall lobby and its name at the top.
import type { PlaceBuilding } from '../formats.ts';
import type { Point } from '../types.ts';
import type { Kit } from '../buildings/kit.ts';
import type { Edge, PlaceSite } from './common.ts';
import * as block from '../buildings/block.ts';
import { K, STEEL, DARK, WHITE, board, wallQuad, shell, letter } from './common.ts';

export interface Tower extends block.Block {
  main: Edge;
  named: boolean;
}

export function plan(P: Point[], e: PlaceBuilding, n: number, tile: PlaceSite): Tower | null {
  const base = block.plan(P, [Math.max(e[0], 245), 0, e[2], 0, []], n, tile),
    q = shell(P, e, n, tile);
  if (!base || !q) return null;
  const S: Tower = { ...base, main: q.front, low: q.low, named: !!e[5] };
  S.edges
    .filter((x) => x.l > 12)
    .sort((a, b) => b.face - a.face)
    .slice(0, 2)
    .forEach((x) => {
      letter(S, x.W, x.l / 2, S.H - 1.6, e[5], 2.1, x.l - 3, '#26292c', 0.02);
    });
  return S;
}
export function draw(k: Kit, S: Tower, near: boolean) {
  block.draw(k, S, near);
  k.frame(0, 0, S.z, 1, 0);
  for (const { W, l } of S.edges) {
    if (l < 3) continue;
    const n = Math.max(1, Math.round(l / 3));
    k.ink(DARK, K.SHOP, 120, 0, 0);
    for (let i = 0; i < n; i++) wallQuad(k, W, (i * l) / n, ((i + 1) * l) / n, 0, 5.2, 0.13, 0, 0, 1, 1); // lobby glass
    k.ink(STEEL);
    board(k, W, 0, l, 5.2, 5.7, 0.3);
    if (S.named) {
      k.ink(WHITE);
      board(k, W, 0, l, S.H - 3, S.H + 0.1, 0.16);
    }
    if (near)
      for (let i = 0; i <= n; i++) {
        const s = Math.min(l - 0.1, Math.max(0.1, (i * l) / n));
        board(k, W, s - 0.06, s + 0.06, 0, S.H - (S.named ? 3 : 0), 0.24);
      }
  }
  const { W, l } = S.main;
  k.ink(STEEL);
  board(k, W, l / 2 - 5, l / 2 + 5, 3.8, 4.1, 3.5);
}
