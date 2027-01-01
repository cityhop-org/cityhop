import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { inRing, dollars } = await import('../../web/src/prices.ts');
const { shade, scaleOf } = await import('../../web/src/minimap.ts');
test('dollars', () =>
  assert.deepEqual([699246, 1685, 1250000, undefined].map(dollars), ['$699K', '$1,685', '$1.25M', '\u2013']));
test('inside an area', () => {
  const r = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  assert.ok(inRing(r, 5, 5));
  assert.ok(!inRing(r, 15, 5));
});
test('every value has a colour, on a scale that suits the city', () => {
  const s = scaleOf([3e5, 4e5, 5e5, 6e5, 7e5, 8e5, 9e5, 1e6, 1.1e6, 1.2e6]);
  assert.equal(s.length, 5);
  for (const v of [1, 5e5, 9e5, 5e6]) assert.match(shade(v, s), /^#/);
  assert.notEqual(shade(3e5, s), shade(1.2e6, s));
  assert.equal(scaleOf([]).length, 1);
  assert.match(shade(7e5, scaleOf([7e5])), /^#/);
});
