// The published folder, opened while a new version goes online: a file is missing or still the old one. The page must heal itself.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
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
  };
let browser,
  out,
  server,
  url,
  part,
  misses = 0,
  old = false,
  loads = 0;
before(async () => {
  out = mkdtempSync(join(tmpdir(), 'release-'));
  execFileSync('python3', ['-m', 'pipeline.site', '--out', join(out, 'dist')], { cwd: ROOT });
  part = /src\/(chunk-[^"]+\.js)/.exec(readFileSync(join(out, 'dist/index.html'), 'utf8'))[1]; // a file the game cannot start without
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file = join(out, 'dist', path === '/' ? 'index.html' : path);
    if (path === '/') loads++;
    if (path.endsWith('/' + part) && misses > 0) {
      misses--;
      return old
        ? res.writeHead(200, { 'content-type': 'text/javascript' }).end('export const x = 1;')
        : res.writeHead(404).end();
    }
    if (!existsSync(file) || statSync(file).isDirectory()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
});
after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
  rmSync(out, { recursive: true, force: true });
});

const start = async (n, stale, started) => {
  misses = n;
  old = stale;
  loads = 0;
  const context = await browser.newContext(),
    page = await context.newPage();
  await page.goto(url);
  if (started) await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 25000 });
  else for (let i = 0; i < 60 && loads < 4; i++) await page.waitForTimeout(250);
  await page.waitForTimeout(started ? 0 : 2500);
  await context.close();
  return loads;
};
test('the published page starts', async () => assert.equal(await start(0, false, true), 1));
test('a missing file is asked for again', async () => assert.ok((await start(1, false, true)) <= 2)); // by the browser itself, or with one reload
test('an old file is replaced by the new one', async () => assert.equal(await start(2, true, true), 3));
test('a page that stays broken gives up after three tries', async () => assert.equal(await start(99, false, false), 4));
test('what loads on demand is there too, and every file says where to read it', async () => {
  misses = 0;
  const page = await browser.newPage(),
    wrong = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  page.on('response', (r) => {
    if (/\.js$/.test(r.url()) && !r.ok()) wrong.push(r.url());
  });
  await page.goto(url);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 25000 });
  await page.keyboard.press('i');
  await page.waitForSelector('#about .street canvas', { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.click('#filt');
  await page.waitForSelector('#filter:not([hidden])', { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await page.waitForSelector('#home:not([hidden])', { timeout: 10000 });
  assert.deepEqual(wrong, []);
  await page.close();
  const code = readFileSync(
      join(out, 'dist', /src="(v[^"]+main\.js)"/.exec(readFileSync(join(out, 'dist/index.html'), 'utf8'))[1]),
      'utf8',
    ),
    map = /sourceMappingURL=(\S+)/.exec(code)[1];
  assert.match(code, /^\/\/ Readable code: https:/);
  assert.ok(
    readFileSync(
      join(out, 'dist', /v\/\w+\/src\//.exec(readFileSync(join(out, 'dist/index.html'), 'utf8'))[0], map),
      'utf8',
    ).includes('sourcesContent'),
  );
});
test('squares are built in a worker, and by the game itself where there is none', async () => {
  misses = 0;
  for (const without of [false, true]) {
    const page = await browser.newPage(),
      wrong = [];
    page.on('pageerror', (e) => wrong.push(e.message));
    if (without)
      await page.addInitScript(() => {
        delete window.Worker;
      });
    await page.goto(url);
    await page.waitForFunction(
      () => {
        const t = window.ride?.tiles && [...ride.tiles.values()];
        return t?.length > 8 && t.every((q) => q.g);
      },
      null,
      { timeout: 30000 },
    );
    assert.equal(page.workers().length, without ? 0 : 1);
    assert.deepEqual(wrong, []);
    await page.close();
  }
});
