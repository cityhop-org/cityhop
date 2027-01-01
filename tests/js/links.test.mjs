import test from 'node:test';
import assert from 'node:assert/strict';
import { linksFor } from '../../web/src/links.js';
test('every zip gets both sites, over https, and no zip gets nothing', () => {
  const l = linksFor('92109');
  assert.equal(l.length, 3);
  assert.ok(l.every(([, u]) => u.startsWith('https://') && u.includes('92109')));
  assert.deepEqual(linksFor(''), []);
});
