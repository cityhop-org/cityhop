// Watches how far the line of the first county is. Only when it is close does the code for riding over it come, lines.ts, and with it the
// lists of the counties behind it. Away from a line nothing is asked for.
import type { Point, Rider } from './types.ts';
import { smallMap } from './files.ts';
import { town } from './town.ts';
import { awayFrom, now } from './county.ts';
import { reach, world } from './world.ts';
import { unpack } from './minimap.ts';
// A line this close is worth getting ready for, in metres: farther than anyone sees from the ground. From the air they see more. And some
// seconds of the way ahead.
export const CLOSE = 1500,
  AHEAD = 6;
export const reachOf = (me: Pick<Rider, 'v' | 'z'>) => CLOSE + reach(me.z) + Math.abs(me.v) * AHEAD;
let rings: Point[][] | null = null,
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
  if (!rings) {
    if (asked) return;
    asked = true;
    void smallMap(now.county ?? '').then((m) => {
      rings = (m?.counties[0][2] ?? []).map(unpack);
    });
    return;
  }
  if (!rings.length || awayFrom(rings, me.x, me.y).edge > reachOf(me)) return;
  rings = null; // once is enough
  import('./lines.ts')
    .then((m) => m.lines())
    .then((w) => (watch = w))
    .catch((e: unknown) => {
      console.warn('Riding on into the next county does not work for now', e);
      setTimeout(() => (asked = false), 30000);
    });
}
