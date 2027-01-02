// Fountains: which jets are near, how high they go, and that the water itself does not take them for an outline.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const T = await import('../../web/vendor/three.module.min.js');
const { MOST, REACH, jetsOf, near } = await import('../../web/src/fountains.ts');
const { build } = await import('../../web/src/tile-mesh.ts');
const { JETS, WATER } = await import('../../web/src/water.ts');
const row = (n, x = 0) => Array.from({ length: n }, (_, i) => [x + i * 2, 50]).flat();
test('many jets together are a show, one alone is small', () => {
  const big = jetsOf(row(20)),
    small = jetsOf([10, 10, 300, 300]);
  assert.ok(big.every((q) => q.high > 10));
  assert.ok(small.every((q) => q.high < 4));
});
test('only the near ones are drawn, the closest first, and never too many', () => {
  const squares = [
      { i: 0, j: 0, jets: row(3) },
      { i: 1, j: 0, jets: [5, 5] },
      { i: 9, j: 0, jets: [5, 5] },
      { i: 2, j: 0 },
    ],
    found = near(squares, { x: 510, y: 0 });
  assert.equal(found.length, 4);
  assert.deepEqual([found[0].x, found[0].y], [517, 5]);
  assert.ok(found.every((q) => Math.hypot(q.x - 510, q.y) < REACH));
  assert.equal(near([{ i: 0, j: 0, jets: [...row(MOST / 2), ...row(MOST / 2 + 50)] }], { x: 300, y: 0 }).length, MOST);
});
test('a square keeps its jets apart from its water', () => {
  const o = { base: 0, h: Array(1089).fill(0), b: [], r: [], names: [], p: [], t: [] },
    t = { i: 0, j: 0 };
  o.water = [
    [WATER, [0, 0, 100, 0, 100, 100, 0, 100]],
    [JETS, [10, 10, 20, 10]],
    [JETS, [30, 10]],
  ];
  build(t, o, new T.Texture());
  assert.deepEqual(t.jets, [10, 10, 20, 10, 30, 10]);
});
