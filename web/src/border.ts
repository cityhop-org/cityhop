// Watches how far the counties around the first one are. Only when one is close does the code for riding over it come, lines.ts, and with it the
// lists of the counties behind it. Away from a line nothing is asked for, nor at
// a coast, until the rider gets to where the map ends and wants to know why.
import type { Point, Rider } from './types.ts';
import { smallMap } from './files.ts';
import { learnAround } from './prices.ts';
import { say } from './share.ts';
import { town } from './town.ts';
import { awayFrom, now, unpack } from './county.ts';
import { reachOf, world } from './world.ts';
let around: Point[][][] | null = null,
  watch: ((me: Rider) => void) | null = null,
  asked = false,
  last = -Infinity;
// Called from the frame loop; looks once in a while.
export function border(me: Rider) {
  const t = performance.now();
  if (town === 'local' || !world.firstMs || t - last < 500) return;
  last = t;
  if (watch) {
    watch(me);
    return;
  }
  if (!around) {
    if (asked) return;
    asked = true;
    void smallMap(now.county ?? '').then((m) => {
      around = (m?.counties.slice(1) ?? []).map((c) => c[2].map(unpack));
    });
    return;
  }
  if (!now.ended && !around.some((c) => awayFrom(c, me.x, me.y).far < reachOf(me))) return;
  around = null; // once is enough
  import('./beyond.ts')
    .then((m) => m.lines({ say, learnAround }))
    .then((w) => (watch = w))
    .catch((e: unknown) => {
      console.warn('Riding on into the next county does not work for now', e);
      setTimeout(() => (asked = false), 30000);
    });
}
