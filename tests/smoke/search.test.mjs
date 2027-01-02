// Looking up an address in the browser, in the middle of Chicago and from New York. The county's exact numbers are made here, for public
// buildings that really stand there. Nothing is asked for before someone types a house number.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { read } from '../../tools/ts.mjs';
import { local } from '../../tools/live-addresses.mjs';

const ROOT = join(import.meta.dirname, '../..'),
  COUNTY = '17031',
  TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.ts': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.css': 'text/css',
  },
  zip = (x) => gzipSync(JSON.stringify(x)),
  { origin } = JSON.parse(gunzipSync(readFileSync(join(ROOT, `tests/fixtures/counties/${COUNTY}.json.gz`)))),
  at = (lat, lon) => local([lat, lon], origin).map(Math.round);
// Chicago City Hall, and the street in front of it, from Randolph Street to Washington Street.
const HALL = at(41.8838, -87.632),
  [x0, y0] = at(41.8831, -87.63245),
  [x1, y1] = at(41.8845, -87.6325);
// Number 200 stands twice: the second one far down the street.
const [nx, ny] = [x1 - 30, y1 + 60],
  piece = zip([['N LaSalle St', '60602', [121, 79, 0], [HALL[0], nx - HALL[0], 0], [HALL[1], ny - HALL[1], -700]]]),
  source = {
    name: 'Made-up County',
    url: 'https://example.com/addresses',
    licence: 'CC BY',
    licence_url: 'https://creativecommons.org/licenses/by/4.0/',
    edited: '2026-01-01',
  },
  MADE = {
    'addr.json.gz': zip([['N LaSalle St', '60602', [101, 98, 1, x0, y0, x1, y1]]]),
    'points.json.gz': zip({ source, count: 3, pieces: { las: [0, piece.length] } }),
    'points.pack': piece,
  };
let browser;
before(async () => {
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
});
after(() => browser?.close());

// made: files of the county that are not in the fixtures.
async function open(t, query, made = MADE) {
  const asked = [],
    errors = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      own = made[path.replace(`/data/us/${COUNTY}.`, '')],
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/us/')
            ? join(ROOT, 'tests/fixtures/counties', path.slice(9))
            : path.startsWith('/data/')
              ? join(ROOT, 'public-data', path.slice(6))
              : join(ROOT, 'web', path);
    if (/\.(addr|points)\./.test(path)) asked.push(path.slice(path.indexOf('.') + 1));
    if (!own && (!existsSync(file) || !statSync(file).isFile())) return res.writeHead(404).end();
    const all = own ?? read(file),
      part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    res
      .writeHead(part ? 206 : 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
      .end(part ? all.subarray(+part[1], +part[2] + 1) : all);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  t.after(async () => {
    await page.close();
    server.closeAllConnections();
    server.close();
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/${query}`);
  await started(page);
  return { page, asked, errors };
}
const started = (page) => page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
const rows = (page) =>
  page.evaluate(() => [...document.querySelectorAll('#results .opt')].map((o) => o.querySelector('.t').innerText));
// Where the rider stands, which building is lit, and what its pin says.
const landed = (page) =>
  page.evaluate(async ([x, y]) => {
    const { lookedUp } = await import('/src/target.ts'),
      { where } = await import('/src/world.ts'),
      { inside } = await import('/src/buildings/footprint.ts'),
      { me } = window.ride,
      l = lookedUp();
    return {
      far: Math.hypot(me.x - x, me.y - y),
      facing: Math.cos(me.a - Math.atan2(x - me.x, y - me.y)),
      street: where(me),
      lit: !!l && inside(l.t.outlines[l.n], x - l.t.i * 512, y - l.t.j * 512),
      pin: [...document.querySelectorAll('.pin')].map((p) => p.textContent).find((s) => s.includes('LaSalle')) ?? '',
    };
  }, HALL);
// The same, once the building is lit and has its pin.
async function settled(page) {
  for (let n = 0; n < 100; n++) {
    const spot = await landed(page);
    if (spot.pin && spot.lit) return spot;
    await page.waitForTimeout(200);
  }
  assert.fail('the building was never lit');
}

test('an exact address: on the street in front, with the right building lit and its source named', async (t) => {
  const { page, asked, errors } = await open(t, '?town=17031');
  await page.fill('#q', 'LaSalle');
  await page.waitForTimeout(700);
  assert.deepEqual(asked, [], 'no house number was typed yet');
  await page.fill('#q', '121 N LaSalle St');
  await page.waitForFunction(() => /exact/.test(document.querySelector('#results .opt')?.innerText ?? ''), null, {
    timeout: 15000,
  });
  assert.deepEqual([...asked].sort(), ['addr.json.gz', 'points.json.gz', 'points.pack']);
  const list = await rows(page);
  assert.equal(list.filter((r) => r.includes('121 N LaSalle')).length, 1, 'the range of the same house is left out');
  assert.match(await page.textContent('#results .by'), /Made-up County, CC BY/);
  await page.keyboard.press('Enter');
  const spot = await settled(page);
  assert.match(spot.street, /LaSalle/);
  assert.ok(spot.far > 10 && spot.far < 80, `${spot.far} m from the building`);
  assert.ok(spot.facing > 0.999 && spot.lit, 'looks at City Hall, which is lit');
  assert.match(spot.pin, /exact/);
  const links = await page.evaluate(() => [...document.querySelectorAll('#credit a')].map((a) => a.href));
  assert.ok(links.includes(source.url) && links.includes(source.licence_url));
  assert.deepEqual(errors, []);
});
test('one address in two places: both are offered, and a person chooses', async (t) => {
  const { page, errors } = await open(t, '?town=17031');
  const from = await page.evaluate(() => [ride.me.x, ride.me.y]);
  await page.fill('#q', '200 N LaSalle St');
  await page.waitForFunction(() => document.querySelectorAll('#results .opt').length === 2, null, { timeout: 15000 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  assert.deepEqual(await page.evaluate(() => [ride.me.x, ride.me.y]), from, 'Enter alone does not pick one');
  assert.match(await page.textContent('#results p'), /two places/);
  const list = await rows(page),
    south = list.findIndex((r) => r.includes('southern'));
  assert.ok(south >= 0 && list.some((r) => r.includes('northern')));
  for (let n = 0; n <= south; n++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction((y) => Math.abs(ride.me.y - y) < 150, ny - 700, { timeout: 10000 });
  assert.deepEqual(errors, []);
});
test('with a broken file the range still answers, and says it is a guess', async (t) => {
  const { page, errors } = await open(t, '?town=17031', { ...MADE, 'points.pack': Buffer.alloc(400) });
  await page.fill('#q', '121 N LaSalle St');
  await page.waitForFunction(() => /about here/.test(document.querySelector('#results .opt')?.innerText ?? ''), null, {
    timeout: 15000,
  });
  await page.keyboard.press('Enter');
  assert.match((await settled(page)).pin, /about here/);
  assert.deepEqual(errors, []);
});
test('from New York to an exact address in another county', async (t) => {
  const { page, asked, errors } = await open(t, '');
  await page.fill('#q', '121 N LaSalle St, Chicago, IL 60602');
  await page.keyboard.press('Enter');
  await page.waitForURL(/town=17031/, { timeout: 30000 });
  await started(page);
  const first = await landed(page);
  assert.ok(first.far > 10 && first.far < 80, 'on the street from the first picture on');
  const spot = await settled(page);
  assert.ok(spot.lit && spot.facing > 0.999);
  assert.match(spot.street, /LaSalle/);
  await page.waitForFunction(() => document.getElementById('credit').textContent.includes('Made-up County'), null, {
    timeout: 10000,
  });
  assert.ok(!asked.includes('addr.json.gz'), 'the long list of ranges was not needed');
  assert.deepEqual(errors, []);
});
