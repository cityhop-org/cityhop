import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { tiles } from '../../web/src/world.ts';
import { match, months, area, soldHomes } from '../../web/src/sold-homes.ts';
import { soldNear } from '../../web/src/sold.ts';

const square = (x, y, s) => [
    [x, y],
    [x + s, y],
    [x + s, y + s],
    [x, y + s],
  ],
  sale = (x, y, price, month = '2025-09', kind = 0, address = '1 Main St') => [x, y, price, month, kind, address];
const street = (sales, kinds = [1, 1, 1]) => {
  const t = { i: 0, j: 0 },
    mesh = soldHomes(
      t,
      [{ sales, newest: '2025-09' }],
      kinds.map((k) => [80, k]),
      [square(100, 100, 10), square(130, 100, 10), square(160, 100, 10)],
      () => 5,
    );
  tiles.clear();
  tiles.set('0_0', t);
  return { t, mesh };
};

test('months and areas', () => {
  assert.equal(months('2024-07', '2025-09'), 14);
  assert.equal(area(square(3, 4, 10)), 100);
  assert.equal(area(square(3, 4, 10).reverse()), 100);
});
test('each sale takes the nearest house, and two sales never share one', () => {
  const got = match([sale(105, 90, 300), sale(108, 90, 400)], [square(100, 100, 10), square(130, 100, 10)], [1, 1]);
  assert.deepEqual(
    got.map(([n, l]) => [n, l.map((s) => s[2])]),
    [
      [0, [300]],
      [1, [400]],
    ],
  );
});
test('sheds, far buildings and missing outlines are left alone', () =>
  assert.deepEqual(match([sale(0, 0, 300)], [square(2, 2, 4), square(60, 60, 10), null], [1, 1, 2]), []));
test('condos share a building, newest first', () => {
  const [[n, list]] = match(
    [sale(105, 90, 200, '2024-01', 1), sale(105, 90, 250, '2025-01', 1)],
    [square(100, 100, 30)],
    [0],
  );
  assert.equal(n, 0);
  assert.deepEqual(
    list.map((s) => s[2]),
    [250, 200],
  );
});
test('the glow stands on the ground, fades out, and is stronger for a newer sale', () => {
  const strongest = (mesh) => {
    const c = mesh.geometry.attributes.color;
    return Math.max(...[...Array(c.count)].map((_, i) => c.getW(i)));
  };
  const { mesh } = street([sale(105, 95, 300)]),
    p = mesh.geometry.attributes.position,
    h = [...Array(p.count)].map((_, i) => p.getY(i));
  assert.equal(p.count, 4 * 12);
  assert.equal(Math.min(...h), 5);
  assert.equal(Math.max(...h), 10);
  assert.ok(strongest(mesh) > strongest(street([sale(105, 95, 300, '2023-10')]).mesh));
  assert.equal(street([]).mesh, undefined);
});
test('a pin says price and month, and hides behind another house or when switched off', () => {
  const { mesh } = street([sale(105, 95, 640, '2025-03')]),
    me = { x: 105, y: 60, h: 5, z: 0 },
    [pin] = soldNear(me, true);
  assert.equal(pin.o.price, '$640K');
  assert.equal(pin.o.more, 'Mar 2025');
  assert.match(pin.o.d.text, /1 Main St \$640K Mar 2025/);
  assert.equal(mesh.visible, true);
  assert.equal(soldNear({ x: 190, y: 105, h: 5, z: 0, a: -Math.PI / 2 }, true).length, 0);
  assert.equal(soldNear({ x: 190, y: 105, h: 5, z: 60, a: -Math.PI / 2 }, true).length, 1);
  assert.equal(soldNear({ ...me, a: Math.PI }, true).length, 0, 'behind the rider');
  assert.equal(soldNear(me, false).length, 0);
  assert.equal(mesh.visible, false);
  street([sale(105, 95, 200, '2025-01', 1), sale(105, 95, 220, '2025-02', 1)], [0, 1, 1]);
  assert.equal(soldNear(me, true)[0].o.more, '2 sold');
  tiles.clear();
});
test('the address of a sold home is in the words of its pin, and the pin is no link: a click opens the card', () => {
  street([sale(105, 90, 640, '2025-03', 0, '1 Main St')]);
  const [pin] = soldNear({ x: 105, y: 40, a: 0, h: 5, z: 0 }, true);
  assert.match(pin.o.d.text, /^1 Main St /);
  assert.ok(!('address' in pin.o) && !('address' in pin.o.d), 'an address that nobody reads');
});
