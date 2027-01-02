// Asks GitHub about this repository's runs. For the two small tools in .github/workflows/ that need to know: same-files.mjs and no-mac.mjs.
// The token comes from the workflow, which also says what it may do.
export const WORKFLOW = '.github/workflows/tests.yml';
export function github({ GITHUB_REPOSITORY: repo, GH_TOKEN: token }, send = fetch) {
  const call = async (path, method = 'GET') => {
    const r = await send(`https://api.github.com/repos/${repo}/${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw Error(`GitHub answered ${r.status} to ${method} ${path.split('?')[0]}`);
    return r;
  };
  return {
    ask: async (path) => (await call(path)).json(),
    tell: async (path) => void (await call(path, 'POST')),
  };
}
