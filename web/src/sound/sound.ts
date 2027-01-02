// Every sound of the game, made by the browser itself: nothing is downloaded or recorded. It is loaded once someone switches sound on, see
// sound-switch.ts. Works on any audio context, so that the examples of tools/sounds.mjs are made by this very code.
import { around } from './around.ts';
import { desk, note, pluck } from './desk.ts';
import type { Desk } from './desk.ts';
import type { World } from './ears.ts';
import { breeze, places } from './places.ts';
import { riding } from './riding.ts';
const OFTEN = 0.05, // seconds between two looks at what has changed
  OPENS = 0.6, // how slowly it gets louder, and how quickly it is gone
  CLOSES = 0.06,
  FULL = 1; // how loud the volume of 1 is
// Small and soft: a tick for a button, and two notes for a home that is saved.
function face(d: Desk) {
  const ticks = Array.from({ length: 2 }, () => note(d, 'sine', 900, d.clicks)),
    bells = [587.3, 880].map((hz) => ({ a: note(d, 'sine', hz, d.clicks), b: note(d, 'sine', hz * 2, d.clicks) }));
  let n = 0;
  return {
    count: () => n,
    tick: () => {
      const k = ticks[n++ % ticks.length],
        t = d.ctx.currentTime;
      k.hz.cancelScheduledValues(t);
      k.hz.setValueAtTime(1050, t + 0.008);
      k.hz.exponentialRampToValueAtTime(620, t + 0.04);
      pluck(k.gain, t, 0.1, 0.003, 0.05);
    },
    saved: () => {
      n++;
      bells.forEach(({ a, b }, i) => {
        const t = d.ctx.currentTime + i * 0.13;
        pluck(a.gain, t, 0.08, 0.012, 0.9);
        pluck(b.gain, t, 0.014, 0.008, 0.45);
      });
    },
  };
}
export function sound(ctx: BaseAudioContext, world: World & { mph: () => number }, rand = Math.random) {
  const all = ctx.createGain(),
    // Holds back what would be too loud when much comes together.
    limit = ctx.createDynamicsCompressor();
  all.gain.value = 0;
  limit.threshold.value = -10;
  limit.knee.value = 6;
  limit.ratio.value = 6;
  limit.attack.value = 0.004;
  limit.release.value = 0.25;
  // Small speakers cannot play what is below this, and it would only push the rest down.
  const floor = ctx.createBiquadFilter();
  floor.type = 'highpass';
  floor.frequency.value = 50;
  all.connect(floor).connect(limit).connect(ctx.destination);
  const d = desk(ctx, all, rand),
    { near, look } = around(world, rand),
    ride = riding(d, world, world.mph, () => near.under),
    place = places(d, world, near),
    buttons = face(d);
  let t = 0,
    last = 0,
    turn = 0;
  return {
    near,
    levels: () => ({ ...ride.levels(), ...place.levels(), clicks: buttons.count() }),
    tick: buttons.tick,
    saved: buttons.saved,
    // Comes slowly and never with a start, goes at once. volume: 0 to 1.
    open(volume: number, soft = OPENS) {
      all.gain.cancelScheduledValues(ctx.currentTime);
      all.gain.setTargetAtTime(volume * volume * FULL, ctx.currentTime, soft);
    },
    close() {
      all.gain.cancelScheduledValues(ctx.currentTime);
      all.gain.setTargetAtTime(0, ctx.currentTime, CLOSES);
    },
    // Each frame.
    step(dt: number) {
      t += dt;
      ride.beat();
      if (t - last < OFTEN) return;
      const gone = t - last;
      last = t;
      if (turn++ % 3 === 0 || turn < 9) look();
      // Never the same twice: two slow waves that meet at another spot each time.
      ride.move(1 + 0.22 * Math.sin(t * 0.53) + 0.16 * Math.sin(t * 0.231 + 1), breeze(world.shown().weather));
      place.move(t, gone);
    },
  };
}
