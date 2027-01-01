// The published folder, opened while a new version goes online: a file is missing or still the old one. The page must heal itself.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {extname, join} from 'node:path';
import {chromium} from 'playwright-core';

const ROOT = join(import.meta.dirname, '../..'), TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp'};
let browser, out, server, url, misses = 0, old = false, loads = 0;
before(async () => {
  out = mkdtempSync(join(tmpdir(), 'release-'));
  execFileSync('python3', ['-m', 'pipeline.site', '--out', join(out, 'dist')], {cwd: ROOT});
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname, file = join(out, 'dist', path === '/' ? 'index.html' : path);
    if (path === '/') loads++;
    if (path.endsWith('/src/addresses.js') && misses > 0) { misses--; return old ? res.writeHead(200, {'content-type': 'text/javascript'}).end('export const x = 1;') : res.writeHead(404).end(); }
    if (!existsSync(file) || statSync(file).isDirectory()) return res.writeHead(404).end();
    res.writeHead(200, {'content-type': TYPES[extname(file)] ?? 'application/octet-stream'}).end(readFileSync(file));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); url = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({channel: 'chrome', headless: true, args: process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']});
});
after(async () => { await browser?.close(); server?.closeAllConnections(); server?.close(); rmSync(out, {recursive: true, force: true}); });

const start = async (n, stale, started) => {
  misses = n; old = stale; loads = 0;
  const context = await browser.newContext(), page = await context.newPage();
  await page.goto(url);
  if (started) await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, {timeout: 25000});
  else for (let i = 0; i < 60 && loads < 4; i++) await page.waitForTimeout(250);
  await page.waitForTimeout(started ? 0 : 2500);
  await context.close();
  return loads;
};
test('the published page starts', async () => assert.equal(await start(0, false, true), 1));
test('a missing file is asked for again', async () => assert.equal(await start(1, false, true), 2));
test('an old file is replaced by the new one', async () => assert.equal(await start(2, true, true), 3));
test('a page that stays broken gives up after three tries', async () => assert.equal(await start(99, false, false), 4));
