// A slow network: the squares around the first ones do not come until the test lets them. The land has to go on all the same, one rides over
// it, and nobody is thrown about when the real squares take its place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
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
// New York with squares on all sides, so that nowhere near is the end of the map. Those that are made up never come.
const list = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'public-data/nyc/index.json.gz')))),
  real = new Set(list.tiles);
for (let i = -20; i <= 20; i++)
  for (let j = -20; j <= 20; j++) if (!real.has(`${i}_${j}`)) list.tiles.push(`${i}_${j}`);
const index = gzipSync(JSON.stringify(list));
test('land is there before its squares are, and one rides over it', async (t) => {
  let hold = true,
    broken = false;
  const held = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : join(ROOT, path.startsWith('/data/') ? `public-data/${path.slice(6)}` : `web${path}`);
    if (path.endsWith('nyc/index.json.gz')) return res.writeHead(200).end(index);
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
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Held back here and not by the server: a browser has six lines to it, and the rest of the page needs them too.
  await page.route(/nyc\/-?\d+_-?\d+\.(json\.gz|webp)$/, async (route) => {
    const [, i, j] = /(-?\d+)_(-?\d+)\./.exec(route.request().url()).map(Number);
    if (broken) return route.fulfill({ status: 503 });
    // The start is where these four meet.
    if (hold && !([-1, 0].includes(i) && [-2, -1].includes(j))) await new Promise((go) => held.push(go));
    return route.continue();
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 40000 });
  const bare = () =>
      page.evaluate(() => {
        let n = 0;
        for (let x = -900; x <= 900; x += 100)
          for (let y = -900; y <= 900; y += 100) if (!ride.ground(ride.me.x + x, ride.me.y + y)) n++;
        return n;
      }),
    solid = async (what) => {
      let n = -1;
      for (let k = 0; k < 50 && n; k++) {
        n = await bare();
        if (n) await page.waitForTimeout(200);
      }
      assert.equal(n, 0, `${what}: ${n} of 361 spots around show the sky`);
    };
  await solid('while the squares are on their way');
  const plain = await page.evaluate(
    () => [...Array(40)].filter((_, n) => ride.ground(ride.me.x, ride.me.y + n * 50) === 'plain').length,
  );
  assert.ok(plain > 8, 'most of it is not the map yet');
  // It meets the squares that stand: on both sides of an edge it is as high.
  const steps = await page.evaluate(async () => {
    const { at, plain } = await import('/src/world.ts'),
      out = [];
    for (const t of ride.tiles.values()) {
      if (!t.g) continue;
      for (let k = 1; k < 32; k++)
        for (const [x, y, ox, oy] of [
          [t.i * 512 + k * 16, t.j * 512, 0, -1],
          [t.i * 512 + k * 16, t.j * 512 + 512, 0, 1],
          [t.i * 512, t.j * 512 + k * 16, -1, 0],
          [t.i * 512 + 512, t.j * 512 + k * 16, 1, 0],
        ]) {
          const there = plain.height?.(x + ox * 0.01, y + oy * 0.01) ?? null,
            here = at(x - ox * 0.01, y - oy * 0.01);
          if (there !== null && here !== null) out.push(Math.abs(there - here));
        }
    }
    return out;
  });
  assert.ok(steps.length > 60, `${steps.length} spots along an edge`);
  assert.ok(Math.max(...steps) < 0.15, `a step of ${Math.max(...steps)} m`);
  // On the ground, out of the squares that stand, over the land.
  await page.evaluate(async () => {
    window.at = (await import('/src/world.ts')).at;
    const me = ride.me,
      log = (window.log = { stops: 0, fell: 0, deep: 0, flung: 0, was: null, go: true });
    Object.assign(me, { a: 0.5, z: 0, vz: 0 });
    const look = () => {
      if (log.go) me.v = 40;
      const { was } = log,
        high = me.h + me.z;
      if (was && log.go && Math.hypot(me.x - was.x, me.y - was.y) < 0.001) log.stops++;
      const low = window.at(me.x, me.y);
      if (was) log.fell = Math.max(log.fell, was.high - high);
      if (low !== null) log.deep = Math.max(log.deep, low - high);
      log.flung = Math.max(log.flung, me.z);
      log.was = { x: me.x, y: me.y, high };
      requestAnimationFrame(look);
    };
    look();
  });
  await page.waitForFunction(
    () => !ride.tiles.get(`${Math.floor(ride.me.x / 512)}_${Math.floor(ride.me.y / 512)}`)?.g,
    null,
    {
      timeout: 60000,
    },
  );
  const at = await page.evaluate(() => [ride.me.x, ride.me.y]);
  await page.waitForFunction(([x, y]) => Math.hypot(ride.me.x - x, ride.me.y - y) > 250, at, { timeout: 60000 });
  await solid('on the way');
  assert.equal(await page.evaluate(() => window.log.stops), 0, 'it went on');
  // Now they come, also the one under the rider, who stands there.
  await page.evaluate(() => {
    window.log.go = false;
    Object.assign(ride.me, { v: 0 });
  });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => ride.ground(ride.me.x, ride.me.y)), 'plain');
  await page.evaluate(() => Object.assign(window.log, { flung: 0, fell: 0, deep: 0 }));
  hold = false;
  for (const go of held.splice(0)) go();
  await page.waitForFunction(() => ride.ground(ride.me.x, ride.me.y) === 'square', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const end = await page.evaluate(() => ({ ...window.log, z: ride.me.z }));
  assert.ok(end.flung < 0.3 && end.z < 0.3, `thrown ${end.flung} m up`);
  // Higher ground lifts them at once, or they would be in it. To lower ground they sink softly.
  assert.ok(end.fell < 1, `${end.fell} m down in one frame`);
  assert.ok(end.deep < 0.3, `${end.deep} m in the ground`);
  // And where they never come the land stays.
  broken = true;
  await page.evaluate(() => Object.assign(ride.me, { x: 9000, y: -9000, h: null }));
  await solid('where no square comes');
  await page.waitForTimeout(9000);
  await solid('after the last try');
  const was = await page.evaluate(() => ((window.log.go = true), ride.me.dist));
  await page.waitForFunction((d) => ride.me.dist > d + 300, was, { timeout: 60000 });
  assert.deepEqual(errors, []);
});
