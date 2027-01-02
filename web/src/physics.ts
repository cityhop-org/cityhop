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
// How much of the way to an aim is made in dt seconds, at so much a second. The same after a second with 30 and with 120 frames.
export const share = (quick: number, dt: number) => 1 - Math.exp(-quick * dt);
type Body = Pick<Rider, 'z' | 'vz'>;
// With gravity off the bunny goes where it is told and stays there, and a roof holds it. With it on, it hops over houses.
function floatAbout(s: Body, dt: number, way: number, climb: number, floor: number) {
  s.vz += (way * climb * 3 - s.vz) * share(6, dt);
  s.z = Math.min(CEILING, Math.max(floor, s.z + s.vz * dt));
  if (s.z === floor || s.z === CEILING) s.vz = 0;
  return s;
}
// Wings: up by flapping, down in a dive, and with neither a glide that loses little height.
function glide(s: Body, dt: number, up: boolean, down: boolean, floor: number) {
  const sink = down ? -45 : -1.5,
    rest = s.z <= floor ? 0 : sink;
  s.vz += ((up ? 16 : rest) - s.vz) * share(3, dt);
  s.z = Math.min(CEILING, Math.max(floor, s.z + s.vz * dt));
  if (s.z === CEILING || (s.z === floor && !up)) s.vz = 0;
  return s;
}
// The vertical speed the engines of a rocket work towards, null when they do nothing: thrust, a powered dive, or holding it level.
function thrust(s: Body, up: boolean, down: boolean, climb: number, hover: boolean, floor: number) {
  if (up) return climb;
  if (s.z <= floor) return null;
  if (down) return -climb * 1.5;
  return hover ? 0 : null;
}
// A hard landing bounces a little.
function land(s: Body, rise: number, floor: number, feet: boolean) {
  if (floor && s.z <= floor) {
    s.z = floor;
    s.vz = s.vz < -7 ? -s.vz * 0.18 : 0;
  } else if (s.z <= 0) {
    const hit = rise - s.vz,
      roll = feet ? 0 : 0.8;
    s.z = 0;
    s.vz = hit > 7 ? rise + hit * 0.18 : rise * roll;
  }
}
// Free fall, with a jump from the ground or a roof for those who can. Returns how much faster they went on average in this frame than at its
// end, so that a jump is as high with few frames a second as with many.
function drop(s: Body, dt: number, kind: Kind, up: boolean, rise: number, pull: number, floor: number) {
  const jump = up && JUMP[kind];
  if (jump && s.z <= floor) s.vz = Math.max(0, floor ? 0 : rise) + jump * Math.sqrt(pull);
  else if (s.z <= floor) {
    s.vz -= G * pull * dt;
    return 0;
  }
  s.vz -= G * pull * dt;
  return (G * pull * dt) / 2;
}
// Up is 1, down is -1. Up wins.
const way = (up: boolean, down: boolean) => {
  if (up) return 1;
  return down ? -1 : 0;
};
// pull multiplies gravity: 1 is real, but real falls feel slow on a screen, so the default setting is stronger.
// floor is how high above the ground the roof under the rider is, 0 on the street.
// s = {z, vz}: height above the ground, and true vertical speed. rise is how fast the ground under the rider is going up (m/s).
export function fall(
  s: Body,
  dt: number,
  { rise = 0, up = false, down = false, kind = 'wheels', climb = 25, hover = false, pull = 1, floor = 0 }: Push,
) {
  if (kind === 'bunny' && hover) return floatAbout(s, dt, way(up, down), climb, floor);
  if (kind === 'bird') return glide(s, dt, up, down, floor);
  const aim = kind === 'rocket' ? thrust(s, up, down, climb, hover, floor) : null;
  let more = 0;
  if (aim === null) more = drop(s, dt, kind, up, rise, pull, floor);
  else s.vz += (aim - s.vz) * share(3, dt);
  s.vz = Math.max(-55 * pull, s.vz); // 55 m/s is about as fast as a falling person gets
  s.z += (s.vz + more - rise) * dt;
  land(s, rise, floor, kind === 'feet');
  if (s.z > CEILING) {
    s.z = CEILING;
    s.vz = Math.min(0, s.vz);
  }
  return s;
}
// The ground under a rider can be another one from one frame to the next, see rise() in rider.ts. slip is how much higher than it they are
// kept: it goes away in about a second, and never holds them below the ground. z: their height above it.
export const ease = (slip: number, dt: number, z: number) => Math.max(slip * Math.exp(-dt * 3), -z);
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
