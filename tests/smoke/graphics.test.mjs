// The graphics setting in Chrome: Normal fetches nothing of the higher ones, High and Ultra draw without a complaint from the graphics chip,
// going back leaves the picture as it was and nothing on the chip, and the choice is kept for the next visit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { countGpu } from '../../tools/gpu-count.mjs';
import { read } from '../../tools/ts.mjs';
const ROOT = join(import.meta.dirname, '../..'),
  TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.ts': 'text/javascript',
    '.svg': 'image/svg+xml',
    '.css': 'text/css',
  };
// How many pixels of two pictures are clearly another colour, in percent.
const differ = (page, a, b) =>
  page.evaluate(
    async (both) => {
      const [p, q] = await Promise.all(
        both.map(async (s) => {
          const i = new Image();
          i.src = 'data:image/png;base64,' + s;
          await i.decode();
          const c = new OffscreenCanvas(i.width, i.height).getContext('2d');
          c.drawImage(i, 0, 0);
          return c.getImageData(0, 0, i.width, i.height).data;
        }),
      );
      let n = 0;
      for (let i = 0; i < p.length; i += 4)
        if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 24) n++;
      return (n / p.length) * 400;
    },
    [a.toString('base64'), b.toString('base64')],
  );
// Until nothing has been added for a second and a half.
const settle = (page) =>
  page.waitForFunction(
    () => {
      const s = ride.stats(),
        key = [s.shapes, s.pictures, s.files, ride.tiles.size].join(),
        w = (window.still ??= {});
      if (w.key !== key || !ride.planted || ![...ride.tiles.values()].every((t) => t.g && !t.stale))
        Object.assign(w, { key, at: performance.now() });
      return performance.now() - w.at > 1500;
    },
    null,
    { timeout: 60000, polling: 100 },
  );
const picture = async (page) => {
  await page.evaluate(() => document.body.classList.add('bare'));
  const p = await page.screenshot({ type: 'png', animations: 'disabled' });
  await page.evaluate(() => document.body.classList.remove('bare'));
  return p;
};
const pick = async (page, name) => {
  await page.click('#menu');
  await page.click('#cust');
  await page.check(`#custom .grade:has-text("${name}") input`);
  await page.click('#custom header button');
  await page.click('#menu');
  await page.waitForFunction((on) => ride.picture.ready() === on, name !== 'Normal', { timeout: 30000 });
  await settle(page);
};
test('graphics up and down again', async (t) => {
  const asked = [],
    server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname,
        file =
          path === '/'
            ? join(ROOT, 'web/index.html')
            : path.startsWith('/data/')
              ? join(ROOT, 'public-data', path.slice(6))
              : join(ROOT, 'web', path);
      asked.push(path);
      if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(read(file));
    });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({
      channel: CHANNEL,
      headless: true,
      args:
        process.platform === 'darwin'
          ? ['--use-angle=metal']
          : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    }),
    page = await browser.newPage({ viewport: { width: 960, height: 600 } }),
    wrong = [];
  t.after(async () => {
    await browser.close();
    server.close();
  });
  page.on('pageerror', (e) => wrong.push(e.message));
  page.on('console', (m) => {
    if (/THREE|WebGL|GL_|graphics/i.test(m.text())) wrong.push(m.text().slice(0, 600));
  });
  await page.addInitScript(countGpu);
  await page.addInitScript(() => {
    // The clock of the scene stands still, so two pictures of the same are the same.
    const ask = requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => ask(() => f(1e9));
    Math.random = () => 0.5;
    if (!localStorage.getItem('city-ride-ui'))
      localStorage.setItem('city-ride-ui', JSON.stringify({ v: 6, traffic: false, pedestrians: false }));
  });
  const open = async () => {
      await page.goto(`http://127.0.0.1:${server.address().port}/?town=nyc&spot=40.740929,-73.988288,118`);
      await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
      await settle(page);
    },
    fine = () => asked.filter((p) => p.includes('/fine/')).length,
    chip = () =>
      page.evaluate(() => ({ bytes: window.gpu.bytes, textures: window.gpu.textures, sizes: window.gpu.sizes }));
  await open();
  // The signs and lights of the street come last, with a picture of their own.
  await page.waitForFunction(() => document.getElementById('credit').textContent.includes('Street lights'));
  await settle(page);
  assert.equal(fine(), 0, 'Normal fetches nothing of it');
  const extra = () => asked.filter((p) => p.includes('/fine/extra/')).length;
  // Shadows and reflections also look at what is behind the rider and above, which then goes to the chip. So everything has been in sight first.
  for (let i = 1; i <= 8; i++) {
    await page.evaluate((a) => (ride.me.a += a), Math.PI / 4);
    await page.waitForTimeout(200);
  }
  await settle(page);
  const before = await picture(page),
    first = await chip();
  await pick(page, 'High');
  assert.equal(extra(), 0, 'and High nothing of Max');
  await pick(page, 'Normal');
  const had = await chip();
  // At most the signs of the garden, which nobody had looked at yet: a picture of 512 by 512.
  assert.ok(had.bytes - first.bytes < 2.5e6, `${first.bytes} bytes on the chip became ${had.bytes}`);
  for (const name of ['High', 'Ultra', 'Max', 'High']) {
    await pick(page, name);
    const now = await picture(page);
    assert.ok((await differ(page, before, now)) > 20, `${name} looks different`);
    assert.ok((await chip()).bytes > had.bytes + 40e6, 'it has shadow maps');
  }
  assert.ok(fine() > 0);
  assert.deepEqual(wrong, [], 'no shader fails');
  await pick(page, 'Normal');
  const after = await chip();
  assert.deepEqual(after.sizes, had.sizes, 'no picture stays on the chip');
  assert.ok(Math.abs(after.bytes - had.bytes) < 1e6, `${had.bytes} bytes on the chip became ${after.bytes}`);
  assert.ok((await differ(page, before, await picture(page))) < 0.1, 'and it looks as it did');
  await pick(page, 'High');
  await open();
  await page.waitForFunction(() => ride.picture.ready(), null, { timeout: 30000 });
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('city-ride-ui')).graphics === 'high'));
  // A picture: everything stands still, it can be saved, and then High goes on.
  const still = () => page.evaluate(() => [ride.me.x, ride.me.y, ride.me.a].join());
  await page.click('#menu');
  await page.click('#shoot');
  const from = await still();
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => ride.picture.taken() === 1, null, { timeout: 60000 });
  assert.equal(await still(), from);
  await page.keyboard.up('ArrowUp');
  const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#shot button:has-text("Save")')]);
  assert.equal(saved.suggestedFilename(), 'cityhop-new-york-manhattan.png');
  assert.ok(statSync(await saved.path()).size > 100e3);
  await page.click('#shot button:has-text("Back")');
  await page.waitForFunction(() => ride.picture.ready() && !ride.picture.posing(), null, { timeout: 30000 });
  assert.ok(!(await page.evaluate(() => document.body.classList.contains('bare'))));
  // The X-ray view shows plain colours with a meaning, without shadows on them.
  await page.evaluate(() => ride.picture.hide(true));
  assert.equal(await page.evaluate(() => ride.picture.ready()), false);
  await page.evaluate(() => ride.picture.hide(false));
  await page.waitForFunction(() => ride.picture.ready(), null, { timeout: 30000 });
  assert.deepEqual(wrong, []);
});
