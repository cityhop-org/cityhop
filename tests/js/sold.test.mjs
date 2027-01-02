import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { tiles } from '../../web/src/world.ts';
import { lightWith, soldFloors, soldNear, money, middle, when, facing, hidden } from '../../web/src/sold.ts';
import { lamps, lightFlats } from '../../web/src/flat-mesh.ts';

lightWith(lamps);
const square = (x, y, s) => [
  [x, y],
  [x + s, y],
  [x + s, y + s],
  [x, y + s],
];
const town = () => {
  const entries = {
      b: [
        [600, 0],
        [900, 0],
      ],
      s: [
        [
          0,
          20,
          [
            ['15A', 15, 1500, '2026-07'],
            ['15B', 15, 1200, '2026-01'],
            ['12', 0, 800, '2026-02'],
          ],
        ],
      ],
    },
    t = { i: 0, j: 0, entries: entries.b };
  soldFloors(t, entries, [square(100, 100, 20), square(100, 60, 20)], () => 5);
  const mesh = lightFlats(t);
  tiles.clear();
  tiles.set('0_0', t);
  return { t, mesh };
};

test('prices and months read naturally', () => {
  assert.deepEqual([850, 999, 1000, 1540, 2000, 12345].map(money), [
    '$850K',
    '$999K',
    '$1M',
    '$1.54M',
    '$2M',
    '$12.3M',
  ]);
  assert.equal(when('2026-07'), 'Jul 2026');
  assert.equal(middle([900, 100, 500]), 500);
  assert.equal(middle([100, 200]), 150);
});
test('one piece of wall per flat, at the right height', () => {
  const { mesh } = town(),
    p = mesh.geometry.attributes.position,
    h = [...Array(p.count)].map((_, i) => p.getY(i));
  assert.equal(p.count, 2 * 6);
  assert.ok(Math.min(...h) > 5 + 14 * 3 && Math.max(...h) < 5 + 15 * 3);
});
test('from the air each flat in view has a pin, from the street the building has one', () => {
  town();
  const air = [20, 180].flatMap((y) => soldNear({ x: 110, y, h: 5, z: 140 }, true));
  assert.deepEqual(air, [], 'too high above them');
  const pins = [
    [110, 180],
    [110, 90],
    [40, 110],
    [180, 110],
  ].flatMap(([x, y]) => soldNear({ x, y, h: 5, z: 94 }, true));
  assert.deepEqual([...new Set(pins.map((p) => p.o.more))].sort(), ['15A, Jul 2026', '15B, Jan 2026']);
  const street = soldNear({ x: 110, y: 180, h: 5, z: 0 }, true);
  assert.equal(street.length, 1);
  assert.equal(street[0].o.more, '3 sold');
  assert.equal(street[0].o.price, '$1.2M');
});
test('a taller building in the way hides the pin, and the switch hides the bands', () => {
  const { t, mesh } = town();
  assert.equal(soldNear({ x: 110, y: 20, h: 5, z: 40 }, true).length, 0);
  assert.equal(hidden([110, 20, 200], [110, 100, 200], t.hulls[0], [t]), false);
  assert.equal(soldNear({ x: 110, y: 180, h: 5, z: 40 }, false).length, 0);
  assert.equal(mesh.visible, false);
});
test('a pin sits on the side facing the rider', () => assert.deepEqual(facing(square(0, 0, 10), 5, 40), [5, 10]));
