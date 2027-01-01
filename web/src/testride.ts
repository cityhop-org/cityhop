// A ride that flies itself, to see how well a place loads and draws: add ?test to the address. No gravity and no keys, the same way
// every time: fast and straight, turning only where the map ends. Afterwards it says how many frames were late.
import { S } from './tile-mesh.ts';
import { frames } from './frames.ts';
import type { Rider } from './types.ts';
type Course = Pick<Rider, 'x' | 'y' | 'a'>;
export const SPEED = 250,
  HEIGHT = 120,
  SECONDS = 20,
  AHEAD = 400,
  TURN = 1.2; // metres a second, metres up, metres it looks ahead, radians a second
// Where the rider is dt seconds later. has(square) says whether the map goes on there.
export function fly({ x, y, a: was }: Course, dt: number, has: (square: string) => boolean): Course {
  const on = (b: number) =>
    has(`${Math.floor((x + Math.sin(b) * AHEAD) / S)}_${Math.floor((y + Math.cos(b) * AHEAD) / S)}`);
  const a = on(was) ? was : was + TURN * dt;
  return { x: x + Math.sin(a) * SPEED * dt, y: y + Math.cos(a) * SPEED * dt, a };
}
export const verdict = (late: number, all: number, worst: number, opened: number) =>
  `Opened in ${(opened / 1e3).toFixed(1)} s. ${late} of ${all} frames were late, the worst took ${Math.round(worst)} ms.`;
// step(dt, gap) moves the rider until the time is up; then it calls done with the verdict.
export function testRide(
  me: Rider,
  world: { firstMs: number; idx: { set: Set<string> } | null },
  done: (verdict: string) => void,
) {
  let spot: Course | null = null,
    t = 0,
    all = 0,
    worst = 0,
    missed = 0;
  return (dt: number, gap: number) => {
    if (t >= SECONDS || !world.firstMs) return false;
    if (!spot) {
      spot = { x: me.x, y: me.y, a: me.a };
      missed = frames.missed;
    } else {
      all++;
      worst = Math.max(worst, gap);
    }
    t += dt;
    spot = fly(spot, dt, (k) => world.idx?.set.has(k) ?? false);
    Object.assign(me, spot, { z: HEIGHT, v: SPEED, vz: 0, h: null, held: true });
    if (t >= SECONDS) {
      me.v = 0;
      done(verdict(frames.missed - missed, all, worst, world.firstMs));
    }
    return true;
  };
}
