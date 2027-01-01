import test from 'node:test';
import assert from 'node:assert/strict';
import { press, STILL, HOLD } from '../../web/src/tap.js';
const at = (x, y = 0, pointerId = 1, more = {}) => ({
  clientX: x,
  clientY: y,
  pointerId,
  button: 0,
  type: 'pointerup',
  ...more,
});
test('a short press that stays put is a tap, and never drives', () => {
  const p = press();
  p.down(at(10), 0);
  p.move(at(10 + STILL));
  assert.equal(p.drives(100), false);
  assert.equal(p.up(at(12), 120), true);
  assert.equal(p.drives(130), false);
});
test('a drag steers and is never a tap, even when it ends where it began', () => {
  const p = press();
  p.down(at(10), 0);
  p.move(at(60));
  assert.equal(p.drives(20), true);
  p.move(at(10));
  assert.equal(p.up(at(10), 40), false);
});
test('holding still drives after a moment, and is not a tap', () => {
  const p = press();
  p.down(at(10), 0);
  assert.equal(p.drives(HOLD + 1), true);
  assert.equal(p.up(at(10), HOLD + 1), false);
  assert.equal(p.drives(HOLD + 2), false);
});
test('a second finger, another button and a cancelled press are not taps', () => {
  const p = press();
  p.down(at(10), 0);
  assert.equal(p.down(at(90, 0, 2), 10), false);
  assert.equal(p.up(at(90, 0, 2), 20), false);
  assert.equal(p.mine(at(0)), true);
  assert.equal(p.up(at(10), 30), false);
  p.down(at(10, 0, 1, { button: 2 }), 0);
  assert.equal(p.up(at(10), 30), false);
  p.down(at(10), 0);
  assert.equal(p.up(at(10, 0, 1, { type: 'pointercancel' }), 30), false);
  p.down(at(10), 0);
  p.down(at(20), 50);
  assert.equal(p.up(at(20), 80), true, 'a release that got lost does not block the next press');
});
