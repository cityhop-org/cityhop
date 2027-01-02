import test from 'node:test';
import assert from 'node:assert/strict';
import { again } from '../../tools/no-mac.mjs';
import { WORKFLOW } from '../../tools/github.mjs';
const NO_MAC = 'The job was not acquired by Runner of type hosted even after multiple attempts',
  waited = (name) => ({ id: 1, name, conclusion: 'cancelled', runner_id: 0, steps: [] });
// A run of a pull request whose job "rides" never got a machine. Each test changes something.
async function outcome(change = () => {}) {
  const w = {
      run: {
        path: WORKFLOW,
        status: 'completed',
        conclusion: 'failure',
        run_attempt: 1,
        event: 'pull_request',
        head_branch: 'feat/1-a&b',
        head_sha: 'new',
        head_repository: { owner: { login: 'someone' } },
      },
      jobs: [
        { id: 2, name: 'tests', conclusion: 'success', runner_id: 5, steps: [{}] },
        waited('rides'),
        { id: 4, name: 'browser', conclusion: 'failure', runner_id: 6, steps: [{}] },
        { id: 3, name: 'publish', conclusion: 'skipped', runner_id: null, steps: [] },
      ],
      notes: [{ message: NO_MAC }],
      open: [{ head: { sha: 'new' } }],
      main: 'new',
    },
    told = [];
  change(w);
  const ask = async (path) => {
    if (path === 'actions/runs/7') return w.run;
    if (path.startsWith('actions/runs/7/jobs')) return { jobs: w.jobs };
    if (path.startsWith('check-runs/')) return w.notes;
    if (path === 'git/ref/heads/main') return { object: { sha: w.main } };
    assert.equal(path, 'pulls?state=open&head=someone:feat%2F1-a%26b');
    return w.open;
  };
  const why = await again({ ask, tell: async (p) => void told.push(p) }, 7);
  assert.deepEqual(told, why === null ? ['actions/runs/7/rerun-failed-jobs'] : []);
  return why;
}
test('a run whose job never got a machine starts again', async () => {
  assert.equal(await outcome(), null);
  assert.equal(await outcome((w) => (w.run.event = 'push')), null);
});
test('a check that ran and failed is never repeated, also when it prints that message', async () => {
  const failed = { id: 1, name: 'screens (a)', conclusion: 'failure', runner_id: 9, steps: [{}] };
  assert.equal(await outcome((w) => (w.jobs = [failed])), '"screens (a)" had a machine, or was stopped');
  assert.equal(await outcome((w) => w.jobs.push(failed)), '"screens (a)" had a machine, or was stopped');
  assert.equal(await outcome((w) => (w.jobs[1].steps = [{}])), '"rides" had a machine, or was stopped');
  // Stopped by a newer push while it waited: no machine either, but no such message.
  assert.equal(
    await outcome((w) => (w.notes = [{ message: 'Canceling since a higher priority request exists' }])),
    '"rides" had a machine, or was stopped',
  );
});
test('the jobs that only sum up do not start a run again by themselves', async () => {
  assert.equal(await outcome((w) => w.jobs.splice(1, 1)), 'no job in it failed by itself');
});
test('it gives up after four tries, and leaves old runs and other workflows alone', async () => {
  assert.equal(await outcome((w) => (w.run.run_attempt = 3)), null);
  assert.equal(await outcome((w) => (w.run.run_attempt = 4)), 'it had 4 tries');
  assert.match(await outcome((w) => (w.open = [{ head: { sha: 'newer' } }])), /closed or newer/);
  assert.match(await outcome((w) => (w.open = [])), /closed or newer/);
  assert.equal(await outcome((w) => Object.assign(w, { main: 'newer' }) && (w.run.event = 'push')), 'main is newer');
  assert.match(await outcome((w) => (w.run.path = '.github/workflows/update.yml')), /not a finished run/);
  assert.match(await outcome((w) => (w.run.status = 'in_progress')), /not a finished run/);
  assert.equal(await outcome((w) => (w.run.conclusion = 'success')), 'it passed');
});
