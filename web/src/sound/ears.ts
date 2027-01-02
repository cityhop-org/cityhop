// How a sound arrives at the rider: quieter with distance, from the side it is on, and a little duller from far away and from behind. Only
// numbers, no audio.
import type { Car } from '../traffic-model.ts';
import type { Kind } from '../physics.ts';
import type { Shown } from '../sky.ts';
import type { Rider, Tile } from '../types.ts';
// What the sounds go by. All of it is there already for the picture: nothing is asked for.
export interface World {
  me: Rider;
  tiles: Map<string, Tile>;
  kind: () => Kind;
  gait: { n: number; hard: number }; // steps, hops or beats of the wings so far, and how hard, see rider.ts
  cars: () => readonly Car[];
  shown: () => Shown;
  dark: () => number; // 0 by day, 1 at night
  people: () => number; // how many are out at this hour, 0 to 1
  city: () => boolean; // paved between the buildings
}
export interface Heard {
  gain: number;
  pan: number; // -1 left, 1 right
  cut: number; // Hz: what is higher is muffled
}
export const nothing = (): Heard => ({ gain: 0, pan: 0, cut: 8000 });
export const within = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const CLOSE = 8; // metres: closer than this a sound is all around
// near: the distance in metres at which it is half as loud, far: where it ends. Writes into out, since this runs all the time.
export function hear(
  me: Pick<Rider, 'x' | 'y' | 'z' | 'a'>,
  x: number,
  y: number,
  near: number,
  far: number,
  out: Heard,
) {
  const dx = x - me.x,
    dy = y - me.y,
    flat = Math.sqrt(dx * dx + dy * dy),
    d = Math.sqrt(flat * flat + me.z * me.z);
  if (d >= far) {
    out.gain = 0;
    return out;
  }
  const s = Math.sin(me.a),
    c = Math.cos(me.a),
    side = Math.min(1, flat / CLOSE) / (flat || 1),
    behind = Math.max(0, -(dx * s + dy * c) * side),
    edge = 1 - d / far;
  out.gain = ((edge * near) / (near + d)) * (1 - 0.2 * behind);
  out.pan = (dx * c - dy * s) * side * 0.8;
  out.cut = (14000 / (1 + d / 90)) * (1 - 0.55 * behind);
  return out;
}
