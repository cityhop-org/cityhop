// A square that fails to download must come back by itself, and one that never comes must not stop the ride.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { read } from '../../tools/ts.mjs';
const ROOT = join(import.meta.dirname, '../..'),
  TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.ts': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.css': 'text/css',
  };
test('a square that fails is asked for again, and the city has no hole', async (t) => {
  const asked = {};
  let broken = () => false;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/')
            ? join(ROOT, 'public-data', path.slice(6))
            : join(ROOT, 'web', path),
      square = /nyc\/(-?\d+_-?\d+)\.json\.gz$/.exec(path)?.[1];
    if (square) {
      asked[square] = (asked[square] || 0) + 1;
      if (broken(square, asked[square])) return res.writeHead(503).end();
    }
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    if (extname(file) === '.ts') return res.writeHead(200, { 'content-type': TYPES['.ts'] }).end(read(file));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  t.after(async () => {
    await browser.close();
    server.close();
  });
  const visit = async () => {
    for (const k in asked) delete asked[k];
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 40000 });
    return page;
  };
  const whole = (page) =>
    page.waitForFunction(
      () => !ride.stats().missing && ride.tiles.size > 8 && [...ride.tiles.values()].every((q) => q.g),
      null,
      { timeout: 30000 },
    );
  // Every square fails the first time it is asked for, the close ones too.
  broken = (k, n) => n === 1;
  let page = await visit();
  await whole(page);
  const here = await page.evaluate(() => [...ride.tiles.keys()]);
  assert.ok(
    here.length > 8 && here.every((k) => asked[k] === 2),
    'each came on the second try, and was not asked for more often',
  );
  await page.close();
  // One never comes: four tries, and then the ride goes on without it.
  const never = here.at(-1);
  broken = (k) => k === never;
  page = await visit();
  for (let i = 0; i < 100 && (asked[never] || 0) < 4; i++) await page.waitForTimeout(200);
  await page.waitForTimeout(2000); // and no fifth time
  assert.equal(asked[never], 4);
  assert.ok(!(await page.evaluate((n) => ride.tiles.has(n), never)));
});
