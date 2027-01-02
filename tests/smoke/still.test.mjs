// Nothing on the screen may jump while the game loads. Chrome counts what moves that was there already: 0 is still, 0.1 is what it calls good.
// New York, a county and a phone, and with choices that someone made before.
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
  },
  MOST = 0.002; // a number that gets wider beside its unit is less than this
const VISITS = {
  'New York': { size: [1280, 800] },
  'a low window': { size: [1280, 700] },
  'a county, large': { size: [1440, 1100], query: '?town=08031&spot=39.758500,-105.050000,270' },
  'a phone': { size: [390, 844] },
  'small panels and another look': {
    size: [1280, 800],
    ui: { v: 3, theme: 'simple', hud: 'compact', bigMap: false, compass: false },
  },
  'no map and no prices': { size: [1280, 800], ui: { v: 3, minimap: false, prices: false, position: false } },
};
test('the panels stand still while the game loads', async (t) => {
  // Each answer a little later, so that every step is painted.
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/us/')
            ? join(ROOT, 'tests/fixtures/lines', path.slice(9))
            : path.startsWith('/data/')
              ? join(ROOT, 'public-data', path.slice(6))
              : join(ROOT, 'web', path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    if (path === '/') {
      // In two pieces, cut after the panels, as a slow line or a busy machine does it. The first piece must not show panels of the wrong size.
      const html = readFileSync(file, 'utf8'),
        cut = html.indexOf('<script>still()');
      assert.ok(cut > 0);
      res.writeHead(200, { 'content-type': 'text/html' }).write(html.slice(0, cut));
      setTimeout(() => res.end(html.slice(cut)), 300);
      return;
    }
    setTimeout(() => {
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(read(file));
    }, 20);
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
  for (const [name, { size, query = '', ui }] of Object.entries(VISITS)) {
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
    await page.addInitScript((ui) => {
      if (ui) localStorage.setItem('city-ride-ui', JSON.stringify(ui));
      window.moved = [];
      const named = (n) => (n?.nodeType === 1 ? n : n?.parentElement)?.closest('[id]')?.id ?? 'something',
        box = (r) => [r.x, r.y, r.width, r.height].map(Math.round).join(',');
      new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          window.moved.push({
            much: e.value,
            what: e.sources.map((s) => `#${named(s.node)} ${box(s.previousRect)} > ${box(s.currentRect)}`).join('; '),
          });
      }).observe({ type: 'layout-shift', buffered: true });
    }, ui);
    await page.goto(`http://127.0.0.1:${server.address().port}/${query}`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0 && window.ride.cars, null, { timeout: 60000 });
    await page.waitForTimeout(3000);
    const moved = await page.evaluate(() => window.moved),
      sum = moved.reduce((all, m) => all + m.much, 0);
    assert.ok(
      sum < MOST,
      `${name}: ${sum.toFixed(4)}\n${moved.map((m) => `${m.much.toFixed(4)} ${m.what}`).join('\n')}`,
    );
    t.diagnostic(`${name}: ${sum.toFixed(5)}`);
    await page.close();
  }
});
