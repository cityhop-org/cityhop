// Watches how far the counties around the first one are. Only when one is close does the code for riding over it come, lines.ts, and with it the
// lists of the counties behind it. Away from a line nothing is asked for, nor at
// a coast, until the rider gets to where the map ends and wants to know why.
import type { Point, Rider } from './types.ts';
import { smallMap } from './files.ts';
import { town } from './town.ts';
import { awayFrom, now } from './county.ts';
import { reach, world } from './world.ts';
import { unpack } from './minimap.ts';
// A county this close is worth getting ready for, in metres: farther than anyone sees from the ground. From the air they see more. And some
// seconds of the way ahead.
export const CLOSE = 1500,
  AHEAD = 6;
export const reachOf = (me: Pick<Rider, 'v' | 'z'>) => CLOSE + reach(me.z) + Math.abs(me.v) * AHEAD;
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
  import('./lines.ts')
    .then((m) => m.lines())
    .then((w) => (watch = w))
    .catch((e: unknown) => {
      console.warn('Riding on into the next county does not work for now', e);
      setTimeout(() => (asked = false), 30000);
    });
}
