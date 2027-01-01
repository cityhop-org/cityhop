// A page stays open while two newer versions go online, and then opens every window for the first time. Each release is made the way
// .github/workflows/tests.yml does it: pipeline.site builds it, pipeline.keep adds the files of the versions that are live.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';

const ROOT = join(import.meta.dirname, '../..'),
  TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
  },
  // Not execFileSync: the server below has to answer while a release is made.
  run = promisify(execFile);
// What to click, and what is there once the window works.
const WINDOWS = [
  ['lay', '#layered input[type=checkbox]'],
  ['filt', '#filter:not([hidden])'],
  ['cover', '#covers .sources input'],
  ['spot', '#home:not([hidden])'],
  ['how', '#about .street canvas'],
];

test('a page that is open while new versions go online can still open every window', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'newer-'));
  let live = '',
    browser = null;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file = join(live, path === '/' ? 'index.html' : path);
    if (!existsSync(file) || statSync(file).isDirectory()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(async () => {
    await browser?.close();
    server.closeAllConnections();
    server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${server.address().port}/`;
  // The mark of a version is its commit, so each release gets a git folder of its own with one empty commit.
  const release = async (name) => {
    const out = join(home, name),
      env = { ...process.env, GIT_DIR: join(home, `${name}.git`) },
      who = ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'];
    await run('git', ['init', '-q', '--bare', env.GIT_DIR]);
    const tree = (await run('git', ['hash-object', '-t', 'tree', '-w', '/dev/null'], { env })).stdout.trim(),
      commit = (await run('git', [...who, 'commit-tree', tree, '-m', name], { env })).stdout.trim();
    await run('git', ['update-ref', 'HEAD', commit], { env });
    await run('python3', ['-m', 'pipeline.site', '--out', out], { cwd: ROOT, env });
    if (live) await run('python3', ['-m', 'pipeline.keep', url, '--out', out], { cwd: ROOT });
    live = out;
    return { out, mark: commit.slice(0, 10) };
  };
  const first = await release('first');
  await release('second');
  const third = await release('third');

  live = first.out;
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } }),
    wrong = [],
    late = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  page.on('response', (r) => {
    if (!/\/v\//.test(r.url())) return;
    if (live === third.out) late.push(r.url());
    if (!r.ok()) wrong.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await page.goto(url);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  live = third.out;

  for (const [button, inside] of WINDOWS) {
    await page.evaluate((id) => document.getElementById(id).click(), button);
    const opened = await page.waitForSelector(inside, { timeout: 15000 }).then(
      () => true,
      () => false,
    );
    assert.ok(opened, `#${button} did not open. ${wrong.join(' | ')}`);
    await page.keyboard.press('Escape');
  }
  // The gardens come by themselves, some seconds after the first picture.
  for (let i = 0; i < 60 && !late.some((u) => /\/garden-/.test(u)); i++) await page.waitForTimeout(250);
  assert.ok(
    late.some((u) => /\/garden-/.test(u)),
    'the gardens were never asked for',
  );
  assert.ok(
    late.every((u) => u.includes(`/v/${first.mark}/`)),
    'only files of the version that was opened',
  );
  assert.deepEqual(wrong, []);
  // And everything else the first version may still ask for.
  const code = `v/${first.mark}/src`;
  for (const name of readdirSync(join(first.out, code)).filter((n) => n.endsWith('.js')))
    assert.ok(
      readFileSync(join(first.out, code, name)).equals(readFileSync(join(third.out, code, name))),
      `${name} is the same file two versions later`,
    );
});
