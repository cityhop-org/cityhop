// The mixing desk: the parts of Web Audio that the sounds are put together from. Everything is made once, when sound is switched on. After
// that only knobs are turned, so that nothing new is made while someone rides.
import { fill, tail } from './noise.ts';
import type { Colour } from './noise.ts';
import { nothing } from './ears.ts';
import type { Heard } from './ears.ts';
const LENGTH = 5, // seconds of noise
  ECHO = 0.8, // seconds
  SOFT = 0.09; // seconds in which a knob gets to its new place
export interface Desk {
  ctx: BaseAudioContext;
  place: GainNode; // where the sounds of the ride and the place go
  clicks: GainNode; // and those of the interface
  room: AudioNode; // a little echo
  noise: Record<Colour, AudioBuffer>;
  rand: () => number;
}
export function desk(ctx: BaseAudioContext, out: AudioNode, rand: () => number): Desk {
  const make = (colour: Colour) => {
    const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * LENGTH), ctx.sampleRate);
    fill(b.getChannelData(0), colour, ctx.sampleRate, rand);
    return b;
  };
  const gain = () => {
    const g = ctx.createGain();
    g.connect(out);
    return g;
  };
  const room = ctx.createConvolver(),
    echo = ctx.createBuffer(2, Math.round(ctx.sampleRate * ECHO), ctx.sampleRate);
  for (const side of [0, 1]) tail(echo.getChannelData(side), ctx.sampleRate, rand);
  room.buffer = echo;
  room.connect(out);
  return {
    ctx,
    place: gain(),
    clicks: gain(),
    room,
    noise: { white: make('white'), pink: make('pink'), brown: make('brown'), drops: make('drops') },
    rand,
  };
}
// Turns something slowly, so that it never clicks, and not at all when it stands right already. Then `at` is where it was last turned to.
export interface Knob {
  at: number;
  turn: (v: number, soft?: number) => void;
}
export function knob({ ctx }: Pick<Desk, 'ctx'>, p: AudioParam): Knob {
  const k: Knob = {
    at: p.value,
    turn(v, soft = SOFT) {
      if (v === k.at || (v !== 0 && Math.abs(v - k.at) < Math.abs(k.at) * 0.01)) return;
      k.at = v;
      p.setTargetAtTime(v, ctx.currentTime, soft);
    },
  };
  return k;
}
// Noise without an end, through a filter. It starts silent.
export function hiss(
  d: Desk,
  colour: Colour,
  type: BiquadFilterType,
  hz: number,
  to: AudioNode,
  { q = 0.7, pan = 0 } = {},
) {
  const s = d.ctx.createBufferSource(),
    f = d.ctx.createBiquadFilter(),
    g = d.ctx.createGain();
  s.buffer = d.noise[colour];
  s.loop = true;
  f.type = type;
  f.frequency.value = hz;
  f.Q.value = q;
  g.gain.value = 0;
  s.connect(f).connect(g);
  if (pan) {
    const p = d.ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(to);
  } else g.connect(to);
  s.start(0, d.rand() * LENGTH); // each from another spot, or two of them would be one
  return {
    level: knob(d, g.gain),
    tone: knob(d, f.frequency),
    pitch: knob(d, s.playbackRate),
    gain: g.gain,
    filter: f,
  };
}
// The same twice, a little to the left and to the right: wind and rain are all around.
export function wide(d: Desk, colour: Colour, type: BiquadFilterType, hz: number, to: AudioNode, q = 0.7) {
  const two = [-0.7, 0.7].map((pan) => hiss(d, colour, type, hz, to, { q, pan }));
  return {
    set(level: number, tone = hz, soft?: number) {
      for (const h of two) {
        h.level.turn(level, soft);
        h.tone.turn(tone);
      }
    },
    level: two[0].level,
  };
}
// A note without an end, silent at first.
export function note(d: Desk, type: 'sine' | 'triangle' | 'sawtooth', hz: number, to: AudioNode) {
  const o = d.ctx.createOscillator(),
    g = d.ctx.createGain();
  o.type = type;
  o.frequency.value = hz;
  g.gain.value = 0;
  o.connect(g).connect(to);
  o.start();
  return { level: knob(d, g.gain), tone: knob(d, o.frequency), gain: g.gain, hz: o.frequency };
}
// Something that is at a spot: what goes in comes out as the rider hears it from there.
export function spot(d: Desk, echo = 0) {
  const g = d.ctx.createGain(),
    f = d.ctx.createBiquadFilter(),
    p = d.ctx.createStereoPanner();
  g.gain.value = 0;
  f.type = 'lowpass';
  f.frequency.value = 8000;
  f.Q.value = 0.3;
  g.connect(f).connect(p).connect(d.place);
  if (echo) {
    const e = d.ctx.createGain();
    e.gain.value = echo;
    f.connect(e).connect(d.room);
  }
  const level = knob(d, g.gain),
    cut = knob(d, f.frequency),
    pan = knob(d, p.pan);
  return {
    in: g,
    level,
    ear: nothing(),
    put(h: Heard, loud: number, soft?: number) {
      level.turn(h.gain * loud, soft);
      if (!h.gain) return;
      cut.turn(h.cut, soft);
      pan.turn(h.pan, soft);
    },
  };
}
// Up and down again once, from `t` on. rise and fall in seconds: after `fall` nearly nothing is left.
export function pluck(p: AudioParam, t: number, loud: number, rise: number, fall: number) {
  p.cancelScheduledValues(t);
  p.setTargetAtTime(0, t, 0.002);
  p.setValueAtTime(0, t + 0.008);
  p.linearRampToValueAtTime(loud, t + 0.008 + rise);
  p.setTargetAtTime(0, t + 0.008 + rise, fall / 4);
}
