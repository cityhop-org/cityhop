// The street files of a county: what is let through, mended and refused, and which squares are around a spot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { saved } from '../../web/src/read.ts';
import { isWaysIndex, isWaysSquare, partOf, squaresAround } from '../../web/src/ways-file.ts';

// Three crossings in a row, 100 m apart, and two pieces of street. The second goes on in the next square and in the next county.
const good = () => ({
  x: [0, 100, 100],
  y: [0, 0, 0],
  from: [0, 1],
  to: [1, 1],
  more: [0, 5],
  road: [0, 1],
  use: [31, 16],
  seam: [[2], [40]],
  edge: [[2, 430000000, -789975000]],
});
const list = () => ({
  origin: [43, -79],
  kinds: ['residential', 'footway'],
  roads: [
    [0, 48],
    [1, 0],
  ],
  size: 1000,
  i: [-1, 1, 1, -1],
  j: [0, 0, 0, 1],
  bytes: [10, 20, 30, 40],
});
const open = (is, make) => (change) => {
  const file = make();
  change(file);
  return saved(is, file);
};
const square = open(isWaysSquare, good),
  index = open(isWaysIndex, list);

test('good files are taken as they are', () => {
  for (const [is, make] of [
    [isWaysSquare, good],
    [isWaysIndex, list],
  ]) {
    const file = make();
    assert.equal(saved(is, file), file);
    assert.ok(is({ ...file, source: 'OpenStreetMap', later: 'something new' }));
  }
});
test('a square without any street is a square', () => {
  const none = Object.fromEntries(Object.keys(good()).map((k) => [k, []]));
  assert.ok(isWaysSquare({ ...none, seam: [[], []] }));
});
test('lists that do not belong together are refused', () => {
  for (const k of ['x', 'y', 'from', 'to', 'more', 'road', 'use'])
    assert.equal(
      square((f) => f[k].pop()),
      undefined,
      `${k} is one short`,
    );
  for (const k of ['i', 'j', 'bytes'])
    assert.equal(
      index((f) => f[k].pop()),
      undefined,
      `${k} is one short`,
    );
  assert.equal(
    square((f) => f.seam[1].pop()),
    undefined,
  );
});
test('a street that leads nowhere is refused', () => {
  assert.equal(
    square((f) => (f.to[1] = 2)),
    undefined,
  );
  assert.equal(
    square((f) => (f.from[1] = 9)),
    undefined,
  );
  assert.equal(
    square((f) => (f.seam[0][0] = 3)),
    undefined,
  );
  assert.equal(
    square((f) => f.edge.push([3, 0, 0])),
    undefined,
    'a crossing that is not there',
  );
  assert.equal(
    index((f) => (f.roads[1][0] = 2)),
    undefined,
  );
  assert.equal(partOf(list(), [0, 0], { ...good(), road: [0, 2] }), null, 'a kind that the index does not have');
});
test('what is no number, or too large a one, is refused', () => {
  for (const bad of [null, '1', NaN, Infinity, -1, 0.5]) {
    assert.equal(
      square((f) => (f.from[0] = bad)),
      undefined,
      `from ${bad}`,
    );
    assert.equal(
      square((f) => (f.to[0] = bad)),
      undefined,
      `to ${bad}`,
    );
    assert.equal(
      index((f) => (f.bytes[0] = bad)),
      undefined,
      `bytes ${bad}`,
    );
  }
  assert.equal(
    square((f) => (f.x[1] = 1e9)),
    undefined,
  );
  assert.equal(
    square((f) => (f.more[1] = -3)),
    undefined,
  );
  assert.equal(
    index((f) => (f.size = 0)),
    undefined,
  );
  assert.equal(
    index((f) => (f.origin = [430, -79])),
    undefined,
  );
});
test('a speed limit that cannot be counts as not known', () => {
  for (const bad of [-30, 486, null, 'fast']) assert.deepEqual(index((f) => (f.roads[0][1] = bad)).roads[0], [0, 0]);
});
test('a part that is missing, or no file at all', () => {
  for (const k of Object.keys(good()))
    assert.equal(
      square((f) => delete f[k]),
      undefined,
      k,
    );
  for (const k of Object.keys(list()))
    assert.equal(
      index((f) => delete f[k]),
      undefined,
      k,
    );
  for (const x of [null, [], 'text', 7, {}]) {
    assert.equal(saved(isWaysSquare, x), undefined);
    assert.equal(saved(isWaysIndex, x), undefined);
  }
});
test('a bad place at the county line is left out, and the rest stays', () => {
  assert.deepEqual(
    square((f) => f.edge.push([1, 'north', 0], null, [-1, 0, 0])),
    good(),
  );
  assert.equal(
    square((f) => (f.edge = 'none')),
    undefined,
  );
});
test('a square knows where it lies', () => {
  const part = partOf(list(), [-1, 2], good());
  assert.deepEqual(
    [part.x, part.y],
    [
      [-1000, 100, 100],
      [2000, 0, 0],
    ],
  );
  assert.deepEqual(part.roads, list().roads);
});
test('the squares around a spot, and where their bytes are', () => {
  const near = (spot, far) => squaresAround(list(), spot, far).map((s) => [s.i, s.j, s.at, s.bytes, s.away]);
  assert.deepEqual(near([500, 500], 0), [[0, 0, 10, 20, 0]]);
  assert.deepEqual(near([900, 500], 150), [
    [0, 0, 10, 20, 0],
    [1, 0, 30, 30, 100],
  ]);
  assert.deepEqual(near([500, 900], 150), [
    [0, 0, 10, 20, 0],
    [0, 1, 60, 40, 100],
  ]);
  assert.equal(near([500, 500], 1e5).length, 4);
});
