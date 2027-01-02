import test from 'node:test';
import assert from 'node:assert/strict';
import { sameFiles, testedBy } from '../../tools/same-files.mjs';
import { WORKFLOW, github } from '../../tools/github.mjs';
const sha = (c) => c.repeat(40),
  MAIN = sha('a'),
  MERGED = sha('b'),
  HEAD = sha('c'),
  FILES = sha('d'),
  FLOW = sha('e');
// A whole made-up GitHub where the pull request tested exactly these files. Each test spoils one thing.
function world(spoil = () => {}) {
  const w = {
    commits: {
      [MAIN]: { tree: { sha: FILES }, parents: [{ sha: sha('1') }] },
      [MERGED]: { tree: { sha: FILES }, parents: [{ sha: sha('1') }, { sha: HEAD }] },
    },
    flows: { [MAIN]: FLOW, [HEAD]: FLOW },
    run: {
      id: 7,
      event: 'pull_request',
      path: WORKFLOW,
      head_sha: HEAD,
      repository: { id: 1 },
      head_repository: { id: 1 },
    },
    job: {
      name: 'rides',
      status: 'completed',
      conclusion: 'success',
      steps: [
        { name: 'Set up job', conclusion: 'success' },
        { name: `Tested ${MERGED}`, conclusion: 'success' },
      ],
    },
  };
  spoil(w);
  return async (path) => {
    const [, commit] = /^git\/commits\/(\w+)$/.exec(path) ?? [],
      [, at] = /^contents\/.*\?ref=(\w+)$/.exec(path) ?? [];
    if (commit) return w.commits[commit];
    if (at) return { sha: w.flows[at] };
    if (path.startsWith('actions/workflows/')) return { workflow_runs: [w.run] };
    assert.equal(path, 'actions/runs/7/jobs?filter=latest&per_page=100');
    return { jobs: [{ name: 'golden', status: 'completed', conclusion: 'failure', steps: [] }, w.job] };
  };
}
test('the same files, tested in our own pull request, need no second test', async () => {
  assert.equal(await sameFiles(world(), MAIN), 7);
});
const SPOILED = {
  'other files': (w) => (w.commits[MERGED].tree.sha = sha('f')),
  'a fork': (w) => (w.run.head_repository.id = 2),
  'a fork that is gone': (w) => (w.run.head_repository = null),
  'another event': (w) => (w.run.event = 'push'),
  'another workflow with a job of that name': (w) => (w.run.path = '.github/workflows/mine.yml'),
  'a workflow that the branch changed': (w) => (w.flows[HEAD] = sha('f')),
  'a job that failed': (w) => (w.job.conclusion = 'failure'),
  'a job that was skipped': (w) => (w.job.conclusion = 'skipped'),
  'a job that still runs': (w) => Object.assign(w.job, { status: 'in_progress', conclusion: null }),
  'a job that does not say what it tested': (w) => w.job.steps.pop(),
  'a job that says two things': (w) => w.job.steps.push({ name: `Tested ${sha('9')}`, conclusion: 'success' }),
  'a commit that is not of this pull request': (w) => (w.commits[MERGED].parents[1].sha = sha('9')),
  'a commit that is no merge': (w) => w.commits[MERGED].parents.pop(),
};
for (const [name, spoil] of Object.entries(SPOILED))
  test(`tested again: ${name}`, async () => assert.equal(await sameFiles(world(spoil), MAIN), null));
test('the step has to be named by GitHub, in full', () => {
  const job = (name) => [
    { name: 'rides', status: 'completed', conclusion: 'success', steps: [{ name, conclusion: 'success' }] },
  ];
  assert.equal(testedBy(job(`Tested ${MERGED}`)), MERGED);
  for (const n of ['Tested ', `Run echo Tested ${MERGED}`, `Tested ${MERGED} `, 'Tested ${{ github.sha }}'])
    assert.equal(testedBy(job(n)), null, n);
});
test('an answer that is not a good one is an error, and says nothing of the token', async () => {
  const { ask } = github({ GITHUB_REPOSITORY: 'a/b', GH_TOKEN: 'made-up' }, async () => ({ ok: false, status: 403 }));
  await assert.rejects(ask('actions/runs/1?x=2'), { message: 'GitHub answered 403 to GET actions/runs/1' });
});
