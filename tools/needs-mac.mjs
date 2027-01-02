// Which of the checks that need a Mac a pull request has to run. GitHub gives us few of those at a time. Used by .github/workflows/tests.yml:
//   git diff --name-only HEAD^1 HEAD | node tools/needs-mac.mjs      prints browser=true or false, and pictures=true or false
// browser: the ride tests. pictures: golden pictures and speed. A file that is not named here needs both, so a new folder is never missed.
const NEITHER = [
    /^docs\//,
    /^[A-Z_]+\.md$/,
    /\/(AGENTS|CLAUDE)\.md$/,
    /^LICENSE$/,
    /^\.claude\//,
    /^\.githooks\//,
    /^\.github\/(ISSUE_TEMPLATE\/|pull_request_template\.md$|workflows\/(issue|ingest|update|again)\.yml$)/,
    /^tests\/js\//,
    /^tests\/python\/test_\w+\.py$/,
  ],
  // The builder makes the town that ride.test.mjs rides through. What the page shows in the pictures is built already, in public-data/.
  BROWSER = [/^pipeline\/(?!(site|keep)\.py$)[\w/]+\.(py|json|overpass)$/, /^tests\/python\//, /^sources\//];
const any = (list, f) => list.some((r) => r.test(f));
export function needs(files) {
  const left = files.filter((f) => !any(NEITHER, f));
  // Nothing at all looks like a mistake in asking, so then everything runs.
  if (!files.length) return { browser: true, pictures: true };
  return { browser: left.length > 0, pictures: left.some((f) => !any(BROWSER, f)) };
}
if (import.meta.main) {
  let text = '';
  for await (const part of process.stdin) text += part;
  const { browser, pictures } = needs(text.split('\n').filter(Boolean));
  console.log(`browser=${browser}\npictures=${pictures}`);
}
