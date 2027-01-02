// Starts at four corners of New York and in five other places and checks that the ride begins with only the squares close by. Counts decide, because they are
// the same on every machine; the time limit is loose and only catches something badly wrong. make bench has the real times.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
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
  SLOWEST = 6000;
test('the ride begins with the squares close by, in New York and in five other places', async (t) => {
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
    if (extname(file) === '.ts') return res.writeHead(200, { 'content-type': TYPES['.ts'] }).end(read(file));
    // Counties are asked for in pieces, as from Cloudflare.
    const part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || ''),
      from = part ? +part[1] : 0,
      to = Math.min(part ? +part[2] : Infinity, statSync(file).size - 1),
      body = Buffer.alloc(to - from + 1),
      f = openSync(file);
    readSync(f, body, 0, body.length, from);
    closeSync(f);
    res.writeHead(part ? 206 : 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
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
  const { streets } = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'public-data/nyc/index.json.gz')))),
    by = (f) => Object.values(streets).sort((a, b) => f(a) - f(b))[0];
  const corners = {
    'south west': by(([x, y]) => x + y),
    'north east': by(([x, y]) => -x - y),
    'north west': by(([x, y]) => x - y),
    'south east': by(([x, y]) => y - x),
  };
  const starts = Object.entries(corners).map(([name, [x, y, a]]) => [name, `?at=${x},${y},${a}`, [x, y]]);
  for (const [name, [code, lat, lon]] of Object.entries(JSON.parse(readFileSync(join(ROOT, 'tools/places.json')))))
    starts.push([
      name,
      `?town=${code}&near=${lat},${lon}`,
      JSON.parse(gunzipSync(readFileSync(join(ROOT, `tests/fixtures/counties/${code}.json.gz`)))).start,
    ]);
  // Once without looking: on a fresh machine the first page also pays for Chrome getting ready.
  const first = await browser.newPage();
  await first.goto(`http://127.0.0.1:${server.address().port}/`);
  await first.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  await first.close();
  for (const [name, query, [x, y]] of starts) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 640 } }),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Noted in the page at the moment the ride begins, before more squares come in.
    await page.addInitScript(() => {
      const look = () => {
        const r = window.ride;
        if (!r?.stats?.().firstMs) return setTimeout(look, 0);
        window.began = { ms: r.stats().firstMs, near: [...r.tiles.values()].filter((q) => q.near).length };
      };
      look();
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/${query}`);
    await page
      .waitForFunction(() => window.began, null, { timeout: 25000 })
      .catch(async () =>
        assert.fail(
          `${name}: never began: ${errors.join('; ')} ${JSON.stringify(await page.evaluate(() => (window.ride?.me ? [ride.me.x, ride.me.y, [...ride.tiles].map(([k, t]) => [k, t.near, !!t.g])] : 'the code had not run yet')))}`,
        ),
      );
    const began = await page.evaluate(() => window.began),
      here = await page.evaluate(() => [ride.me.x, ride.me.y]);
    // A street is known by one spot in its middle, so the closest one can be some way off. That is how the start in Hollywood moves while
    // squares come in, and once it waited for ever for one that stood in line behind a square no longer close.
    assert.ok(Math.hypot(here[0] - x, here[1] - y) < 300, `${name}: started somewhere else`);
    assert.ok(began.near >= 1 && began.near <= 4, `${name}: waited for ${began.near} squares`);
    assert.ok(began.ms < SLOWEST, `${name}: took ${began.ms} ms`);
    // The rest follows. In open country that can be at the same moment.
    await page.waitForFunction(
      (n) => {
        const all = [...ride.tiles.values()];
        return all.length > n && all.every((q) => q.g);
      },
      began.near,
      { timeout: 20000 },
    );
    assert.deepEqual(errors, []);
    t.diagnostic(`${name}: ${began.ms} ms, waited for ${began.near} squares`);
    await page.close();
  }
});
