// Buildings in parts, in New York: the Chrysler Building gets its steps and its spire right after the start, a click and a wall are where it
// is drawn, X-ray says where it comes from, and a square that comes later has its parts from the first picture on.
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
    '.svg': 'image/svg+xml',
    '.css': 'text/css',
  },
  AT = '?town=nyc&spot=40.748800,-73.978600,33,150'; // over the street, 400 m from it, looking at it
test('the Chrysler Building has its spire', async (t) => {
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
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/${AT}`);
  // The one of more than 300 m and many parts: its square, its place in the list, and where its spire is.
  const tallest = () =>
    page.waitForFunction(
      () => {
        let best = null;
        for (const t of window.ride?.tiles.values() ?? [])
          for (const [n, { walls }] of t.parts?.of ?? [])
            for (const { top, P } of walls)
              if (walls.length > 30 && top > 300 && (!best || top > best.top))
                best = { top, n, i: t.i, j: t.j, x: P[0][0], y: P[0][1], parts: walls.length };
        return best;
      },
      null,
      { timeout: 60000 },
    );
  const spire = await (await tallest()).jsonValue();
  // 319 m, and the street lies some 15 m above the sea
  assert.ok(Math.abs(spire.top - 334) < 15, JSON.stringify(spire));

  await t.test('the block it was is gone, and nothing sinks for ever', async () => {
    const left = await page.evaluate(({ i, j, n }) => {
      const q = ride.tiles.get(`${i}_${j}`),
        it = q.items.find((it) => it.n === n);
      return it ? [...q.far.geometry.index.array.slice(it.start, it.start + it.count)].filter((v) => v).length : 0;
    }, spire);
    assert.equal(left, 0);
    await page.waitForFunction(() => ride.parts.sinking() === 0, null, { timeout: 20000 });
  });
  await t.test('a click on the spire is a click on the building', async () => {
    const met = await page.evaluate(async ({ x, y, top }) => {
      const { hit } = await import('/src/homes.ts');
      const q = hit([x - 150, y - 60, top - 20], [0.9285, 0.3714, 0]),
        beside = hit([x - 150, y - 60, top + 5], [0.9285, 0.3714, 0]);
      return [q?.n, beside?.n ?? null];
    }, spire);
    assert.deepEqual(met, [spire.n, null]);
  });
  await t.test('a square that comes later has them from its first picture on', async () => {
    const seen = await page.evaluate(async ({ i, j }) => {
      const t = ride.tiles.get(`${i}_${j}`);
      t.stale = true; // is built again, as for a switch
      await new Promise((ok) => {
        const look = () => (ride.tiles.get(`${i}_${j}`) === t ? requestAnimationFrame(look) : ok());
        look();
      });
      return { parts: !!ride.tiles.get(`${i}_${j}`).parts, sinking: ride.parts.sinking() };
    }, spire);
    assert.deepEqual(seen, { parts: true, sinking: 0 });
  });
  await t.test('switched off it is a block again, and back on it is not', async () => {
    const turn = (yes) =>
      page.evaluate(async (yes) => {
        const { turn } = await import('/src/sources.ts');
        turn('parts', yes);
        return ride.parts.count();
      }, yes);
    assert.equal(await turn(false), 0);
    assert.ok((await turn(true)) > 0);
  });
  await t.test('no name of a tower hangs in the air, and it is back with the block', async () => {
    // Boards that can be seen more than 200 m up, in the squares around: the Empire State Building has its name on two sides of the block.
    // All three counts at once, or a square that comes in between brings names of its own.
    const [before, blocks, after] = await page.evaluate(async () => {
      const { turn } = await import('/src/sources.ts');
      return [true, false, true].map((on) => {
        turn('parts', on);
        let seen = 0;
        for (const { signs } of ride.tiles.values()) {
          const p = signs?.geometry.attributes.position;
          for (let c = 0; c < (p?.count ?? 0); c += 4)
            if (p.getY(c) > 200 && Math.hypot(p.getX(c) - p.getX(c + 1), p.getZ(c) - p.getZ(c + 1)) > 0.5) seen++;
        }
        return seen;
      });
    });
    assert.equal(after, before);
    assert.ok(before < blocks, `${before} with parts, ${blocks} with blocks`);
  });
  await t.test('X-ray says that the map has it', async () => {
    const facts = await page.evaluate(async ({ x, y, top }) => {
      const { xray } = await import('/src/xray.ts');
      const { Scene } = await import('/vendor/three.module.min.js');
      const ray = { from: [x - 150, y - 60, top - 20], way: [0.9285, 0.3714, 0] },
        scene = new Scene(),
        eye = xray(scene, ride.me);
      await eye.learn();
      eye.show(true);
      for (let n = 0; n < 200 && !eye.ask(ray); n++) scene.onBeforeRender();
      const a = eye.ask(ray);
      scene.onAfterRender();
      eye.show(false);
      return a.facts.map((f) => `${f.what}: ${f.by}`);
    }, spire);
    assert.ok(
      facts.includes('Shape: OpenStreetMap') && facts.includes('Heights and roofs: OpenStreetMap'),
      facts.join(),
    );
  });
  await t.test('who asks for less motion never sees the old block sink', async () => {
    const calm = await browser.newPage({ viewport: { width: 900, height: 600 }, reducedMotion: 'reduce' });
    // The clock stands still, as in the golden pictures: a block that began to sink would stay, over the new walls.
    await calm.addInitScript(() => {
      const ask = requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (f) => ask(() => f(1e9));
    });
    await calm.goto(`http://127.0.0.1:${server.address().port}/${AT}`);
    await calm.waitForFunction(() => window.ride?.parts?.count() > 0, null, { timeout: 60000 });
    assert.equal(await calm.evaluate(() => ride.parts.sinking()), 0);
    await calm.close();
  });
  assert.deepEqual(errors, []);
});
