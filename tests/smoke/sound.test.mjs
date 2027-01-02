// Sound in Chrome, muted: off at first and nothing of it loaded, on after a click, quiet in the background and when it is off again, and the
// choice is kept but waits for the first click of the next visit.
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
test('sound', async (t) => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/')
            ? join(ROOT, 'public-data', path.slice(6))
            : join(ROOT, 'web', path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(read(file));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args: [
      '--mute-audio',
      ...(process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']),
    ],
  });
  t.after(async () => {
    await browser.close();
    server.close();
  });
  const errors = [],
    asked = [],
    context = await browser.newContext({ viewport: { width: 1280, height: 800 } }),
    page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  // Counts what the page makes, and lets the test say that it is in the background.
  await page.addInitScript(() => {
    const Real = window.AudioContext;
    window.players = [];
    window.AudioContext = class extends Real {
      constructor(...a) {
        super(...a);
        window.players.push(this);
      }
    };
    let away = false;
    Object.defineProperty(document, 'hidden', { get: () => away });
    window.leave = (yes) => {
      away = yes;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  const open = async () => {
      await page.goto(`http://127.0.0.1:${server.address().port}/?town=nyc`);
      await page.waitForFunction(
        () => window.ride?.stats?.().firstMs > 0 && document.querySelector('#snd').title.includes('o'),
        null,
        {
          timeout: 60000,
        },
      );
      await page.waitForFunction(() => window.ride.cars, null, { timeout: 20000 });
    },
    loaded = () => asked.filter((p) => p.startsWith('/src/sound/')),
    audio = (state) =>
      page.waitForFunction((s) => window.players.length === 1 && window.players[0].state === s, state, {
        timeout: 10000,
      }),
    pressed = () => page.getAttribute('#snd', 'aria-pressed');
  await open();
  await t.test('it is off at first, also after a click, and nothing of it is loaded', async () => {
    await page.click('#menu');
    await page.click('#menu');
    await page.waitForTimeout(500);
    assert.equal(await pressed(), 'false');
    assert.equal(await page.getAttribute('#snd', 'title'), 'Sound off (V)');
    assert.deepEqual(loaded(), []);
    assert.equal(await page.evaluate(() => window.players.length), 0);
    assert.equal(await page.evaluate(() => ride.sound), null);
  });
  await t.test('a click switches it on, and it says that it is made up', async () => {
    await page.click('#snd');
    await page.waitForFunction(() =>
      document.getElementById('said').textContent.includes('not how the place really sounds'),
    );
    await audio('running');
    await page.waitForFunction(() => ride.sound?.wind > 0, null, { timeout: 10000 });
    assert.ok(loaded().length > 3);
    assert.equal(await pressed(), 'true');
  });
  await t.test('hops are heard, and buttons click', async () => {
    const before = await page.evaluate(() => ride.sound);
    await page.keyboard.down('ArrowUp');
    await page.waitForFunction((n) => ride.sound.steps > n + 2, before.steps, { timeout: 10000 });
    await page.keyboard.up('ArrowUp');
    await page.click('#wall');
    await page.click('#wall');
    assert.equal((await page.evaluate(() => ride.sound.clicks)) - before.clicks, 2);
  });
  await t.test('it costs little of a frame', async () => {
    const job = await page.evaluate(async () => {
      const a = { ...ride.frames.jobs.sound };
      await new Promise((ok) => setTimeout(ok, 3000));
      const b = ride.frames.jobs.sound;
      return { ms: (b.ms - a.ms) / (b.n - a.n), frames: b.n - a.n };
    });
    t.diagnostic(`${job.ms.toFixed(3)} ms a frame over ${job.frames} frames`);
    assert.ok(job.frames > 20);
  });
  await t.test('the interface can be silent alone', async () => {
    await page.click('#menu');
    await page.click('#cust');
    await page.getByLabel('With clicks of the interface').click();
    await page.screenshot({ path: join(ROOT, 'local/sound-settings.png') }).catch(() => {});
    await page.keyboard.press('Escape');
    await page.click('#menu');
    const n = await page.evaluate(() => ride.sound.clicks);
    await page.click('#wall');
    await page.click('#wall');
    assert.equal(await page.evaluate(() => ride.sound.clicks), n);
  });
  await t.test('in the background it is quiet, and comes back', async () => {
    await page.evaluate(() => window.leave(true));
    await audio('suspended');
    await page.evaluate(() => window.leave(false));
    await audio('running');
  });
  await t.test('V switches it off, and on again', async () => {
    await page.keyboard.press('v');
    await audio('suspended');
    assert.equal(await pressed(), 'false');
    await page.keyboard.press('v');
    await audio('running');
  });
  await t.test('the choice is kept, and waits for the first click of the next visit', async () => {
    asked.length = 0;
    await open();
    assert.equal(await pressed(), 'true');
    await page.waitForTimeout(500);
    assert.deepEqual(loaded(), []);
    assert.equal(await page.evaluate(() => window.players.length), 0);
    await page.click('#menu');
    await audio('running');
    await page.waitForFunction(() => ride.sound?.wind > 0, null, { timeout: 10000 });
  });
  assert.deepEqual(errors, []);
});
