import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { changed, isJobs, isStored, long, size, stateOf, versionWords } from '../../web/src/numbers.ts';
import { saved } from '../../web/src/read.ts';
const run = {
    start: '2027-01-08T08:41:00Z',
    seconds: 95,
    ok: true,
    reason: null,
    counties: 9,
    files: 1200,
    bytes: 4_200_000,
    newest: '2025-09-30',
    next: '2027-02-08',
  },
  job = { id: 'sold', name: 'Homes sold', where: 'On GitHub', old_after: 730, runs: [run] },
  at = (day) => Date.parse(day + 'T12:00:00Z');
test('a job is well, failed, late, or its data is old', () => {
  const state = (o, day = '2027-01-20') => stateOf({ ...job, ...o }, at(day));
  assert.deepEqual(state({}), { word: 'Worked', bad: false, why: [] });
  assert.deepEqual(state({ runs: [] }), { word: 'No record yet', bad: false, why: [] });
  const failed = state({ runs: [{ ...run, ok: false, reason: 'a source did not answer' }, run] });
  assert.deepEqual(failed, { word: 'Did not work', bad: true, why: ['A source did not answer'] });
  assert.equal(state({}, '2027-02-11').bad, false, 'GitHub may take three days');
  assert.equal(state({}, '2027-02-13').word, 'Late');
  assert.equal(state({ old_after: 100 }).word, 'Old data');
  assert.equal(state({ old_after: null, runs: [{ ...run, newest: '2001' }] }).bad, false);
  assert.equal(state({ old_after: 30, runs: [{ ...run, newest: '2026' }] }).bad, false, 'a year lasts to its end');
  assert.equal(
    state({
      old_after: 30,
      runs: [
        { ...run, newest: null },
        { ...run, newest: '2024-05' },
      ],
    }).bad,
    true,
  );
});
test('what changed, how long and how large, in words', () => {
  assert.equal(changed(run), '9 counties, 1,200 files, 4.2 MB');
  assert.equal(changed({ ...run, counties: 1, files: 1, bytes: 900 }), '1 county, 1 file, 900 bytes');
  assert.equal(changed({ ...run, counties: 0, files: 0, bytes: 0 }), 'Nothing new');
  assert.equal(changed({ ...run, counties: null, files: null, bytes: null }), 'Not known');
  assert.deepEqual([0, 999, 1000, 52_300, 31_400_000_000, 2e12].map(size), [
    '0 bytes',
    '999 bytes',
    '1.0 KB',
    '52 KB',
    '31 GB',
    '2,000 GB',
  ]);
  assert.deepEqual([1, 95, 720, 11_000].map(long), ['1 second', '95 seconds', '12 minutes', '3 h 3 min']);
});
test('a bad record is left out, and the others stay', () => {
  const good = { made: '2027-01-08T09:00:00Z', jobs: [job] };
  assert.ok(isJobs(good));
  const bad = [{ ...run, start: 'yesterday' }, { ...run, next: '2027-99' }, { ...run, ok: 'yes' }, null];
  const mended = saved(isJobs, { ...good, jobs: [{ ...job, runs: [...bad, run] }, { id: 'x' }, 5] });
  assert.deepEqual(mended, good);
  for (const x of [null, [], {}, { made: 'x', jobs: [] }, { made: good.made }])
    assert.equal(saved(isJobs, x), undefined);
  const kind = { name: 'Schools', files: 3, bytes: 9 };
  assert.deepEqual(saved(isStored, { made: good.made, kinds: [kind, { ...kind, files: -1 }] }).kinds, [kind]);
});
test('it knows whether a newer version is online', () => {
  const mine = 'a'.repeat(40);
  assert.match(versionWords(mine, 'a'.repeat(10)), /^This is the version/);
  assert.match(versionWords(mine, 'b'.repeat(10)), /newer one is online, bbbbbbb\./);
  assert.match(versionWords(mine, undefined), /could not ask/);
  assert.match(versionWords('', 'b'.repeat(10)), /own computer/);
});
