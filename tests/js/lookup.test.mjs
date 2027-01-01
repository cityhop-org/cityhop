import test from 'node:test';
import assert from 'node:assert/strict';
import { lookUp } from '../../web/src/links.ts';
test('address search is one safe https link', () => {
  const u = new URL(lookUp('12 Main St & Co', '30338'));
  assert.equal(u.protocol, 'https:');
  assert.equal(u.searchParams.get('q'), '"12 Main St & Co" 30338 for sale or rent');
});
