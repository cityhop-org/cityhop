import test from 'node:test';
import assert from 'node:assert/strict';
import { marks, degrees } from '../../web/src/compass.js';
const at = (deg, name) => marks(deg).find((m) => m.name === name)?.at;
test('what you face is in the middle, right is right and left is left', () => {
  assert.equal(at(0, 'N'), 0.5);
  assert.ok(at(0, 'E') === undefined && at(0, 'NE') > 0.5 && at(0, 'NW') < 0.5);
  assert.equal(at(180, 'S'), 0.5);
  assert.ok(at(180, 'SW') > 0.5);
});
test('it runs on smoothly past north', () => {
  assert.ok(at(350, 'N') > 0.5 && at(10, 'N') < 0.5);
  for (let d = 0; d < 360; d += 7) {
    const m = marks(d);
    assert.ok(m.length >= 10 && m.every((q) => q.at >= 0 && q.at <= 1 && q.deg >= 0 && q.deg < 360));
  }
});
test('turning left past zero is still a normal heading', () => {
  assert.equal(Math.round(degrees(-Math.PI / 2)), 270);
  assert.equal(Math.round(degrees(5 * Math.PI)), 180);
});
