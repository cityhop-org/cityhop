import test from 'node:test';
import assert from 'node:assert/strict';
import { begin, end, timed, frames } from '../../web/src/frames.ts';
import { chipClock, frameStrip, summary, words } from '../../web/src/framestrip.ts';
// A clock of its own, so a busy computer cannot change what these tests see.
let clock = 5000;
performance.now = () => clock;
let now = 1000;
const run = (n, gap, files) => {
  for (let i = 0; i < n; i++) {
    begin((now += gap), files);
    end(performance.now() - 2);
  }
};
const work = (what, ms) =>
  timed(what, () => {
    clock += ms;
  });
test('a frame that misses its turn is late, and the longest job gets the blame', () => {
  run(60, 16.7, 0);
  assert.equal(frames.missed, 0);
  work('drawing', 2);
  work('building a new square', 14);
  run(1, 33.4, 3);
  assert.equal(frames.missed, 1);
  assert.equal(frames.cause, 'building a new square');
  assert.equal(frames.late[frames.at], 1);
  assert.equal(frames.files[frames.at], 3);
  run(1, 16.7, 3);
  assert.equal(frames.files[frames.at], 0, 'each file is counted once');
  run(1, 40, 3);
  assert.equal(frames.cause, 'unknown cause');
  const s = summary();
  assert.equal(s.late, 2);
  assert.equal(s.worst, 40);
  assert.equal(s.files, 3);
  assert.ok(s.fps > 50 && s.fps < 60);
});
test('time away in another tab is not a late frame', () => {
  const was = frames.missed;
  run(1, 60000, 3);
  assert.equal(frames.missed, was);
  run(1, 16.7, 3);
});
test('every job is added up, for the benchmark', () => {
  const { n, worst } = frames.jobs['building a new square'];
  assert.equal(n, 1);
  assert.ok(worst >= 14);
});
test('a fast screen has a shorter turn', () => {
  run(300, 8.3, 3);
  const was = frames.missed;
  run(1, 16.7, 3);
  assert.equal(frames.missed, was + 1);
});
test('a machine that is always slow is always late', () => {
  run(300, 33, 3);
  assert.ok(summary().late > 200);
});
test('the chip is asked one question at a time, and the answer goes to the frame it was about', () => {
  let ready = false,
    asked = 0;
  const gl = {
    getExtension: () => ({ GPU_DISJOINT_EXT: 1, TIME_ELAPSED_EXT: 2 }),
    QUERY_RESULT_AVAILABLE: 3,
    QUERY_RESULT: 4,
    createQuery: () => ({ n: ++asked }),
    beginQuery() {},
    endQuery() {},
    deleteQuery() {},
    getParameter: () => false,
    getQueryParameter: (q, k) => (k === 3 ? ready : 9e6),
  };
  const c = chipClock(gl);
  frames.chip.fill(0);
  c.start(5);
  c.stop();
  c.start(6);
  c.stop();
  assert.equal(asked, 1);
  assert.equal(frames.chip[5], 0);
  ready = true;
  c.start(7);
  c.stop();
  assert.equal(asked, 2);
  assert.equal(frames.chip[5], 9);
  assert.equal(summary().chip, 9);
  assert.equal(chipClock({ getExtension: () => null }), null);
});
test('one line says what went wrong, or where the time goes', () => {
  const s = { late: 0, worst: 17, work: 1.84, chip: 8.8 };
  assert.deepEqual(words(s, '', true), ['0 late', 'code 1.8 ms', 'chip 8.8 ms']);
  assert.equal(words({ ...s, chip: null }, '', false)[2], 'chip n/a');
  assert.deepEqual(words({ ...s, late: 3, worst: 83 }, 'building a new square', true), [
    '3 late',
    'worst 83 ms',
    'building a new square',
  ]);
});
test('the graph draws late frames in their own colour', () => {
  const used = new Set(),
    pen = new Proxy(
      {},
      {
        get: (o, k) => o[k] ?? (() => {}),
        set: (o, k, v) => {
          if (k === 'fillStyle') used.add(v);
          o[k] = v;
          return true;
        },
      },
    ),
    made = [],
    said = () =>
      made
        .filter((e) => e.textContent)
        .map((e) => e.textContent)
        .join(', ');
  globalThis.devicePixelRatio = 1;
  globalThis.getComputedStyle = () => ({ getPropertyValue: (n) => n });
  globalThis.document = {
    documentElement: {},
    createElement: () => {
      const e = { setAttribute() {}, append() {}, getContext: () => pen };
      made.push(e);
      return e;
    },
  };
  const draw = frameStrip({ append() {} }, false);
  run(300, 16.7, 3);
  draw();
  assert.ok(!used.has('--warn'));
  assert.match(said(), /^0 late/);
  run(1, 70, 3);
  draw();
  assert.ok(used.has('--warn'));
  assert.match(said(), /^1 late, worst 70 ms/);
});
