// Did every browser check pass, or was it not needed for a reason we know? The jobs "browser" and "golden" of .github/workflows/tests.yml ask
// this about the jobs that do the work, with what GitHub says of them in NEEDS. A job that was skipped for any other reason counts as failed.
export function problems(name, needs, event) {
  const { what, same, rides, screens } = needs,
    pull = event === 'pull_request' && what.result === 'success';
  if (name === 'golden') {
    if (rides.outputs.golden === 'success' || (pull && what.outputs.pictures === 'false')) return [];
    return [`golden: ${rides.outputs.golden || rides.result}`];
  }
  if (name !== 'browser') throw Error(`No check is called "${name}"`);
  const notNeeded = pull && what.outputs.browser === 'false',
    before = event === 'push' && same.result === 'success' && same.outputs.tested === 'true',
    list = [];
  if (!(rides.result === 'success' || (rides.result === 'skipped' && (notNeeded || before)))) {
    const parts = Object.entries(rides.outputs).filter(([, how]) => how && how !== 'success' && how !== 'skipped');
    list.push(...(parts.length ? parts.map(([part, how]) => `${part}: ${how}`) : [`rides: ${rides.result}`]));
  }
  if (!(screens.result === 'success' || (screens.result === 'skipped' && notNeeded)))
    list.push(`screens: ${screens.result}`);
  return list;
}
if (import.meta.main) {
  const list = problems(process.argv[2], JSON.parse(process.env.NEEDS), process.env.GITHUB_EVENT_NAME);
  console.log(list.length ? `::error::Not passed. ${list.join(', ')}` : 'Passed, or not needed');
  process.exitCode = list.length ? 1 : 0;
}
