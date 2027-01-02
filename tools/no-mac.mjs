// GitHub has few Macs, and gives up on a job after some 15 minutes without one. This starts such a run again. A check that ran and failed is
// never repeated. Used by .github/workflows/again.yml, which has the right to start runs, so this must never run code of a pull request:
//   node tools/no-mac.mjs RUN      looks at this one
//   node tools/no-mac.mjs          looks at those of the last hours
import { WORKFLOW, github } from './github.mjs';
const TRIES = 4, // the first one counts
  HOURS = 4,
  SUMS = ['browser', 'golden'], // they only say how the others ended, and start again with them
  NO_MACHINE = /^The job was not acquired by Runner of type hosted/;
// Did this job end without ever having a machine? The message alone is not enough, for a test can print one. Without a machine there is no
// runner and no step, and nothing could have run.
export const neverRan = (job, messages) =>
  !job.runner_id && job.steps.length === 0 && messages.some((m) => NO_MACHINE.test(m));

// Why it is left alone, or null when it was started again.
export async function again({ ask, tell }, id) {
  const run = await ask(`actions/runs/${id}`);
  if (run.path !== WORKFLOW || run.status !== 'completed') return 'not a finished run of the checks';
  if (run.conclusion === 'success') return 'it passed';
  if (run.run_attempt >= TRIES) return `it had ${TRIES} tries`;
  const { jobs } = await ask(`actions/runs/${id}/jobs?filter=latest&per_page=100`),
    bad = jobs.filter((j) => !['success', 'skipped', 'neutral'].includes(j.conclusion) && !SUMS.includes(j.name));
  if (!bad.length) return 'no job in it failed by itself';
  for (const job of bad) {
    const notes = await ask(`check-runs/${job.id}/annotations`);
    if (
      !neverRan(
        job,
        notes.map((n) => n.message),
      )
    )
      return `"${job.name}" had a machine, or was stopped`;
  }
  // Starting an old run again would stop the new one of the same pull request, or publish an old version.
  const branch = encodeURIComponent(run.head_branch);
  if (run.event === 'push') {
    if ((await ask('git/ref/heads/main')).object.sha !== run.head_sha) return 'main is newer';
  } else {
    const from = encodeURIComponent(run.head_repository?.owner.login ?? ''),
      open = await ask(`pulls?state=open&head=${from}:${branch}`);
    if (!open.some((p) => p.head.sha === run.head_sha)) return 'its pull request is closed or newer';
  }
  await tell(`actions/runs/${id}/rerun-failed-jobs`);
  return null;
}
if (import.meta.main) {
  const api = github(process.env),
    since = new Date(Date.now() - HOURS * 3600e3).toISOString(),
    ids = process.argv[2]
      ? [process.argv[2]]
      : (
          await api.ask(`actions/workflows/tests.yml/runs?status=completed&per_page=50&created=%3E${since}`)
        ).workflow_runs
          .filter((r) => r.conclusion !== 'success')
          .map((r) => String(r.id));
  for (const id of ids) {
    if (!/^\d+$/.test(id)) throw Error('A run has a number');
    console.log(`${id}: ${(await again(api, id)) ?? 'started again'}`);
  }
}
