// Words that have to fit: the hint in the search box ends after a whole word at every width, and no choice in the Customize window is cut off.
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
  },
  WIDTHS = [320, 360, 390, 430, 560, 700, 701, 760, 820, 900, 960, 1040, 1090, 1091, 1140, 1200, 1280, 1440, 1920],
  ENDS = ['', 'Where to?', 'Where to? Address', 'Where to? Address, place', 'Where to? Address, place, ZIP'];
const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file = path.startsWith('/data/')
        ? join(ROOT, 'public-data', path.slice(6))
        : join(ROOT, 'web', path === '/' ? 'index.html' : path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(read(file));
  }),
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
await new Promise((done) => server.listen(0, '127.0.0.1', done));
test.after(async () => {
  await browser.close();
  server.close();
});
async function visit(theme = 'terminal') {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript((t) => {
    localStorage.setItem('city-ride-ui', JSON.stringify({ theme: t }));
  }, theme);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  return page;
}
// What of the hint is in sight, by its words, and whether the last one is whole.
const hint = (page) =>
  page.evaluate(() => {
    const box = document.getElementById('hint').getBoundingClientRect(),
      input = document.getElementById('q').getBoundingClientRect(),
      seen = [...document.querySelectorAll('#hint i')].filter((i) => i.getBoundingClientRect().top < box.bottom - 1);
    return {
      text: seen.map((i) => i.textContent).join(''),
      whole: seen.every((i) => i.getBoundingClientRect().right <= Math.min(box.right, input.right) + 0.5),
      level: Math.abs((box.top + box.bottom) / 2 - (input.top + input.bottom) / 2),
    };
  });
for (const theme of ['terminal', 'simple'])
  test(`the hint in the search box ends after a whole word, ${theme}`, async () => {
    const page = await visit(theme),
      found = new Set();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const h = await hint(page);
      assert.ok(ENDS.includes(h.text), `${width}: "${h.text}"`);
      assert.ok(h.text || width < 360, `${width}: nothing`);
      assert.ok(h.whole, `${width}: "${h.text}" is cut off`);
      assert.ok(h.level < 1.5, `${width}: ${h.level} px off the middle`);
      found.add(h.text);
    }
    assert.ok(found.has(ENDS[4]), 'all of it where there is room');
    await page.fill('#q', 'Broadway');
    assert.equal(await page.isVisible('#hint'), false, 'gone once something is typed');
    await page.fill('#q', '');
    assert.equal(await page.isVisible('#hint'), true);
    await page.close();
  });
test('every choice in the Customize window can be read whole', async () => {
  const page = await visit();
  await page.evaluate(() => document.getElementById('cust').click());
  await page.waitForSelector('#custom[open] select');
  for (const size of ['0.9', '1', '1.4'])
    for (const width of [390, 700, 960, 1100, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate((v) => {
        const s = [...document.querySelectorAll('#custom label')].find((l) => l.textContent.startsWith('Text size'));
        const box = s.querySelector('select');
        box.value = v;
        box.dispatchEvent(new Event('change'));
      }, size);
      const cut = await page.evaluate(() => {
        const g = document.createElement('canvas').getContext('2d');
        return [...document.querySelectorAll('#custom select')].flatMap((s) => {
          const c = getComputedStyle(s),
            room = s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight);
          g.font = c.font;
          return [...s.options]
            .filter((o) => g.measureText(o.text).width > room + 1)
            .map((o) => `${s.parentElement.firstChild.textContent}: ${o.text}`);
        });
      });
      assert.deepEqual(cut, [], `${width} px wide, text size ${size}`);
    }
  await page.close();
});
