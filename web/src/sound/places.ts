// What the place sounds like, from what the game knows about it: the simulated cars, trees, water, shops, the hour and the weather. Only the
// closest few are heard. None of it is how the place really sounds, and the interface says so.
import type { Car } from '../traffic-model.ts';
import type { Weather } from '../config.ts';
import { PERCHES, TREES, WATER } from './around.ts';
import type { Near } from './around.ts';
import { hear, nothing, within } from './ears.ts';
import type { World } from './ears.ts';
import { hiss, note, pluck, spot, wide } from './desk.ts';
import type { Desk } from './desk.ts';
export const CARS = 4, // are heard by themselves, the others are one hum
  HEARD = 110, // metres
  HUM = 320;
const FADE = 0.12; // seconds
const BIRDS = 3,
  CRICKETS = 2,
  VOICES = 4;
// A song: for each note when it starts, how long it is, in seconds, from which pitch to which, and how loud.
type Song = [start: number, length: number, from: number, to: number, loud: number][];
const SONGS: Song[] = [
  // three short calls
  [0, 0.16, 0.34].map((s) => [s, 0.07, 4100, 3200, 0.7]),
  // two long ones, the second lower
  [
    [0, 0.32, 3150, 3080, 0.8],
    [0.42, 0.4, 2650, 2600, 0.8],
  ],
  // up and down, like a robin
  [
    [0, 0.17, 2300, 2900, 0.8],
    [0.22, 0.14, 2800, 2200, 0.8],
    [0.42, 0.2, 2250, 2750, 0.9],
    [0.7, 0.13, 2900, 2350, 0.7],
    [0.9, 0.2, 2400, 2100, 0.7],
  ],
  // a soft trill
  Array.from({ length: 9 }, (_, i) => [i * 0.075, 0.045, 3500, 3250, 0.25 + 0.05 * Math.min(i, 9 - i)]),
  // a dove
  [
    [0, 0.3, 430, 530, 0.3],
    [0.34, 0.5, 520, 470, 0.4],
    [1.15, 0.38, 470, 455, 0.35],
    [1.75, 0.38, 470, 455, 0.3],
  ],
];
// The dove, the last, is a rare one.
const songOf = (dice: number) => SONGS[Math.min(SONGS.length - 1, Math.floor(dice * (SONGS.length - 0.6)))];
const CALLS: Record<Weather, number> = { clear: 1, cloudy: 0.8, rain: 0.12, snow: 0.2, fog: 0.5 };
// How much the birds sing, 0 to 1: most in the morning, never at night. sun: 6 at dawn, 12 at noon.
export const singing = (trees: number, sun: number, dark: number, weather: Weather) =>
  within(trees / 14) * (1 - within(dark * 1.6)) * (0.55 + 0.45 * within(1 - Math.abs(sun - 7.5) / 3)) * CALLS[weather];
// And the crickets: where something grows, in a night without rain or snow.
const NIGHT: Record<Weather, number> = { clear: 1, cloudy: 1, rain: 0.15, snow: 0, fog: 0.6 };
export const chirping = (trees: number, dark: number, weather: Weather) =>
  within(trees / 10) * within((dark - 0.5) * 2) * NIGHT[weather];
// Water comes in and runs out again. 0 to 1 over `long` seconds, quickly up and slowly down.
export function swell(t: number, long: number) {
  const p = (t / long) % 1;
  return p < 0.3 ? (1 - Math.cos((p / 0.3) * Math.PI)) / 2 : ((1 - p) / 0.7) ** 2;
}
// The closest cars, the nearest first. Writes into out. Returns how many are within HUM.
export function closest(cars: readonly Car[], x: number, y: number, out: (Car | null)[], far: Float64Array) {
  let all = 0;
  out.fill(null);
  far.fill(HEARD * HEARD);
  for (const c of cars) {
    const dx = c.x - x,
      dy = c.y - y,
      d = dx * dx + dy * dy;
    if (d < HUM * HUM) all++;
    if (d >= far[far.length - 1]) continue;
    let i = far.length - 1;
    for (; i > 0 && far[i - 1] > d; i--) {
      far[i] = far[i - 1];
      out[i] = out[i - 1];
    }
    far[i] = d;
    out[i] = c;
  }
  return all;
}
// Cars that pass. A voice stays with its car as long as that is one of the closest, and is silent before it goes to another.
function passing(d: Desk, { me, cars }: World) {
  const voices = Array.from({ length: CARS }, () => {
      const at = spot(d),
        tyres = hiss(d, 'pink', 'bandpass', 700, at.in, { q: 0.4 }),
        motor = hiss(d, 'brown', 'lowpass', 190, at.in),
        car: { now: Car | null; d: number; wait: number } = { now: null, d: 0, wait: 0 };
      return { at, tyres, motor, car };
    }),
    near: (Car | null)[] = new Array<Car | null>(CARS).fill(null),
    far = new Float64Array(CARS),
    hum = wide(d, 'brown', 'lowpass', 170, d.place);
  // One of the closest that no voice has yet.
  function free() {
    for (const c of near) {
      let taken = false;
      for (const v of voices) if (v.car.now === c) taken = true;
      if (!taken) return c;
    }
    return null;
  }
  return {
    hum: hum.level,
    loud: () => voices.reduce((n, v) => n + v.at.level.at, 0),
    move(dt: number, calm: number) {
      const all = closest(cars(), me.x, me.y, near, far);
      hum.set(0.13 * within(all / 90) ** 1.5 * calm * (1 / (1 + me.z / 150)), 200 + 120 * calm);
      for (const { at, tyres, motor, car } of voices) {
        if (!car.now || !near.includes(car.now)) {
          // It fades first: cut off, it would be heard as a gap.
          if (at.level.at > 0) {
            at.level.turn(0, FADE);
            car.wait = FADE * 4;
          }
          car.wait -= dt;
          car.now = null;
          if (car.wait > 0) continue;
          car.now = free();
          car.d = 0;
        }
        const c = car.now;
        if (!c) continue;
        const ear = hear(me, c.x, c.y, 9, HEARD, at.ear),
          dist = Math.sqrt((c.x - me.x) ** 2 + (c.y - me.y) ** 2 + me.z ** 2),
          // Higher as it comes, lower as it goes, and not wildly so for someone who flies past.
          bend = car.d ? within((car.d - dist) / dt / 343, -0.1, 0.1) : 0;
        car.d = dist;
        at.put(ear, 1.3 * calm);
        tyres.level.turn(1.1 * within(c.v / 15));
        tyres.tone.turn(480 + 28 * c.v);
        tyres.pitch.turn(1 + bend, 0.15);
        motor.level.turn(0.15 + 0.15 * within(c.v / 12));
      }
    },
  };
}
type Singer = ReturnType<typeof singer>;
function singer(d: Desk, hz: number, echo: number) {
  const at = spot(d, echo),
    // A little of the octave above makes it less of a whistle.
    a = note(d, 'sine', hz, at.in);
  return { at, a, next: 0, x: 0, y: 0 };
}
function sing(d: Desk, { a }: Singer, song: Song, pitch: number) {
  const t0 = d.ctx.currentTime + 0.05;
  a.gain.cancelScheduledValues(t0);
  a.hz.cancelScheduledValues(t0);
  for (const [start, length, from, to, loud] of song) {
    const t = t0 + start,
      end = t + length;
    a.hz.setValueAtTime(from * pitch, t);
    a.hz.linearRampToValueAtTime(to * pitch, end);
    a.gain.setValueAtTime(0, t);
    a.gain.linearRampToValueAtTime(loud, t + length * 0.35);
    a.gain.linearRampToValueAtTime(loud * 0.7, t + length * 0.6);
    a.gain.linearRampToValueAtTime(0, end);
  }
}
function living(d: Desk, { me, shown, dark, city }: World, near: Near) {
  const birds = Array.from({ length: BIRDS }, () => singer(d, 3000, 0.35)),
    crickets = Array.from({ length: CRICKETS }, (_, i) => singer(d, 3900 + i * 330, 0.15)),
    perch = (s: Singer, k: number) => {
      s.x = near.perches[k * 2];
      s.y = near.perches[k * 2 + 1];
    },
    some = () => Math.floor(d.rand() * Math.min(PERCHES, near.trees));
  const level = { birds: 0, crickets: 0 };
  return {
    level,
    move(t: number, calm: number) {
      const { sun, weather } = shown(),
        night = dark(),
        songs = singing(near.trees, sun, night, weather),
        // Trees between paved streets have few of them.
        chirps = chirping(near.trees, night, weather) * (city() ? 0.35 : 1);
      level.birds = songs * calm;
      level.crickets = chirps * calm;
      for (const b of birds) {
        b.at.put(hear(me, b.x, b.y, 30, TREES * 1.6, b.at.ear), 0.32 * (songs ? calm : 0));
        if (t < b.next) continue;
        // The first call waits too: nobody wants all of them at once.
        if (b.next && songs > 0.02 && calm > 0.2) {
          perch(b, some());
          b.at.put(hear(me, b.x, b.y, 30, TREES * 1.6, b.at.ear), 0.32 * calm, 0.01);
          sing(d, b, songOf(d.rand()), 0.94 + 0.12 * d.rand());
        }
        b.next = t + (3 + 11 * d.rand()) / Math.max(0.3, songs);
      }
      for (let i = 0; i < CRICKETS; i++) {
        const c = crickets[i];
        if (chirps && !c.x) perch(c, Math.min(i, near.trees - 1));
        const ear = hear(me, c.x, c.y, 25, TREES * 1.6, c.at.ear);
        // Left behind: it sings in another tree from now on.
        if (!ear.gain) c.x = 0;
        c.at.put(ear, 0.1 * chirps * calm);
        if (t < c.next || !chirps) continue;
        for (let n = 0; n < 3; n++) pluck(c.a.gain, d.ctx.currentTime + 0.02 + n * 0.042, 1, 0.008, 0.03);
        c.next = t + 0.62 + i * 0.17 + 0.25 * d.rand();
      }
    },
  };
}
const nothingThere = nothing();
// Water at its closest spot. The sea comes in waves, a lake laps.
function shore(d: Desk, { me }: World, near: Near) {
  const at = spot(d),
    deep = hiss(d, 'brown', 'lowpass', 400, at.in),
    foam = hiss(d, 'pink', 'bandpass', 900, at.in, { q: 0.3 });
  return {
    level: at.level,
    move(t: number, calm: number) {
      const { d: dist, sea, x, y } = near.water;
      at.put(dist < WATER ? hear(me, x, y, 45, WATER, at.ear) : nothingThere, (sea ? 1.1 : 0.4) * calm, 0.3);
      if (dist >= WATER) return;
      const a = sea ? swell(t, 9.3) : 0.5 * swell(t, 3.1) + 0.2,
        b = sea ? swell(t + 4, 13.7) : 0.5 * swell(t + 1, 4.7);
      deep.level.turn(0.3 + 0.4 * a, 0.2);
      foam.level.turn(0.1 + 0.6 * a + 0.4 * b, 0.2);
      foam.tone.turn(500 + 700 * Math.max(a, b), 0.3);
    },
  };
}
// People talking somewhere ahead: no words, only how voices go up and down. The weakest of the made sounds.
function murmur(d: Desk, { me, people, shown }: World, near: Near) {
  const at = spot(d, 0.3),
    voices = Array.from({ length: VOICES }, (_, i) => ({
      low: hiss(d, 'pink', 'bandpass', 420 + i * 90, at.in, { q: 4 }),
      high: hiss(d, 'pink', 'bandpass', 1300 + i * 170, at.in, { q: 5 }),
      next: 0,
    }));
  return {
    level: at.level,
    move(t: number, calm: number) {
      const { n, x, y } = near.shops,
        wet = shown().weather === 'clear' || shown().weather === 'cloudy' ? 1 : 0.5,
        loud = n < 3 ? 0 : within(n / 30) * within(people() * 1.5) * wet;
      at.put(loud ? hear(me, x, y, 60, 190, at.ear) : nothingThere, 0.5 * loud * calm, 0.4);
      if (!loud) return;
      for (const v of voices) {
        if (t < v.next) continue;
        const say = d.rand() < 0.28 ? 0 : 0.4 + 0.6 * d.rand();
        v.low.level.turn(say, 0.05);
        v.low.tone.turn(330 + 420 * d.rand(), 0.06);
        v.high.level.turn(say * 0.35, 0.05);
        v.high.tone.turn(1000 + 1100 * d.rand(), 0.06);
        v.next = t + 0.1 + 0.2 * d.rand();
      }
    },
  };
}
const WINDY: Record<Weather, number> = { clear: 0.025, cloudy: 0.05, rain: 0.08, snow: 0.11, fog: 0.015 };
export const breeze = (w: Weather) => WINDY[w];
export function places(d: Desk, world: World, near: Near) {
  const cars = passing(d, world),
    life = living(d, world, near),
    water = shore(d, world, near),
    voices = murmur(d, world, near),
    rain = wide(d, 'pink', 'highpass', 900, d.place, 0.3),
    drops = wide(d, 'drops', 'lowpass', 5200, d.place, 0.3);
  return {
    levels: () => ({
      cars: cars.loud(),
      hum: cars.hum.at,
      water: water.level.at,
      people: voices.level.at,
      rain: rain.level.at,
      birds: life.level.birds,
      crickets: life.level.crickets,
    }),
    move(t: number, dt: number) {
      const { me, shown } = world,
        // At speed the wind is all one hears.
        calm = 1 / (1 + (me.v / 28) ** 2),
        falls = shown().weather === 'rain' ? 1 : 0;
      cars.move(dt, calm);
      life.move(t, calm);
      water.move(t, calm);
      voices.move(t, calm);
      // It sets in and ends slowly.
      rain.set(0.34 * falls * (0.9 + 0.1 * Math.sin(t * 0.4)), 900, 1.5);
      drops.set((0.07 * falls) / (1 + me.z / 20), 5200, 1.5);
    },
  };
}
