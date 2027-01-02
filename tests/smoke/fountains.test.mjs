// Fountains, in the piece of San Diego County that is in the repository. Its water file is made up here: a pond with a row of jets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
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
const HERE = '-79_-6',
  JETS = Array.from({ length: 20 }, (_, n) => [100 + n * 3, 100]).flat(),
  WATER = gzipSync(
    JSON.stringify({
      squares: {
        [HERE]: [
          [0, [80, 80, 180, 80, 180, 120, 80, 120]],
          [3, JETS],
        ],
      },
    }),
  );
test('a fountain of the map has its jets, and goes with the water when that is switched off', async (t) => {
  const asked = new Set();
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/us/')
            ? join(ROOT, 'tests/fixtures/counties', path.slice(9))
            : join(ROOT, 'web', path),
      made = path.endsWith('/06073.water.json.gz') ? WATER : null;
    asked.add(path);
    if (!made && (!existsSync(file) || !statSync(file).isFile())) return res.writeHead(404).end();
    const all = made ?? read(file),
      part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    res
      .writeHead(part ? 206 : 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
      .end(part ? all.subarray(+part[1], +part[2] + 1) : all);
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
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 } }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/?town=06073&near=32.9935,-117.2600`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  await page.evaluate((k) => {
    const [i, j] = k.split('_').map(Number);
    Object.assign(ride.me, { x: i * 512 + 130, y: j * 512 + 40, a: 0, v: 0, z: 0, h: null });
  }, HERE);
  await page.waitForFunction(() => ride.fountains === 20, null, { timeout: 30000 });
  assert.ok(asked.has('/src/fountains.ts'));
  const wet = await page.evaluate((k) => {
    const { wet } = ride.tiles.get(k);
    return [wet[6 * 32 + 8], wet[2 * 32 + 8]]; // in the pond, and south of it
  }, HERE);
  assert.deepEqual(wet, [1, 0], 'its pond is water, and the row of jets is not taken for a shore');
  await page.evaluate(async () => (await import('/src/sources.ts')).turn('water', false));
  await page.waitForFunction(() => ride.fountains === 0, null, { timeout: 30000 });
  assert.deepEqual(errors, []);
});
