// Starts at four corners of New York and checks that the ride begins with only the squares close by. Counts decide, because they are
// the same on every machine; the time limit is loose and only catches something badly wrong. make bench has the real times.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {extname, join} from 'node:path';
import {chromium} from 'playwright-core';
const ROOT = join(import.meta.dirname, '../..'), TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.css': 'text/css'}, SLOWEST = 6000;
test('the ride begins with the squares close by, at four corners of the map', async t => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname, file = path === '/' ? join(ROOT, 'web/index.html') : path.startsWith('/data/') ? join(ROOT, 'public-data', path.slice(6)) : join(ROOT, 'web', path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, {'content-type': TYPES[extname(file)] ?? 'application/octet-stream'}).end(readFileSync(file));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({channel: 'chrome', headless: true, args: process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']});
  t.after(async () => { await browser.close(); server.close(); });
  const {streets} = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'public-data/nyc/index.json.gz')))), by = f => Object.values(streets).sort((a, b) => f(a) - f(b))[0];
  const corners = {'south west': by(([x, y]) => x + y), 'north east': by(([x, y]) => -x - y), 'north west': by(([x, y]) => x - y), 'south east': by(([x, y]) => y - x)};
  for (const [name, [x, y, a]] of Object.entries(corners)) {
    const page = await browser.newPage({viewport: {width: 1000, height: 640}}), errors = []; page.on('pageerror', e => errors.push(e.message));
    // Noted in the page at the moment the ride begins, before more squares come in.
    await page.addInitScript(() => { const look = () => { const r = window.ride; if (!r?.stats?.().firstMs) return setTimeout(look, 0); window.began = {ms: r.stats().firstMs, built: [...r.tiles.values()].filter(q => q.g).length, near: [...r.tiles.values()].filter(q => q.near).length}; }; look(); });
    await page.goto(`http://127.0.0.1:${server.address().port}/?at=${x},${y},${a}`);
    await page.waitForFunction(() => window.began, null, {timeout: 8000}).catch(async () => assert.fail(`${name}: never began: ${errors.join("; ")} ${JSON.stringify(await page.evaluate(() => [ride.me.x, ride.me.y, [...ride.tiles].map(([k, t]) => [k, t.near, !!t.g])]))}`));
    const began = await page.evaluate(() => window.began), here = await page.evaluate(() => [ride.me.x, ride.me.y]);
    assert.ok(Math.hypot(here[0] - x, here[1] - y) < 5, `${name}: started somewhere else`);
    assert.ok(began.near >= 1 && began.near <= 4, `${name}: waited for ${began.near} squares`);
    assert.ok(began.ms < SLOWEST, `${name}: took ${began.ms} ms`);
    await page.waitForFunction(n => [...ride.tiles.values()].filter(q => q.g).length > n, began.built, {timeout: 20000});      // the rest follows
    assert.deepEqual(errors, []); t.diagnostic(`${name}: ${began.ms} ms, waited for ${began.near} squares`); await page.close();
  }
});
