// Gravity and walls in New York: the bunny stops at a wall, goes through with walls off, and is put on the street when they are on again. F and
// the buttons say what they did. And the card of a home folds up far away, with a way back.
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
test('gravity, walls, and the card of a home far away', async (t) => {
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
  const errors = [],
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/?town=nyc`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0 && document.querySelector('#pull'), null, {
    timeout: 60000,
  });
  const said = (text) =>
      page.waitForFunction((s) => document.getElementById('said').textContent.includes(s), text, { timeout: 10000 }),
    pressed = (name) => page.getAttribute(`#pull [aria-label="${name}"]`, 'aria-pressed'),
    full = () => page.evaluate(() => document.getElementById('hud').offsetHeight);
  // Which building the rider is in, if any. The real code says so, and it is not the code that is tested here.
  await page.evaluate(async () => {
    const { around } = await import('/src/walls.ts'),
      { inside } = await import('/src/buildings/footprint.ts');
    window.within = () => {
      const { x, y, h, z } = ride.me;
      return around(ride.tiles, x, y, x, y).some((b) => b.top > (h ?? 0) + z + 2 && inside(b.P, x, y));
    };
    // The time in the game: a slow machine has few frames, and each counts for 0.05 seconds at most.
    window.played = 0;
    let last = performance.now();
    requestAnimationFrame(function count(now) {
      window.played += Math.min(0.05, Math.max(0, now - last) / 1000);
      last = now;
      requestAnimationFrame(count);
    });
  });
  const play = async (seconds) => {
    const end = (await page.evaluate(() => window.played)) + seconds;
    await page.waitForFunction((end) => window.played >= end, end, { timeout: 60000 });
  };
  await t.test('the bunny stops at a wall', async () => {
    // A tall building with nothing between it and the street in front of it.
    const found = await page.evaluate(async () => {
      const { around } = await import('/src/walls.ts'),
        { inside } = await import('/src/buildings/footprint.ts'),
        { onStreet } = await import('/src/nearby.ts'),
        { x, y, h } = ride.me;
      for (const b of around(ride.tiles, x - 150, y - 150, x + 150, y + 150)) {
        const mid = [(b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2],
          s = b.top > h + 30 && inside(b.P, ...mid) && onStreet(...mid, 60);
        if (!s) continue;
        const on = (d) => [s[0] + Math.sin(s[2]) * d, s[1] + Math.cos(s[2]) * d],
          first = [...Array(60).keys()].find((d) =>
            around(ride.tiles, ...on(d), ...on(d)).some((q) => inside(q.P, ...on(d))),
          );
        if (!(first > 6) || !inside(b.P, ...on(first + 4))) continue;
        Object.assign(ride.me, { x: s[0], y: s[1], a: s[2], v: 0, vz: 0, z: 0, h: null, held: false });
        window.from = [s[0], s[1], first];
        return true;
      }
      return false;
    });
    assert.ok(found, 'no building to ride into');
    // Looked at in every frame: someone fast is out on the other side before the time is up.
    await page.evaluate(() => {
      window.entered = false;
      const look = () => {
        window.entered ||= window.within();
        if (!window.enough) requestAnimationFrame(look);
      };
      look();
    });
    await page.keyboard.down('ArrowUp');
    await play(2);
    const r = await page.evaluate(() => ({
      in: window.entered,
      far: Math.hypot(ride.me.x - window.from[0], ride.me.y - window.from[1]),
      wall: window.from[2],
    }));
    await page.evaluate(() => (window.enough = true));
    assert.ok(!r.in, 'it was inside');
    assert.ok(r.far > r.wall - 4, `it only came ${r.far} m of ${r.wall}`);
  });
  await t.test('with walls off it goes through', async () => {
    await page.keyboard.press('r');
    await said('Walls off');
    await page.waitForFunction(() => window.within(), null, { timeout: 10000 });
    await page.keyboard.up('ArrowUp');
    await page.evaluate(() => Object.assign(ride.me, { v: 0 }));
    assert.equal(await pressed('Walls'), 'false');
  });
  await t.test('and is put on the street when they are on again', async () => {
    await page.evaluate(async () => {
      // Well inside, wherever it got to.
      const { around } = await import('/src/walls.ts');
      if (!window.within()) {
        const [b] = around(ride.tiles, ride.me.x - 20, ride.me.y - 20, ride.me.x + 20, ride.me.y + 20);
        Object.assign(ride.me, { x: (b.box[0] + b.box[2]) / 2, y: (b.box[1] + b.box[3]) / 2 });
      }
    });
    assert.ok(await page.evaluate(() => window.within()));
    await page.click('#pull [aria-label="Walls"]');
    await said('you are beside it');
    assert.equal(await page.evaluate(() => window.within()), false);
    const d = await page.evaluate(() => ride.me.dist);
    await page.keyboard.down('ArrowUp');
    await page.waitForFunction((d) => ride.me.dist > d + 2, d, { timeout: 5000 }); // not stuck
    await page.keyboard.up('ArrowUp');
  });
  await t.test('gravity goes and comes back, and says so', async () => {
    assert.equal(await pressed('Gravity'), 'true');
    await page.keyboard.press('f');
    await said('Gravity off');
    await page.keyboard.down(' ');
    await page.waitForFunction(() => ride.me.z > 15, null, { timeout: 10000 });
    await page.keyboard.up(' ');
    // It slows down by itself, and with few pictures a second that takes longer. Wait for that, and then see that it stays.
    await page.waitForFunction(() => Math.abs(ride.me.vz) < 0.1, null, { timeout: 15000 });
    const z = await page.evaluate(() => ride.me.z);
    await play(0.5);
    assert.ok(Math.abs((await page.evaluate(() => ride.me.z)) - z) < 1, 'it stays up there');
    await page.click('#pull [aria-label="Gravity"]');
    await said('Gravity on');
    await page.waitForFunction((z) => ride.me.z < z - 5, z, { timeout: 10000 });
    await page.keyboard.press('1');
    await page.keyboard.press('f');
    await said('This ride needs the ground');
    await page.keyboard.press('7');
  });
  let home = [0, 0];
  const before = await full();
  // To a street about 3 km from a spot.
  const leave = (spot) =>
    page.evaluate(async ([x, y]) => {
      const { index } = await import('/src/world.ts'),
        off = (s) => Math.abs(Math.hypot(s[0] - x, s[1] - y) - 3000),
        [s] = Object.values(index().streets).sort((a, b) => off(a) - off(b));
      Object.assign(ride.me, { x: s[0], y: s[1], v: 0, vz: 0, z: 0, h: null });
    }, spot);
  await t.test('far from its home the card is one line, and the readout is whole again', async () => {
    await page.evaluate(() => Object.assign(ride.me, { v: 0 }));
    await page.keyboard.press('n');
    await page.waitForSelector('#home:not([hidden]) .quick li', { timeout: 10000 });
    assert.ok((await full()) < before);
    const title = await page.textContent('#homet');
    home = await page.evaluate(async () => (await ride.homes()).shown().at);
    await leave(home);
    await page.waitForSelector('#homefar:not([hidden])', { timeout: 10000 });
    assert.ok(!(await page.isVisible('#home')));
    const line = await page.textContent('#homefar');
    assert.ok(line.startsWith(title.replace('On or near', 'Near')), line);
    assert.match(line, /(1\.[6-9]|2\.\d) miGo back/);
    assert.equal(await full(), before);
  });
  await t.test('the way back leads to the street in front of it, with the card open', async () => {
    await page.click('#homefar .back');
    await page.waitForSelector('#home:not([hidden])', { timeout: 10000 });
    const d = await page.evaluate(([x, y]) => Math.hypot(ride.me.x - x, ride.me.y - y), home);
    assert.ok(d < 250, `${d} m from it`);
    assert.ok(!(await page.isVisible('#homefar')));
  });
  await t.test('it folds too when the jump comes before the next picture', async () => {
    await page.evaluate(async () => {
      const { index } = await import('/src/world.ts'),
        homes = await ride.homes();
      homes.close();
      homes.nearest();
      const [x, y] = homes.shown().at,
        off = (s) => Math.abs(Math.hypot(s[0] - x, s[1] - y) - 3000),
        [s] = Object.values(index().streets).sort((a, b) => off(a) - off(b));
      Object.assign(ride.me, { x: s[0], y: s[1], v: 0, vz: 0, z: 0, h: null });
    });
    await page.waitForSelector('#homefar:not([hidden])', { timeout: 20000 }); // or the card stayed as it was
    await page.click('#homefar .back');
    await page.waitForSelector('#home:not([hidden])', { timeout: 10000 });
  });
  await t.test('a click on the line opens the card right there, and Escape ends both', async () => {
    await leave(home);
    await page.click('#homefar .what');
    await page.waitForSelector('#home:not([hidden])', { timeout: 10000 });
    await play(0.3); // and it does not fold again
    assert.ok(await page.isVisible('#home'));
    assert.ok(!(await page.isVisible('#homefar')));
    await page.keyboard.press('Escape');
    await play(0.3);
    assert.ok(!(await page.isVisible('#home')) && !(await page.isVisible('#homefar')));
  });
  assert.deepEqual(errors, []);
});
