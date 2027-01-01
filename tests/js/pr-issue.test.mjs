import test from 'node:test';
import assert from 'node:assert/strict';
import { issues, wrong } from '../../tools/pr-issue.mjs';
const branch = 'fix/115-small-map';
test('a pull request names its issue', () => {
  assert.deepEqual(issues('Closes #115 and part of #93. See #7.'), [115, 93]);
  assert.deepEqual(issues('Fixes: #1, resolved cityhop-org/cityhop#2'), [1, 2]);
  assert.deepEqual(wrong({ body: 'Part of #93', branch }), []);
  for (const body of ['', undefined, 'See #7', '<!-- Closes #12 -->', 'Closes #', 'encloses #5'])
    assert.equal(wrong({ body, branch }).length, 1, String(body));
});
test('a branch is named by type, except on a fork', () => {
  const body = 'Closes #1';
  for (const b of ['feat/135-county-lines', 'docs/branch-names']) assert.deepEqual(wrong({ body, branch: b }), [], b);
  for (const b of ['all-sources', 'feature/1-x', 'fix/', 'Fix/1-x', 'fix/1 x'])
    assert.equal(wrong({ body, branch: b }).length, 1, b);
  assert.deepEqual(wrong({ body, branch: 'patch-1', fork: true }), []);
  assert.deepEqual(wrong({ branch: 'dependabot/npm/x', author: 'dependabot[bot]' }), []);
});
