// Which squares go up first. At the start nothing is drawn until the close ones stand, so one of them may never wait behind another.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { inTurn, lead, offWay, rank } from '../../web/src/world.ts';
test('a square that is close now goes before one that was closer when it was asked for', () => {
  const square = (name, d, near) => ({ name, d, t: { near } }),
    line = [
      square('far', 900, false),
      square('was close', 40, false),
      square('close', 310, true),
      square('closest', 5, true),
    ];
  assert.deepEqual(
    line.sort(inTurn).map((s) => s.name),
    ['closest', 'close', 'was close', 'far'],
  );
});
// A rider at the middle of square 0, 0 who goes north.
const me = (v) => ({ x: 256, y: 256, a: 0, v });
test('at speed what lies ahead goes first, and standing still the closest', () => {
  const order = (v) =>
    [
      [0, -2],
      [0, 3],
      [2, 0],
      [0, 1],
    ]
      .sort((a, b) => rank(me(v), ...a) - rank(me(v), ...b))
      .map((p) => p.join());
  assert.deepEqual(order(0), ['0,1', '0,-2', '2,0', '0,3']);
  assert.deepEqual(order(447), ['0,1', '0,3', '2,0', '0,-2']);
  assert.equal(order(-40)[3], '0,3', 'backwards it is the other way round');
  assert.equal(rank(me(447), 0, 0), 0, 'the one they are in is always first');
});
test('squares are asked for along the whole way ahead', () => {
  assert.equal(offWay(me(0), 0, 2), 768);
  assert.equal(offWay(me(447), 0, 2), 118);
  assert.equal(offWay(me(447), 2, 1), 768, 'beside the way it is the distance to it');
  assert.equal(offWay(me(447), 0, -2), 768, 'behind them too');
  assert.ok(lead(20) < 100 && lead(900) < 700);
});
