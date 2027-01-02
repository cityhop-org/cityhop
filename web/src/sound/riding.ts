// What the ride itself sounds like: wind, steps and hops by the ground under them, a landing, the wings of the falcon, tyres and engines.
import type { Kind } from '../physics.ts';
import type { Under } from './around.ts';
import { within } from './ears.ts';
import type { World } from './ears.ts';
import { hiss, note, pluck, wide } from './desk.ts';
import type { Desk } from './desk.ts';
// How the ground answers a foot. hz and q: of the noise, fall: how long it takes, loud: how loud, thump: of the low note, and its pitch.
interface Ground {
  hz: number;
  q: number;
  rise: number;
  fall: number;
  loud: number;
  thump: number;
  low: number;
}
export const GROUNDS: Record<Under, Ground> = {
  street: { hz: 950, q: 0.8, rise: 0.003, fall: 0.07, loud: 0.55, thump: 0.16, low: 105 },
  grass: { hz: 620, q: 0.5, rise: 0.012, fall: 0.13, loud: 0.5, thump: 0.12, low: 78 },
  sand: { hz: 1500, q: 0.5, rise: 0.02, fall: 0.16, loud: 0.3, thump: 0.08, low: 70 },
  snow: { hz: 2100, q: 0.9, rise: 0.025, fall: 0.12, loud: 0.28, thump: 0.08, low: 72 },
  roof: { hz: 420, q: 1.6, rise: 0.003, fall: 0.11, loud: 0.8, thump: 0.18, low: 150 },
  water: { hz: 1250, q: 0.7, rise: 0.02, fall: 0.3, loud: 0.5, thump: 0.05, low: 190 },
};
// A beat of the wings and a leap are soft puffs of air.
const WINGS: Ground = { hz: 330, q: 0.6, rise: 0.05, fall: 0.2, loud: 0.9, thump: 0, low: 60 },
  LEAP: Ground = { hz: 700, q: 0.6, rise: 0.06, fall: 0.22, loud: 0.3, thump: 0, low: 60 };
// What an engine does at a speed in metres a second. hz: its pitch, tone: what is higher is muffled, loud: of the note, tyres: on the road,
// roar: of a rocket.
export interface Engine {
  hz: number;
  tone: number;
  loud: number;
  tyres: number;
  roar: number;
}
const GEARS = [6, 12, 20, 30, 48];
export function engine(kind: Kind, mph: number, v: number, out: Engine) {
  const fast = Math.abs(v);
  out.hz = 60;
  out.tone = 300;
  out.loud = out.roar = 0;
  out.tyres = 0;
  if (kind === 'car' || (kind === 'wheels' && mph > 40)) {
    // It gets higher in each gear, and falls back with the next one.
    let i = 0;
    while (i < GEARS.length - 1 && fast > GEARS[i]) i++;
    const from = i ? GEARS[i - 1] * 0.55 : 0,
      turns = within((fast - from) / (GEARS[i] - from)),
      moto = kind === 'wheels';
    out.hz = (moto ? 78 : 58) + (moto ? 84 : 56) * turns;
    out.tone = (moto ? 420 : 260) + 380 * turns;
    out.loud = (moto ? 0.13 : 0.11) * (0.45 + 0.55 * within(fast / 8));
    out.tyres = within(fast / 30) * 0.5;
  } else if (kind === 'wheels') {
    out.tyres = within(fast / 14) * 0.22;
    // An e-bike hums, a bike does not.
    if (mph > 20) {
      out.hz = 150 + fast * 13;
      out.tone = 700;
      out.loud = within(fast / 4) * 0.035;
    }
  } else if (kind === 'rocket') {
    out.roar = 0.35 + 0.65 * within(fast / 70);
    out.tone = 200 + 260 * within(fast / 150);
  }
  return out;
}
// How strong the wind in the ears is, 0 to 1: it comes with speed, and there is always some of it high up.
export const windOf = (v: number, z: number) =>
  within(Math.pow(Math.abs(v) / 110, 1.1) + 0.3 * within(z / 260) * (1 - within(Math.abs(v) / 110)));
const FEET = 4; // so many steps can still sound while the next one comes
export function riding(d: Desk, { me, kind, gait }: World, mph: () => number, under: () => Under) {
  const wind = wide(d, 'pink', 'bandpass', 300, d.place, 0.5),
    // A thin part on top, which comes with real speed.
    air = wide(d, 'white', 'bandpass', 1500, d.place, 0.9),
    tyres = hiss(d, 'pink', 'bandpass', 650, d.place, { q: 0.5 }),
    roar = hiss(d, 'brown', 'lowpass', 300, d.place),
    dull = d.ctx.createBiquadFilter(),
    motor = d.ctx.createGain(),
    high = note(d, 'sawtooth', 60, dull),
    deep = note(d, 'triangle', 30, dull),
    steps = Array.from({ length: FEET }, () => ({
      noise: hiss(d, 'pink', 'bandpass', 900, d.place),
      thump: note(d, 'sine', 90, d.place),
    })),
    now: Engine = { hz: 60, tone: 300, loud: 0, tyres: 0, roar: 0 };
  dull.type = 'lowpass';
  dull.frequency.value = 300;
  dull.Q.value = 0.4;
  motor.gain.value = 1;
  dull.connect(motor).connect(d.place);
  const tones = dull.frequency;
  let foot = 0,
    count = Math.floor(gait.n),
    was = me.vz,
    up = false,
    tone = 300;
  function step(g: Ground, hard: number, length = 1) {
    const { noise, thump } = steps[foot++ % FEET],
      t = d.ctx.currentTime;
    noise.filter.frequency.setValueAtTime(g.hz * (0.92 + 0.16 * d.rand()), t + 0.008);
    noise.filter.Q.setValueAtTime(g.q, t + 0.008);
    pluck(noise.gain, t, g.loud * hard, g.rise, g.fall * length);
    thump.hz.cancelScheduledValues(t);
    thump.hz.setValueAtTime(g.low * 1.5, t + 0.008);
    thump.hz.exponentialRampToValueAtTime(g.low * 0.8, t + 0.1);
    pluck(thump.gain, t, g.thump * hard, 0.005, 0.16 * length);
  }
  return {
    // How loud each is now, for the tests.
    levels: () => ({
      wind: wind.level.at,
      engine: high.level.at,
      tyres: tyres.level.at,
      roar: roar.level.at,
      steps: foot,
    }),
    // Every frame: a step has to be heard as it is seen.
    beat() {
      const off = me.z - me.floor > 0.3,
        v = Math.abs(me.v),
        n = Math.floor(gait.n),
        k = kind();
      if (n !== count) {
        count = n;
        if (k === 'bird') {
          if (off && gait.hard > 0.3) step(WINGS, 0.5 * gait.hard);
        } else if (!off && v > 0.4) {
          // Many quick hops are softer than a slow one.
          if (k === 'bunny') step(GROUNDS[under()], 0.55 / (1 + v / 30));
          else if (k === 'feet') step(GROUNDS[under()], 0.3 + 0.2 * within(v / 10));
        }
      }
      if (was < -3 && !off) step(GROUNDS[under()], within(-was / 28, 0.2, 0.75), 1.5);
      else if (k === 'bunny' && !up && off && me.vz > 3) step(LEAP, 0.5);
      up = off;
      was = me.vz;
    },
    // Some times a second.
    move(gust: number, weather: number) {
      const k = kind(),
        off = me.z - me.floor > 0.3,
        w = windOf(me.v, me.z) * (k === 'car' ? 0.4 : 1);
      wind.set((0.9 * w + weather) * gust, 260 + 620 * w * gust);
      air.set(0.05 * w * w * gust, 1100 + 900 * w);
      engine(k, mph(), me.v, now);
      high.level.turn(now.loud * 0.4);
      deep.level.turn(now.loud);
      high.tone.turn(now.hz * 2, 0.15);
      deep.tone.turn(now.hz, 0.15);
      if (Math.abs(now.tone - tone) > 4) {
        tone = now.tone;
        tones.setTargetAtTime(tone, d.ctx.currentTime, 0.15);
      }
      tyres.level.turn(off ? 0 : now.tyres);
      tyres.tone.turn(450 + 12 * Math.min(40, Math.abs(me.v)));
      roar.level.turn(now.roar * 0.55);
      roar.tone.turn(now.tone);
    },
  };
}
