// Keeps an eye on smoothness: how long each frame took, how much of that was our own work, and what caused a stall.
// A browser does not tell a page how busy the processor is. The share of each frame we use up ourselves is the next best thing.
const N = 240,
  STALL = 50;
interface Stall {
  ms: number;
  why: string;
  at: number;
}
interface Job {
  n: number;
  ms: number;
  worst: number;
}
export const frames: {
  gap: Float32Array;
  work: Float32Array;
  chip: Float32Array;
  files: Uint8Array;
  late: Uint8Array;
  at: number;
  stalls: Stall[];
  total: number;
  missed: number;
  cause: string;
  jobs: Record<string, Job | undefined>;
} = {
  gap: new Float32Array(N),
  work: new Float32Array(N),
  chip: new Float32Array(N),
  files: new Uint8Array(N),
  late: new Uint8Array(N),
  at: 0,
  stalls: [],
  total: 0,
  missed: 0,
  cause: '',
  jobs: {},
};
let jobs: [what: string, ms: number][] = [],
  last = 0,
  usual = 16.7,
  got = 0;
// Time a piece of work, so a stall can be blamed on it.
export function timed<R>(what: string, fn: () => R): R {
  const t = performance.now();
  try {
    return fn();
  } finally {
    const ms = performance.now() - t,
      j = (frames.jobs[what] ??= { n: 0, ms: 0, worst: 0 });
    jobs.push([what, ms]);
    j.n++;
    j.ms += ms;
    j.worst = Math.max(j.worst, ms);
  }
}
// Late means well past the usual wait, which is 16.7 ms on most screens and 8.3 on fast ones. A machine that is always slow is always late.
// files is how many have arrived so far, so a late frame can be seen next to what was loading.
export function begin(now: number, files = 0) {
  const gap = last ? now - last : 16;
  last = now;
  const i = (frames.at = (frames.at + 1) % N);
  frames.gap[i] = gap;
  frames.chip[i] = 0;
  frames.files[i] = Math.min(255, Math.max(0, files - got));
  got = files;
  if (i % 30 === 0) usual = Math.min(16.7, health().typical || 16.7);
  const late = (frames.late[i] = +(gap > usual * 1.5 && gap < 2000));
  if (late) {
    const most = [...jobs].sort((a, b) => b[1] - a[1]).at(0);
    frames.missed++;
    frames.cause = most && most[1] > gap * 0.3 ? most[0] : 'unknown cause';
  }
  if (gap > STALL && gap < 2000) {
    const worst = jobs.sort((a, b) => b[1] - a[1]).at(0);
    frames.total++;
    frames.stalls.unshift({
      ms: Math.round(gap),
      why: worst && worst[1] > gap * 0.3 ? worst[0] : 'cause not pinned down',
      at: now,
    });
    frames.stalls.length = Math.min(6, frames.stalls.length);
  }
  jobs = [];
}
export function end(from: number) {
  frames.work[frames.at] = performance.now() - from;
}
export function health() {
  const used = [...frames.gap].filter((g) => g > 0 && g < 2000).sort((a, b) => a - b),
    w = [...frames.work].filter((x) => x > 0).sort((a, b) => a - b),
    q = (a: number[], p: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0);
  return {
    typical: q(used, 0.5),
    slow: q(used, 0.99),
    load: Math.min(100, Math.round((q(w, 0.5) / 16.7) * 100)),
    stalls: frames.total,
  };
}
