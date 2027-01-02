// Real keys and fingers in Chrome: the bunny gets going at once, also with a jump, a short press counts, and nothing sticks. All of it
// counts the time in the game and not the clock, because a slow machine has few frames.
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
test('the controls', async (t) => {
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
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  t.after(async () => {
    await browser.close();
    server.close();
  });
  const errors = [];
  const visit = async (options) => {
    const page = await browser.newPage(options);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/?town=nyc`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0 && document.querySelector('#pull'), null, {
      timeout: 60000,
    });
    await page.evaluate(async () => {
      const { setConfig } = await import('/src/config.ts'),
        home = { x: ride.me.x, y: ride.me.y, a: ride.me.a };
      // Every frame since the last key or finger that went down: the time in the game, and how the rider moves.
      let last = performance.now();
      window.log = [];
      window.played = 0;
      window.fresh = (float) => {
        setConfig({ float, walls: false }); // nothing in the way
        Object.assign(ride.me, { ...home, v: 0, vz: 0, z: 0, h: null, held: false });
        window.log = [];
        window.first = null;
      };
      for (const n of ['keydown', 'pointerdown']) addEventListener(n, () => (window.first ??= window.played), true);
      requestAnimationFrame(function look(now) {
        window.played += Math.min(0.05, Math.max(0, now - last) / 1000);
        last = now;
        if (window.first !== null)
          window.log.push({ t: window.played - window.first, v: ride.me.v, z: ride.me.z, a: ride.me.a });
        requestAnimationFrame(look);
      });
    });
    return page;
  };
  const play = async (page, seconds) => {
      const end = (await page.evaluate(() => window.played)) + seconds;
      await page.waitForFunction((end) => window.played >= end, end, { timeout: 60000 });
    },
    logged = async (page, seconds) => {
      await page.waitForFunction((s) => window.log.at(-1)?.t >= s, seconds, { timeout: 60000 });
      return page.evaluate(() => window.log);
    },
    when = (log, speed) => log.find((f) => f.v >= speed)?.t ?? Infinity,
    page = await visit({ viewport: { width: 1000, height: 640 } });
  for (const float of [false, true])
    await t.test(`the bunny gets going at once, gravity ${float ? 'off' : 'on'}`, async (t) => {
      for (const order of [['w'], [' ', 'w'], ['w', ' ']]) {
        await page.evaluate((float) => window.fresh(float), float);
        for (const k of order) await page.keyboard.down(k);
        const log = await logged(page, 0.8);
        for (const k of order) await page.keyboard.up(k);
        const name = order.map((k) => (k === ' ' ? 'Space' : k)).join(' then ');
        t.diagnostic(`${name}: 10 mph ${when(log, 4.5).toFixed(3)} s, half speed ${when(log, 22.5).toFixed(3)} s`);
        assert.ok(when(log, 22.5) < 0.22, `${name}: half of its speed only after ${when(log, 22.5)} s`);
        if (order.length > 1) assert.ok(Math.max(...log.map((f) => f.z)) > 2, `${name}: no jump`);
        if (order.length > 1 && !float) {
          const v = log.find((f) => f.t >= 0.5).v;
          assert.ok(v > 60, `${name}: the go of the hop comes late, ${v} m/s after half a second`);
        }
      }
    });
  await t.test('a key let go while typing does not stick', async () => {
    await page.evaluate(() => window.fresh(false));
    await page.keyboard.down('w');
    await play(page, 0.2);
    await page.keyboard.press('/');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'q');
    await page.keyboard.up('w');
    assert.equal(await page.evaluate(() => ride.keys.f), false);
    await page.evaluate(() => {
      document.activeElement.value = '';
      document.activeElement.blur();
    });
  });
  await t.test('nor Space, let go on a button of a panel', async () => {
    await page.click('#filt');
    await page.waitForSelector('aside:not([hidden]) .x');
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.down(' ');
    assert.equal(await page.evaluate(() => ride.keys.u), true);
    await page.evaluate(() => document.querySelector('aside:not([hidden]) .x').focus());
    await page.keyboard.up(' ');
    assert.equal(await page.evaluate(() => ride.keys.u), false);
    await page.keyboard.press('Escape');
  });
  await t.test('W and the arrow: one let go, the other still rides', async () => {
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.down('w');
    await page.keyboard.down('ArrowUp');
    await page.keyboard.up('ArrowUp');
    assert.equal(await page.evaluate(() => ride.keys.f), true);
    await page.keyboard.up('w');
    assert.equal(await page.evaluate(() => ride.keys.f), false);
  });
  await t.test('a ride can be picked with Shift held', async () => {
    const on = () => page.textContent('#ride [aria-checked=true]');
    await page.keyboard.down('Shift');
    await page.keyboard.press('Digit1');
    assert.match(await on(), /^Run/);
    await page.keyboard.press('Digit7');
    await page.keyboard.up('Shift');
    assert.match(await on(), /^Bunny/);
  });
  await t.test('the right button opens no menu, which would keep the ride going', async () => {
    await page.evaluate(() => {
      window.menu = null;
      addEventListener('contextmenu', (e) => (window.menu = e.defaultPrevented));
    });
    await page.mouse.click(500, 200, { button: 'right' });
    assert.equal(await page.evaluate(() => window.menu), true);
  });
  await t.test('on a phone: one finger rides and steers while another holds Up, and both end', async () => {
    const phone = await visit({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }),
      cdp = await phone.context().newCDPSession(phone),
      touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await phone.evaluate(() => window.fresh(false));
    const box = await phone.locator('#up').boundingBox(),
      up = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 2 },
      at = (x) => ({ x, y: 330, id: 1 });
    await touch('touchStart', at(150));
    await touch('touchMove', at(190));
    await touch('touchStart', at(190), up);
    await play(phone, 0.4);
    const now = await phone.evaluate(() => ({ ...ride.me, up: ride.keys.u, turned: ride.me.a - window.log[0].a }));
    assert.ok(now.up && now.z > 1 && now.v > 20 && now.turned > 0.05, JSON.stringify(now));
    await touch('touchEnd');
    assert.equal(await phone.evaluate(() => ride.keys.u), false);
    await play(phone, 0.1);
    const v = await phone.evaluate(() => ride.me.v);
    await play(phone, 0.3);
    assert.ok((await phone.evaluate(() => ride.me.v)) < v, 'it slows down');
    await phone.close();
  });
  assert.deepEqual(errors, []);
});
