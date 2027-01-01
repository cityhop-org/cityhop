import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addressIndex,
  exactFirst,
  exactHits,
  exactStreet,
  parse,
  pieceKey,
  streetKey,
  fit,
  nearestNumber,
} from '../../web/src/addresses.ts';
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
const any = () => true;
test('the steps of a street add up to its numbers and places', () => {
  const s = exactStreet(['N Main St', '00501', [10, 2, 0], [-100, 5, 900], [50, -3, 0]]);
  assert.equal(s.key, 'north main street');
  assert.deepEqual(s.spots, [
    [10, -100, 50],
    [12, -95, 47],
    [12, 805, 47],
  ]);
});
test('a street is in the piece of its first letters, whatever part of town it is in', () => {
  for (const [name, key] of [
    ['N Main St', 'mai'],
    ['Main St SE', 'mai'],
    ['5th Ave', '5th'],
    ['Fifth Avenue NE', '5th'],
    ['Ox Rd', 'ox_'],
    ['North Ave', 'nor'],
  ])
    assert.equal(pieceKey(streetKey(name)), key, name);
});
test('an exact number is found by its street, and one that stands twice is two places', () => {
  const streets = [
      ['Main St', '00501', [10, 2, 0], [100, 0, 900], [0, 0, 20]],
      ['Main St Ct', '00501', [12], [7], [7]],
      ['Oak St', '00501', [12], [0], [0]],
    ].map(exactStreet),
    hits = exactHits(streets, '12 main street', me);
  assert.deepEqual(
    hits.map((h) => [h.title, h.point, h.fit, h.twin]),
    [
      ['12 Main St', [100, 0], 2, 'the western one'],
      ['12 Main St', [1000, 20], 2, 'the eastern one'],
      ['12 Main St Ct', [7, 7], 0, undefined],
    ],
  );
  assert.ok(hits.every((h) => h.exact));
  assert.deepEqual(exactHits(streets, '11 main st', me), []);
  assert.deepEqual(exactHits(streets, 'main st', me), []);
});
test('the exact place comes first, and the range of the same house is left out', () => {
  const exact = exactHits([exactStreet(['Main Street', '00502', [150], [20], [110]])], '150 n main st', me),
    ranges = find('150 n main st', me),
    titles = (l) => l.map((h) => [h.title, h.zip, !!h.exact]);
  assert.deepEqual(titles(exactFirst(exact, ranges, any)), [
    ['150 N Main St', '00777', false],
    ['150 Main Street', '00502', true],
    ['150 N Main Street Ct', '00501', false],
  ]);
  // The county puts it in another zip code than the Census does, and it is the same house.
  const only = (zip) => zip === '00501';
  assert.deepEqual(titles(exactFirst(exact, find('150 n main st, 00501', me), only)), [
    ['150 Main Street', '00502', true],
    ['150 N Main Street Ct', '00501', false],
  ]);
  assert.deepEqual(titles(exactFirst([], ranges, any)), titles(ranges), 'without exact numbers nothing changes');
});
