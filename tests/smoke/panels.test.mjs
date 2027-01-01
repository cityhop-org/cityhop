// Every window that is fetched on its first click must open, in New York and in a county. When one breaks, the game only says "reload".
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, statSync } from 'node:fs';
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
const PLACES = { 'New York': '', 'San Diego County': '?town=06073&near=32.9935,-117.2600' };
// The button, and something that is only there once its window works.
const WINDOWS = {
  lay: '#layered input[type=checkbox]',
  filt: '#filter:not([hidden])',
  saves: '#saved:not([hidden]) .empty',
  cover: '#covers .sources input',
};
test('every window opens on the first click', async (t) => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/us/')
            ? join(ROOT, 'tests/fixtures/counties', path.slice(9))
            : path.startsWith('/data/')
              ? join(ROOT, 'public-data', path.slice(6))
              : join(ROOT, 'web', path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    const all = read(file),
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
  for (const [name, query] of Object.entries(PLACES))
    for (const [button, inside] of Object.entries(WINDOWS)) {
      const page = await browser.newPage({ viewport: { width: 1100, height: 800 } }),
        errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
      });
      await page.goto(`http://127.0.0.1:${server.address().port}/${query}`);
      await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
      await page.evaluate((id) => document.getElementById(id).click(), button);
      const opened = await page.waitForSelector(inside, { timeout: 8000 }).then(
        () => true,
        () => false,
      );
      assert.ok(opened, `${name}: #${button} did not open. ${errors.join(' | ')}`);
      // It stays open while riding, also after a click on a switch in it.
      if (button !== 'cover') {
        const panel = { lay: '#layered', filt: '#filter', saves: '#saved' }[button],
          choice = page.locator(`${panel} label:has(input[type=checkbox]):visible`).first();
        if (await choice.count()) await choice.click();
        const was = await page.evaluate(() => ride.me.dist);
        await page.keyboard.down('w');
        const rode = await page
          .waitForFunction((d) => ride.me.dist > d + 1, was, { timeout: 8000 })
          .then(
            () => true,
            () => false,
          );
        await page.keyboard.up('w');
        assert.ok(rode, `${name}: W does not ride while #${button} is open`);
        assert.ok(await page.isVisible(inside), `${name}: riding closed #${button}`);
      }
      assert.deepEqual(errors, [], `${name}: #${button}`);
      await page.close();
    }
});
