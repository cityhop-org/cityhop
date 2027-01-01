import test from 'node:test';
import assert from 'node:assert/strict';
const { describe, away } = await import('../../web/src/searchbox.js');
test('rows say what they are', () => {
  const st = { 'Kent Avenue': [0, 0, 0] };
  assert.deepEqual(describe('1803 Kent Avenue Smallville, Ga 30338', st), {
    kind: 'address',
    title: '1803 Kent Avenue',
    sub: 'Smallville, GA 30338',
  });
  assert.equal(describe('Kent Avenue', st).kind, 'street');
  assert.equal(describe('Peachtree Middle School', st).kind, 'school');
  assert.equal(describe('Kroger', st).kind, 'place');
});
test('distances', () =>
  assert.deepEqual(
    [away(30), away(3218), away(450, false), away(2500, false)],
    ['100 ft', '2.0 mi', '450 m', '2.5 km'],
  ));
