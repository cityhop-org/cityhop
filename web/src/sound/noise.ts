// The raw material: a few seconds of noise, made once when sound is switched on, and repeated without a seam. Only numbers, no audio.
export const LOUD = 0.2; // how loud each is, as its root mean square
const SEAM = 0.25; // seconds that flow into each other
export type Colour = 'white' | 'pink' | 'brown' | 'drops';
type Next = () => number;
const white = (rand: Next) => () => rand() * 2 - 1;
// Paul Kellet's filter: as much in each octave.
function pink(rand: Next) {
  const w = white(rand);
  let a = 0,
    b = 0,
    c = 0;
  return () => {
    const v = w();
    a = 0.99765 * a + v * 0.099046;
    b = 0.963 * b + v * 0.2965164;
    c = 0.57 * c + v * 1.0526913;
    return a + b + c + v * 0.1848;
  };
}
// Deep, without the slow wandering that no speaker plays.
function brown(rand: Next) {
  const w = white(rand);
  let a = 0,
    low = 0;
  return () => {
    a = a * 0.995 + w() * 0.1;
    low += (a - low) * 0.003;
    return a - low;
  };
}
// Single drops: short, clear and each at a pitch of its own.
function drops(rand: Next, rate: number) {
  let left = 0,
    loud = 0,
    turn = 0,
    step = 0,
    fade = 0;
  return () => {
    if (left-- <= 0) {
      left = Math.floor((rate / 45) * 2 * rand());
      loud = 0.25 + 0.75 * rand() ** 2;
      turn = 0;
      step = (2 * Math.PI * (1400 + 2600 * rand())) / rate;
      fade = Math.exp(-1 / (rate * (0.002 + 0.004 * rand())));
    }
    turn += step;
    loud *= fade;
    return Math.sin(turn) * loud;
  };
}
const MAKE: Record<Colour, (rand: Next, rate: number) => Next> = { white, pink, brown, drops };
export function fill(out: Float32Array, colour: Colour, rate: number, rand: Next = Math.random) {
  const next = MAKE[colour](rand, rate),
    n = out.length,
    seam = Math.min(n >> 1, Math.floor(rate * SEAM));
  for (let i = 0; i < n; i++) out[i] = next();
  // What would come after the end is mixed into the beginning.
  for (let i = 0; i < seam; i++) {
    const k = i / seam;
    out[i] = out[i] * Math.sqrt(k) + next() * Math.sqrt(1 - k);
  }
  let sum = 0;
  for (const v of out) sum += v * v;
  const k = LOUD / Math.sqrt(sum / n || 1);
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}
// An empty room that is not there: the tail of a short echo.
export function tail(out: Float32Array, rate: number, rand: Next = Math.random) {
  let soft = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    soft += ((rand() * 2 - 1) * Math.exp(-t * 6) - soft) * (0.5 * Math.exp(-t * 3) + 0.05);
    out[i] = soft * Math.min(1, t * 100);
  }
  return out;
}
