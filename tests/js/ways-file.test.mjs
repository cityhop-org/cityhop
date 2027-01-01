// The street file of a county: what is let through, mended and refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { saved } from '../../web/src/read.ts';
import { isWays } from '../../web/src/ways-file.ts';

// Three crossings in a row, 100 m apart, and two pieces of street. The second goes on in the next county.
const good = () => ({
  origin: [43, -79],
  kinds: ['residential', 'footway'],
  roads: [
    [0, 48],
    [1, 0],
  ],
  x: [0, 100, 100],
  y: [0, 0, 0],
  from: [0, 1],
  to: [1, 1],
  more: [0, 5],
  road: [0, 1],
  use: [31, 16],
  edge: [[2, 430000000, -789975000]],
});
const open = (change) => {
  const file = good();
  change(file);
  return saved(isWays, file);
};

test('a good file is taken as it is', () => {
  const file = good();
  assert.ok(isWays(file));
  assert.equal(saved(isWays, file), file);
  assert.ok(isWays({ ...file, source: 'OpenStreetMap', later: 'something new' }));
});
test('a file without any street is a file', () => {
  const none = Object.fromEntries(Object.keys(good()).map((k) => [k, []]));
  assert.ok(isWays({ ...none, origin: [43, -79] }));
});
test('lists that do not belong together are refused', () => {
  for (const k of ['x', 'y', 'from', 'to', 'more', 'road', 'use'])
    assert.equal(
      open((f) => f[k].pop()),
      undefined,
      `${k} is one short`,
    );
});
test('a street that leads nowhere is refused', () => {
  assert.equal(
    open((f) => (f.to[1] = 2)),
    undefined,
  );
  assert.equal(
    open((f) => (f.from[1] = 9)),
    undefined,
  );
  assert.equal(
    open((f) => (f.road[0] = 2)),
    undefined,
  );
  assert.equal(
    open((f) => (f.roads[1][0] = 2)),
    undefined,
  );
});
test('what is no number, or too large a one, is refused', () => {
  for (const bad of [null, '1', NaN, Infinity, -1, 0.5]) {
    assert.equal(
      open((f) => (f.from[0] = bad)),
      undefined,
      `from ${bad}`,
    );
    assert.equal(
      open((f) => (f.to[0] = bad)),
      undefined,
      `to ${bad}`,
    );
  }
  assert.equal(
    open((f) => (f.x[1] = 1e9)),
    undefined,
  );
  assert.equal(
    open((f) => (f.more[1] = -3)),
    undefined,
  );
  assert.equal(
    open((f) => (f.origin = [430, -79])),
    undefined,
  );
});
test('a speed limit that cannot be counts as not known', () => {
  for (const bad of [-30, 486, null, 'fast']) assert.deepEqual(open((f) => (f.roads[0][1] = bad)).roads[0], [0, 0]);
});
test('a part that is missing, or no file at all', () => {
  for (const k of Object.keys(good()))
    assert.equal(
      open((f) => delete f[k]),
      undefined,
      k,
    );
  for (const x of [null, [], 'text', 7, {}]) assert.equal(saved(isWays, x), undefined);
});
test('a bad place at the border is left out, and the rest stays', () => {
  const file = open((f) => f.edge.push([1, 'north', 0], null, [-1, 0, 0]));
  assert.deepEqual(file, good());
  assert.equal(
    open((f) => (f.edge = 'none')),
    undefined,
  );
  assert.equal(
    open((f) => f.edge.push([3, 0, 0])),
    undefined,
    'a crossing that is not there',
  );
});
