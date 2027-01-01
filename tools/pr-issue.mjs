// Every pull request says which issue it is for, and its branch is named by our convention. Runs on GitHub, see .github/workflows/issue.yml.
// Reads from the environment, because the text is written by anyone: BODY, BRANCH, AUTHOR, FORK ('true' for a branch from a fork).
const TYPES = ['feat', 'fix', 'refactor', 'docs', 'test', 'chore'];
// "Closes #12" finishes the issue, "Part of #12" does not.
export const issues = (body) =>
  [
    ...body
      .replace(/<!--[\s\S]*?-->/g, '')
      .matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of)\s*:?\s+(?:cityhop-org\/cityhop)?#(\d+)\b/gi),
  ].map((m) => Number(m[1]));
export function wrong({ body = '', branch = '', author = '', fork = false }) {
  if (author === 'dependabot[bot]') return [];
  const list = [];
  if (!issues(body).length)
    list.push(
      'Say which issue this is for: write "Closes #12", or "Part of #12" when more is to come. No issue yet? Make one first.',
    );
  if (!fork && !new RegExp(`^(${TYPES.join('|')})/[a-z0-9][a-z0-9-]*$`).test(branch))
    list.push(
      `Name the branch type/issue-short-name, such as fix/115-small-map. Types: ${TYPES.join(', ')}. This is ${branch}.`,
    );
  return list;
}
if (import.meta.main) {
  const { BODY, BRANCH, AUTHOR, FORK } = process.env,
    list = wrong({ body: BODY, branch: BRANCH, author: AUTHOR, fork: FORK === 'true' });
  for (const l of list) console.error(l);
  process.exitCode = list.length ? 1 : 0;
}
