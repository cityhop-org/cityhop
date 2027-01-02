import test from 'node:test';
import assert from 'node:assert/strict';
import { problems as ask } from '../../tools/passed.mjs';
const problems = (needs, event) => ask('browser', needs, event),
  job = (result, outputs = {}) => ({ result, outputs }),
  all = (change = {}) => ({
    what: job('success', { browser: 'true' }),
    same: job('skipped'),
    rides: job('success'),
    screens: job('success'),
    ...change,
  }),
  not = job('success', { browser: 'false' }),
  known = job('success', { tested: 'true' });
test('all passed', () => assert.deepEqual(problems(all(), 'pull_request'), []));
test('a job that did not pass is named', () => {
  for (const r of ['failure', 'cancelled', 'skipped']) {
    assert.deepEqual(problems(all({ rides: job(r) }), 'push'), [`rides: ${r}`]);
    assert.deepEqual(problems(all({ screens: job(r) }), 'pull_request'), [`screens: ${r}`]);
  }
});
test('skipped is fine only when a pull request needs none of it, or main has the same files as one that passed', () => {
  const none = { rides: job('skipped'), screens: job('skipped') };
  assert.deepEqual(problems(all({ what: not, ...none }), 'pull_request'), []);
  assert.equal(problems(all({ what: not, ...none }), 'push').length, 2);
  assert.equal(problems(all({ what: job('failure', { browser: 'false' }), ...none }), 'pull_request').length, 2);
  assert.deepEqual(problems(all({ same: known, rides: job('skipped') }), 'push'), []);
  assert.deepEqual(problems(all({ same: known, ...none }), 'push'), ['screens: skipped']);
  assert.deepEqual(problems(all({ same: known, rides: job('skipped') }), 'pull_request'), ['rides: skipped']);
  assert.deepEqual(problems(all({ same: known, rides: job('failure') }), 'push'), ['rides: failure']);
  assert.deepEqual(problems(all({ same: job('failure', { tested: 'true' }), rides: job('skipped') }), 'push'), [
    'rides: skipped',
  ]);
});
test('of a job that failed it says which part', () => {
  const rides = job('failure', { golden: 'failure', tests: 'success', speed: 'skipped' });
  assert.deepEqual(problems(all({ rides }), 'pull_request'), ['golden: failure']);
  assert.throws(() => ask('speed', all(), 'push'), /No check/);
});
test('golden goes by its own part, whatever the rides did', () => {
  const golden = (rides, what = job('success', { pictures: 'true' })) => ask('golden', { what, rides }, 'pull_request');
  assert.deepEqual(golden(job('failure', { golden: 'success', tests: 'failure' })), []);
  assert.deepEqual(golden(job('failure', { golden: 'failure' })), ['golden: failure']);
  assert.deepEqual(golden(job('failure', { golden: 'skipped' })), ['golden: skipped']);
  assert.deepEqual(golden(job('cancelled')), ['golden: cancelled']);
  assert.deepEqual(golden(job('skipped')), ['golden: skipped']);
  assert.deepEqual(golden(job('skipped'), job('success', { pictures: 'false' })), []);
  assert.deepEqual(golden(job('skipped'), job('failure', { pictures: 'false' })), ['golden: skipped']);
});
