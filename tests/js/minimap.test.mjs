import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
const { fit, holding, squaresOf, toMetres, townView } = await import('../../web/src/minimap.ts'),
  { unpack } = await import('../../web/src/county.ts');
test('fit centres the box and keeps it inside', () => {
  const v = fit([0, 0, 1000, 500], 300, 200, 10);
  assert.equal(v.x, 500);
  assert.ok(1000 * v.k <= 280.001 && 500 * v.k <= 180.001);
});
test('whoever rides off the map stays on it', () => {
  const b = [0, 0, 1000, 500];
  assert.equal(holding(b, 400, 500), b, 'nothing moves while they are on it');
  assert.deepEqual(holding(b, 400, 900), [0, 0, 1000, 940]);
  assert.deepEqual(holding(b, -200, -10), [-240, -50, 1000, 500]);
});
test('the City view of a county shows the town, or the streets around you where there is no town or a very large one', () => {
  const small = [-2000, -2000, 2000, 2000],
    large = [-20000, -20000, 20000, 20000];
  assert.deepEqual(townView(small, 500, 0, 440, 200), fit(small, 440, 200, 10));
  for (const home of [undefined, large]) {
    const v = townView(home, 500, 900, 440, 200);
    assert.deepEqual([v.x, v.y], [500, 900]);
    assert.ok(200 / v.k < 4000, 'as high as the squares around the rider');
  }
});
test('which squares have their streets in the file', () =>
  assert.deepEqual(
    [
      ...squaresOf([
        [
          [10, 10],
          [1100, 10],
        ],
        [
          [-5, 600],
          [-5, 610],
        ],
      ]),
    ],
    ['0_0', '1_0', '2_0', '-1_1'],
  ));
test('a click in the middle is the middle, and up is north', () => {
  const v = { k: 0.5, x: 10, y: 20 };
  assert.deepEqual(toMetres(v, 150, 100, 300, 200), [10, 20]);
  assert.ok(toMetres(v, 150, 50, 300, 200)[1] > 20);
});
test('unpack undoes the deltas', () =>
  assert.deepEqual(unpack([5, 5, 1, -2]), [
    [5, 5],
    [6, 3],
  ]));
const { within, townAt } = await import('../../web/src/minimap.ts');
const { merge, FALLBACK } = await import('../../web/src/config.ts');
const ring = (x, y, s) => [
    [x, y],
    [x + s, y],
    [x + s, y + s],
    [x, y + s],
  ],
  town = (n, ...l) => ({ n, l, b: [l[0][0][0], l[0][0][1], l[0][2][0], l[0][2][1]] });
test('the town you are in, holes and towns within towns included', () => {
  const big = town('Big', ring(0, 0, 100), ring(10, 10, 10)),
    small = town('Small', ring(50, 50, 10));
  assert.ok(within(big.l, 5, 5) && !within(big.l, 15, 15) && !within(big.l, 200, 5));
  assert.equal(townAt([big, small], 55, 55).n, 'Small');
  assert.equal(townAt([big, small], 30, 30).n, 'Big');
  assert.equal(townAt([big, small], 15, 15), undefined);
});
test('only known things can be laid over the map', () => {
  assert.deepEqual(merge(FALLBACK, { over: ['food', 'x', 3] }).over, ['food']);
  assert.deepEqual(merge(FALLBACK, { over: 'food' }).over, ['sold']);
});
