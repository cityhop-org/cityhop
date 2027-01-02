// Were exactly the files of this commit of main tested on a Mac before, in its pull request? Then main need not do it again. Used by
// .github/workflows/tests.yml:   node tools/same-files.mjs      prints tested=true or tested=false
//
// A wrong yes would put something online that nobody tested, so this believes only what nobody outside can write, and any doubt is a no:
// - The run is one of our own repository. Pull requests from forks may change the workflow, so theirs never count.
// - GitHub itself says that the job "rides" of it passed. Not an artifact, a cache or a status, which the code under test could write.
// - That job has a step named after the commit it checked out. GitHub fills in the name before any of our code runs. The name is only as
//   honest as the workflow file, so that has to be the same file as the one on main.
// - That commit holds the same files as ours: git's tree hash, which is made from every name and every byte.
import { WORKFLOW, github } from './github.mjs';
const STEP = /^Tested ([0-9a-f]{40})$/,
  LATEST = 25; // runs to look at. Older ones are from before other changes came in, so their files differ
const workflowAt = async (ask, commit) => (await ask(`contents/${WORKFLOW}?ref=${commit}`)).sha;

// The commit a passed job "rides" says it tested, or null.
export function testedBy(jobs) {
  const own = jobs.filter((j) => j.name === 'rides');
  if (own.length !== 1 || own[0].status !== 'completed' || own[0].conclusion !== 'success') return null;
  const named = own[0].steps.filter((s) => STEP.test(s.name));
  return named.length === 1 && named[0].conclusion === 'success' ? STEP.exec(named[0].name)[1] : null;
}
const ours = (run) =>
  run.event === 'pull_request' &&
  run.path === WORKFLOW &&
  Number.isInteger(run.repository?.id) &&
  run.head_repository?.id === run.repository.id;

// The id of the run that tested the files of this commit, or null.
export async function sameFiles(ask, commit) {
  const files = (await ask(`git/commits/${commit}`)).tree.sha,
    workflow = await workflowAt(ask, commit),
    { workflow_runs: runs } = await ask(
      `actions/workflows/tests.yml/runs?event=pull_request&status=completed&per_page=${LATEST}`,
    );
  if (!/^[0-9a-f]{40}$/.test(files) || !/^[0-9a-f]{40}$/.test(workflow)) return null;
  for (const run of runs.filter(ours)) {
    const tested = testedBy((await ask(`actions/runs/${run.id}/jobs?filter=latest&per_page=100`)).jobs);
    if (!tested) continue;
    const merged = await ask(`git/commits/${tested}`);
    // What a pull request tests is its last commit merged into main: two parents, and the second is the commit the run is for.
    if (merged.tree.sha !== files || merged.parents.length !== 2 || merged.parents[1].sha !== run.head_sha) continue;
    if ((await workflowAt(ask, run.head_sha)) === workflow) return run.id;
  }
  return null;
}
if (import.meta.main) {
  let run = null;
  try {
    run = await sameFiles(github(process.env).ask, process.env.GITHUB_SHA);
  } catch (e) {
    console.error(`Could not find out, so it is tested again: ${e.message}`);
  }
  console.error(run ? `The same files passed in run ${run}` : 'No run with the same files');
  console.log(`tested=${run !== null}`);
}
