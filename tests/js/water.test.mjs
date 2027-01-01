import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { hasSea, seaLevel, mask, SEA, WATER, SAND } = await import('../../web/src/water.ts');
const { withoutNumber, searchIndex } = await import('../../web/src/search.ts');
test('only the sea counts as sea, and its floor comes up to zero', () => {
  assert.ok(
    hasSea([
      [WATER, []],
      [SEA, []],
    ]),
  );
  assert.ok(
    !hasSea([
      [WATER, []],
      [SAND, []],
    ]) && !hasSea(undefined),
  );
  const H = [-30, -0.1, 0, 4];
  seaLevel(H);
  assert.deepEqual(H, [0, 0, 0, 4]);
});
test('water without a readable canvas is dry land, not an error', () =>
  assert.equal(mask([[WATER, [0, 0, 9, 0, 9, 9]]]).spots[3 * 256 + 3], 0));
test('an address without house numbers still finds its street', () => {
  const find = searchIndex({}, { 'Carlsbad Boulevard': [1, 2, 3] });
  assert.equal(find('3003 c').length, 0);
  assert.equal(find(withoutNumber('3003 c'))[0].name, 'Carlsbad Boulevard');
  assert.equal(withoutNumber('92008'), '');
  assert.equal(withoutNumber('Main Street'), '');
});
