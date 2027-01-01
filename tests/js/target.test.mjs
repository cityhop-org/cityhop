import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { tiles } from '../../web/src/world.ts';
import { aim, settle, targetNear, lookedUp, vouch } from '../../web/src/target.ts';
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
const rider = (x, y) => ({ x, y, a: 0, v: 3, h: 1 });
const roads = (t) => {
  t.roads = [
    [
      'Main Street',
      [
        [0, 90],
        [512, 90],
      ],
    ],
    [
      'Back Lane',
      [
        [0, 130],
        [512, 130],
      ],
    ],
  ];
  t.lines = [
    [
      [
        [0, 118],
        [512, 118],
      ],
      false,
    ],
  ];
  return t;
};
test('an exact spot lights the building it is in, and the rider stands on its street, looking at it', () => {
  const t = roads(tile()),
    me = rider(103, 118);
  aim('12 Main St', [103, 118, 0], true);
  settle(me);
  assert.deepEqual([me.x, me.y, me.a, me.v, me.h], [103, 90, 0, 0, null], 'not on the closer lane behind it');
  const [{ o }] = targetNear(me);
  assert.equal(lookedUp().n, 0);
  assert.equal(o.more, 'exact');
  vouch('Made-up County');
  assert.match(targetNear(me)[0].o.d.text, /The exact spot, from Made-up County/);
  assert.equal(lookedUp().by, 'Made-up County');
  assert.equal(t.added.length, 1, 'still one light');
  vouch(null);
  assert.equal(targetNear(me)[0].o.more, 'about here', 'nobody to credit');
});
test('where its own street is far or has no name on the map, it is the nearest one with a name', () => {
  roads(tile());
  let me = rider(103, 118);
  aim('12 Unknown Rd', [103, 118, 0], true);
  settle(me);
  assert.deepEqual([me.y, Math.abs(me.a)], [130, Math.PI]);
  me = rider(103, 300);
  aim('12 Main St', [103, 300, 0], true);
  settle(me);
  assert.equal(me.y, 130);
  tiles.get('0_0').roads = [];
  me = rider(103, 110);
  aim('12 Main St', [103, 110, 0], true);
  settle(me);
  assert.equal(me.y, 118, 'and any road when none has a name');
});
test('the rider is moved once, when the squares are there, and not after riding on', () => {
  tiles.clear();
  const me = rider(103, 118);
  aim('12 Main St', [103, 118, 0], true);
  settle(me);
  assert.equal(me.y, 118, 'nothing to stand on yet');
  roads(tile());
  tiles.set('-1_0', { i: -1, j: 0 });
  settle(me);
  assert.equal(me.y, 118, 'the next square may have a closer street');
  tiles.delete('-1_0');
  settle(me);
  assert.equal(me.y, 90);
  me.y = 110;
  settle(me);
  assert.equal(me.y, 110);
  aim('12 Main St', [103, 118, 0], true);
  me.x = 200;
  settle(me);
  me.x = 103;
  settle(me);
  assert.equal(me.y, 110);
});
test('a building over the edge of its square is found from the next one', () => {
  const t = tile();
  t.outlines = [square(500, 110, 30)];
  const next = {
    i: 1,
    j: 0,
    g: { add() {} },
    H: new Float32Array(1089),
    outlines: [square(20, 110, 10)],
    entries: [[80]],
  };
  tiles.set('1_0', next);
  aim('12 Main St', [520, 120, 0], true);
  targetNear(me);
  assert.ok(lookedUp().t === t);
  tiles.clear();
});
