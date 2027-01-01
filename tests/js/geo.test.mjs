import './fake-canvas.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { world } = await import('../../web/src/world.ts');
const { toLatLon, toLocal, zipAt } = await import('../../web/src/geo.ts');

const near = (a, b, tolerance) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < tolerance, `${a} is not near ${b}`));
const square = (x, y, s) => [x, y, x + s, y, x + s, y + s, x, y + s, x, y];
world.idx = {
  origin: [40, -100],
  zips: {
    '00001': [square(0, 0, 100), square(40, 40, 20)], // second ring is a hole
    '00002': [square(100, 0, 100), square(500, 500, 50)], // two separate parts
    '00003': [[0, 200, 100, 200, 0, 300]], // triangle, not closed
  },
};

test('origin is 0, 0', () => {
  near(toLocal(40, -100), [0, 0], 1e-6);
  near(toLatLon(0, 0), [40, -100], 1e-9);
});
test('lat/lon round trip', () => {
  for (const p of [
    [1234.5, -987.6],
    [-4000, 5000],
    [0.1, 0],
  ])
    near(toLocal(...toLatLon(...p)), p, 1e-5);
});
// The same numbers are checked against the Python side in tests/python/test_geo.py.
test('north and east are positive, in metres', () => near(toLocal(40.01, -99.99), [853, 1113], 2));

test('zipAt finds the zip', () => {
  assert.equal(zipAt(10, 10), '00001');
  assert.equal(zipAt(150, 50), '00002');
  assert.equal(zipAt(20, 220), '00003');
});
test('zipAt handles holes, separate parts and points outside', () => {
  assert.equal(zipAt(50, 50), '');
  assert.equal(zipAt(520, 520), '00002');
  assert.equal(zipAt(-1, 50), '');
  assert.equal(zipAt(90, 290), '');
});
test('a point on a shared border belongs to one zip', () => assert.equal(zipAt(100, 50), '00002'));
