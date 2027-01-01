import test from 'node:test';
import assert from 'node:assert/strict';
import { addressIndex, parse, streetKey, fit, nearestNumber } from '../../web/src/addresses.ts';
const find = addressIndex([
    ['N Main St', '00501', [101, 98, 0, 0, 0, 0, 200, 100, 98, 1, 0, 0, 0, 200]],
    ['N Main Street Ct', '00501', [150, 0, 1, 900, 0, 900, 10]],
    ['N Main St', '00777', [100, 98, 1, 5000, 0, 5000, 200]],
  ]),
  me = { x: 0, y: 0 };
test('a number lands the same share of the way along, on its own side, facing the house', () => {
  const [r] = find('150 north main street', me);
  assert.equal(r.title, '150 N Main St');
  assert.ok(Math.abs(r.point[1] - (200 * 50) / 98) < 0.01);
  assert.equal(r.point[2], Math.PI / 2);
  assert.equal(find('151 n main st', me)[0].point[2], -Math.PI / 2);
});
test('the nearest one comes first, and a zip picks another', () => {
  assert.equal(find('150 n main st', me)[0].zip, '00501');
  assert.equal(find('150 n main st', { x: 5000, y: 0 })[0].zip, '00777');
  const z = find('150 N Main St, Sometown, GA 00777', me);
  assert.deepEqual(
    z.map((r) => r.zip),
    ['00777'],
  );
});
test('numbers that are not on the street, and things that are not addresses, find nothing', () => {
  assert.equal(find('999 n main st', me).length, 0);
  assert.equal(find('150', me).length, 0);
  assert.equal(parse('30338'), null);
  assert.equal(parse('12 34'), null);
});
test('typing part of a street is enough', () => assert.ok(find('150 n ma', me).length >= 2));
test('streets named with a word or a number are the same street', () =>
  assert.equal(streetKey('Fifth Avenue'), streetKey('5th Ave')));
test('the part of town may be left out or stand at the other end, but another part is another street', () => {
  for (const [a, b, n] of [
    ['main street', 'main street', 2],
    ['main street apt 3', 'main street', 1],
    ['n skinker blvd', 'Skinker Blvd N', 1],
    ['trinity avenue', 'Trinity Ave SW', 1],
    ['north main street', 'S Main St', 0],
    ['oak trace', 'Oak Trail NE', 0],
    ['oak tr', 'Oak Trail', 0],
    ['north avenue', 'Avenue', 0],
  ])
    assert.equal(fit(streetKey(a), streetKey(b)), n, a + ' / ' + b);
});
test('a number that is not on record leads to the closest one on its side of the street', () => {
  const p = [101, 98, 0, 0, 0, 0, 100, 100, 98, 1, 0, 0, 0, 100, 501, 98, 0, 0, 400, 0, 500];
  assert.deepEqual(nearestNumber(p, 600), { number: 599, point: [0, 500, 0] });
  assert.equal(nearestNumber(p, 300).number, 198);
  assert.equal(nearestNumber(p, 301).number, 199);
  assert.equal(nearestNumber([], 5), null);
});
