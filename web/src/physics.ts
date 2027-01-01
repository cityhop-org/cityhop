// Up and down: gravity, jumping, rocket thrust and leaving the ground over a crest. No graphics here, so it can be tested.
import type { Rider } from './types.ts';
// How a ride moves. The rides themselves are in rider.ts.
export type Kind = 'feet' | 'wheels' | 'car' | 'rocket' | 'bunny' | 'bird';
interface Push {
  rise?: number;
  up?: boolean;
  down?: boolean;
  kind?: Kind;
  climb?: number;
  hover?: boolean;
  pull?: number;
  floor?: number;
}
export const G = 9.8,
  CEILING = 300,
  JUMP: Partial<Record<Kind, number>> = { feet: 3.6, wheels: 2.6, car: 0, bunny: 13 };
// pull multiplies gravity: 1 is real, but real falls feel slow on a screen, so the default setting is stronger.
// floor is how high above the ground the roof under the rider is, 0 on the street.
// s = {z, vz}: height above the ground, and true vertical speed. rise is how fast the ground under the rider is going up (m/s).
export function fall(
  s: Pick<Rider, 'z' | 'vz'>,
  dt: number,
  { rise = 0, up = false, down = false, kind = 'wheels', climb = 25, hover = false, pull = 1, floor = 0 }: Push,
) {
  // With gravity off the bunny goes where it is told and stays there. With it on, it hops over houses.
  if (kind === 'bunny' && hover) {
    s.vz += ((up ? 1 : down ? -1 : 0) * climb * 3 - s.vz) * Math.min(1, dt * 6);
    s.z = Math.min(CEILING, Math.max(0, s.z + s.vz * dt));
    if (s.z === 0 || s.z === CEILING) s.vz = 0;
    return s;
  }
  // Wings: up by flapping, down in a dive, and with neither a glide that loses little height.
  if (kind === 'bird') {
    s.vz += ((up ? 16 : s.z <= floor ? 0 : down ? -45 : -1.5) - s.vz) * Math.min(1, dt * 3);
    s.z = Math.min(CEILING, Math.max(floor, s.z + s.vz * dt));
    if (s.z === CEILING || (s.z === floor && !up)) s.vz = 0;
    return s;
  }
  const rocket = kind === 'rocket',
    ease = Math.min(1, dt * 3);
  if (rocket && up)
    s.vz += (climb - s.vz) * ease; // thrust
  else if (rocket && down && s.z > floor)
    s.vz += (-climb * 1.5 - s.vz) * ease; // powered dive
  else if (rocket && hover && s.z > floor)
    s.vz += (0 - s.vz) * ease; // engines hold it level
  else {
    if (JUMP[kind] && up && s.z <= floor) s.vz = Math.max(0, floor ? 0 : rise) + JUMP[kind] * Math.sqrt(pull);
    s.vz -= G * pull * dt;
  } // free fall
  s.vz = Math.max(-55 * pull, s.vz); // 55 m/s is about as fast as a falling person gets
  s.z += (s.vz - rise) * dt;
  if (floor && s.z <= floor) {
    s.z = floor;
    s.vz = s.vz < -7 ? -s.vz * 0.18 : 0;
  } else if (s.z <= 0) {
    const hit = rise - s.vz;
    s.z = 0;
    s.vz = hit > 7 ? rise + hit * 0.18 : rise * (kind === 'feet' ? 0 : 0.8);
  } // a hard landing bounces a little
  if (s.z > CEILING) {
    s.z = CEILING;
    s.vz = Math.min(0, s.vz);
  }
  return s;
}
// The height a ride follows is smoothed, so a fast one would run into a hill. This is how much to raise it so that no part is under the
// ground: y is its height, tilt how far its front points up, ground(d) the height of the ground d metres ahead, null where unknown.
const ENDS = [-1, 0, 1],
  CLEAR = 0.03;
export const lift = (y: number, tilt: number, ground: (d: number) => number | null) =>
  Math.max(
    0,
    ...ENDS.map((d) => {
      const g = ground(d);
      return g === null ? 0 : g + CLEAR - y - Math.sin(tilt) * d;
    }),
  );
// Hills slow a person down and speed them up. slope is rise over run; effort is how much this ride feels it.
export const onHill = (slope: number, effort: number) => Math.min(1.5, Math.max(0.35, 1 - slope * effort));
