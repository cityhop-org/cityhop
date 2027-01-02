// Real trees and gates, in the piece of San Diego County that is in the repository. Its trees and its gate are made up here: one square was
// scanned, the ones beside it were not, and a gate stands across a street.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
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
const zip = (x) => gzipSync(JSON.stringify(x)),
  SCANNED = '-79_-6',
  OTHER = '-79_-5',
  // 20 rows of 20 trees, 25 m apart.
  N = 20,
  each = (f) => Array.from({ length: N * N }, (_, n) => f(Math.floor(n / N), n % N)),
  pack = zip([
    each((i, j) => (i ? 25 : 12) * (j ? 0 : 1)), // the step from the tree before
    each((_, j) => 12 + j * 25),
    each(() => 14),
    each(() => 8),
  ]),
  // A straight street of 8 m in the scanned square, and the gate in the middle of it.
  GATE = { x: -79 * 512 + 227.3, y: -6 * 512 + 372.9, heading: 174.3 };
const MADE = {
  '/data/us/06073.trees.json.gz': zip({
    source: 'USGS 3DEP',
    scan: 'Made up',
    flown: '2019',
    updated: '2027-01-01',
    squares: { [SCANNED]: [0, pack.length, N * N] },
  }),
  '/data/us/06073.trees.pack': pack,
  '/data/us/06073.gates.json.gz': zip({
    source: 'OpenStreetMap',
    url: 'https://www.openstreetmap.org/copyright',
    licence: 'ODbL',
    updated: '2027-01-01',
    types: ['gate', 'swing', 'sliding', 'lift', 'foot', 'bollard'],
    squares: { [SCANNED]: [[0, 2273, 3729, 174, 80]] },
  }),
};
test('real trees stand where a scan looked, guesses elsewhere, and a gate lets a rider through without a stop', async (t) => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/us/')
            ? join(ROOT, 'tests/fixtures/counties', path.slice(9))
            : join(ROOT, 'web', path);
    if (!MADE[path] && (!existsSync(file) || !statSync(file).isFile())) return res.writeHead(404).end();
    const all = MADE[path] ?? read(file),
      part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    res
      .writeHead(part ? 206 : 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
      .end(part ? all.subarray(+part[1], +part[2] + 1) : all);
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
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 } }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A car on its way through would hold the gate open.
  await page.addInitScript(() => localStorage.setItem('city-ride-ui', JSON.stringify({ v: 3, traffic: false })));
  await page.goto(`http://127.0.0.1:${server.address().port}/?town=06073&near=32.9935,-117.2600`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  await page.evaluate(([x, y]) => Object.assign(ride.me, { x, y, a: 0, v: 0, z: 0, h: null }), [GATE.x, GATE.y - 120]);
  const settled = () =>
      page.waitForFunction(
        (keys) => keys.every((k) => ride.tiles.get(k)?.g && !ride.tiles.get(k).stale),
        [SCANNED, OTHER],
        { timeout: 60000 },
      ),
    trees = (k) =>
      page.evaluate((k) => {
        const t = ride.tiles.get(k),
          count = (kind) => (t.planted[kind]?.length ?? 0) / 6;
        return {
          trees: t.trees.group.children.reduce((n, o) => n + o.count, 0),
          garden: count('pine') + count('bloom'),
          lights: count('streetlight'),
        };
      }, k);
  await settled();
  const real = await trees(SCANNED),
    guessed = await trees(OTHER);
  // A few have no room for a trunk.
  assert.ok(real.trees > N * N * 0.85 && real.trees <= N * N, `${real.trees} trees where ${N * N} were found`);
  assert.equal(real.garden, 0, 'nothing is made up where the scan looked');
  assert.ok(real.lights > 0, 'what is no tree is estimated everywhere');
  assert.ok(guessed.trees > 20 && guessed.trees < 150, `${guessed.trees} trees in the square that nobody scanned`);
  assert.match(await page.textContent('#credit'), /laser scan of 2019.*kind is a guess/);

  // The X-ray view: measured where the scan looked, and a click says when.
  await page.evaluate(
    ([x, y]) => Object.assign(ride.me, { x, y: y - 60, a: 0, v: 0, z: 0, vz: 0, h: null }),
    [GATE.x, GATE.y],
  );
  await page.click('#dbg');
  await page.click('#debug .on');
  const line = page.locator('#debug .near li', { hasText: 'Trees and plants' });
  await line.waitFor();
  await page.waitForFunction(() =>
    /\d% measured/.test([...document.querySelectorAll('#debug .near li')].map((l) => l.textContent).join()),
  );
  let said = '';
  const spots = [200, 230, 170].flatMap((y) => Array.from({ length: 13 }, (_, n) => [370 + n * 20, y]));
  for (const [x, y] of spots) {
    await page.mouse.click(x, y);
    await page.waitForTimeout(150);
    said = await page.innerText('#debug [aria-live]');
    if (/Scanned in 2019[\s\S]*Kind of tree/.test(said)) break;
  }
  assert.match(said, /Kind of tree[\s\S]*Guess/);
  await page.click('#debug .x');

  // Through the gate, along the street.
  await page.waitForFunction(() => ride.gates.length === 1, null, { timeout: 20000 });
  assert.match(await page.textContent('#credit'), /Gates: OpenStreetMap/);
  const shut = await page.evaluate(() => ride.gates[0].open);
  assert.equal(shut, 0, 'nobody is there yet');
  await page.keyboard.down('ArrowUp');
  const ridden = await page.evaluate(
    ({ x, y, heading }) =>
      new Promise((done) => {
        const a = (heading * Math.PI) / 180,
          from = 70,
          me = ride.me,
          along = () => (me.x - x) * Math.sin(a) + (me.y - y) * Math.cos(a);
        Object.assign(me, { x: x - Math.sin(a) * from, y: y - Math.cos(a) * from, a, v: 12, z: 0, vz: 0, h: null });
        let slowest = 99,
          at = null;
        const look = () => {
          slowest = Math.min(slowest, me.v);
          if (at === null && along() > -0.6) at = { open: ride.gates[0].open, side: Math.abs(me.x - x) };
          if (along() > 25) done({ slowest, at });
          else requestAnimationFrame(look);
        };
        look();
      }),
    GATE,
  );
  await page.keyboard.up('ArrowUp');
  assert.ok(ridden.slowest > 5, `${ridden.slowest} m/s at the slowest`);
  assert.equal(ridden.at.open, 1, 'the gate is open when the rider gets there');
  assert.ok(ridden.at.side < 4, 'and they went through it');
  await page.evaluate(([x, y]) => Object.assign(ride.me, { x, y, v: 0, z: 0, vz: 0, h: null }), [GATE.x, GATE.y - 120]);
  await page.waitForFunction(() => ride.gates[0]?.open === 0, null, { timeout: 30000 });

  // Without the scan that square has its guesses back, and the gates can be switched off too.
  await page.evaluate(() =>
    Promise.all([import('/src/sources.ts')]).then(([s]) => {
      s.turn('scan', false);
      s.turn('gates', false);
    }),
  );
  await settled();
  const back = await trees(SCANNED);
  assert.ok(back.trees > 20 && back.trees < 200, `${back.trees} trees once the scan is off`);
  await page.waitForFunction(() => ride.gates.length === 0);
  assert.deepEqual(errors, []);
});
