import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { attention, edges, REST, FADE } from '../../web/src/hover.ts';
test('it looks when the mouse moves, and not when only the ride does', () => {
  const a = attention();
  assert.equal(a.ask(0), null);
  a.move(100, 100, 1000);
  assert.deepEqual(a.ask(1000), [100, 100]);
  for (let t = 1016; t < 9000; t += 16) assert.equal(a.ask(t), null);
});
test('a mouse at rest fades out, and a real move brings it back', () => {
  const a = attention();
  a.move(100, 100, 0);
  assert.equal(a.bright(REST - 1), 1);
  assert.ok(a.bright(REST + FADE / 2) > 0.4 && a.bright(REST + FADE / 2) < 0.6);
  assert.equal(a.bright(REST + FADE), 0);
  a.move(101, 100, 5000);
  assert.equal(a.bright(5000), 0, 'a tremble is no move');
  a.move(110, 100, 5000);
  assert.equal(a.bright(5000), 1);
});
test('a fast mouse is not looked up every frame', () => {
  const a = attention();
  let n = 0;
  for (let t = 0; t < 1000; t += 8) {
    a.move(t * 5, 0, t);
    if (a.ask(t)) n++;
  }
  assert.ok(n > 10 && n < 16, `${n}`);
  a.leave();
  assert.equal(a.ask(5000), null);
  assert.equal(a.bright(1000), 0);
});
test('the outline runs along roof and ground and down the corners', () => {
  const t = { H: new Float32Array(1089).fill(5) },
    p = edges({
      t,
      P: [
        [0, 0],
        [10, 0],
        [20, 0],
        [20, 8],
        [0, 8],
      ],
      top: 12,
    });
  assert.equal(p.length, (5 * 2 + 4) * 6, 'the point in the middle of a wall is no corner');
  const h = p.filter((_, i) => i % 3 === 1);
  assert.ok(Math.abs(Math.max(...h) - 12.1) < 0.01 && Math.abs(Math.min(...h) - 5.15) < 0.01);
});
