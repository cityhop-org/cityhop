import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { tiles } from '../../web/src/world.js';
import { aim, targetNear, lookedUp } from '../../web/src/target.js';
const square = (x, y, s) => [
    [x, y],
    [x + s, y],
    [x + s, y + s],
    [x, y + s],
  ],
  me = { x: 100, y: 90, h: 0, z: 0 };
const tile = () => {
  const added = [],
    t = {
      i: 0,
      j: 0,
      H: new Float32Array(1089),
      g: {
        add: (m) => {
          m.removeFromParent = () => added.splice(added.indexOf(m), 1);
          added.push(m);
        },
      },
      outlines: [square(95, 110, 10), square(150, 110, 10)],
      entries: [[80], [80]],
      added,
    };
  tiles.clear();
  tiles.set('0_0', t);
  return t;
};
test('the house in front of you glows and carries its address, marked as a guess', () => {
  const t = tile();
  aim('12 Main St', [100, 90, 0]);
  assert.equal(lookedUp(), null);
  const [{ o, far }] = targetNear(me);
  assert.deepEqual([lookedUp().n, lookedUp().title, lookedUp().t === t], [0, '12 Main St', true]);
  assert.equal(o.price, '12 Main St');
  assert.equal(o.more, 'about here');
  assert.match(o.d.text, /within a few houses/);
  assert.deepEqual([o.d.x, o.d.y, o.z], [100, 115, 10]);
  assert.equal(far, 25);
  assert.equal(t.added.length, 1);
  targetNear(me);
  assert.equal(t.added.length, 1);
  aim('14 Main St', [155, 90, 0]);
  assert.equal(t.added.length, 0);
  assert.equal(targetNear(me)[0].o.d.x, 155);
});
test('the pin of a tower stays in view from the street', () => {
  const t = tile();
  t.entries = [[3800], [80]];
  aim('350 5th Ave', [100, 90, 0]);
  assert.equal(targetNear(me)[0].o.z, 16);
});
test('it waits for the square, copes without a building, and can be taken away', () => {
  tiles.clear();
  aim('12 Main St', [100, 90, 0]);
  assert.deepEqual(targetNear(me), []);
  const t = tile();
  t.outlines = [null];
  assert.equal(targetNear(me)[0].o.d.y, 104);
  assert.equal(lookedUp(), null, 'no building there');
  aim('');
  assert.deepEqual(targetNear(me), []);
  tiles.clear();
});
