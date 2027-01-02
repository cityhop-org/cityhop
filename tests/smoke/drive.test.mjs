// Someone enters where they work, and each home says how long the drive is. The streets are made up: two counties, with a main road from the
// house over the county line. Nothing for it may be fetched before there is a place, and the place may be in no request and in no link.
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
  },
  DRIVES = /commute\.json|\.roads\.|\.ways\.|route-worker|\/drive|\/trips\.ts|lookup|my-places-panel/;
// A street of one county, straight from west to east, as a square for the small ones and as the file of main roads.
const line = (from, to) => ({
  ...{ x: [Math.round(from[0]), Math.round(to[0] - from[0])], y: [Math.round(from[1]), Math.round(to[1] - from[1])] },
  ...{ from: [0], to: [1], more: [0], road: [0], use: [31] },
});
test('a place of work is entered, and the card and the saved homes say how long the drive is', async (t) => {
  const made = {},
    asked = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    asked.push(req.url);
    if (made[path]) return res.writeHead(200).end(made[path]);
    const file =
      path === '/'
        ? join(ROOT, 'web/index.html')
        : path.startsWith('/data/us/')
          ? join(ROOT, 'tests/fixtures/counties', path.slice(9))
          : join(ROOT, 'web', path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    const all = read(file),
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
  const errors = [],
    context = await browser.newContext({ viewport: { width: 1280, height: 720 } }),
    page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const open = async () => {
    await page.goto(`http://127.0.0.1:${server.address().port}/?town=06073&near=32.9935,-117.2600`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    await page.waitForFunction(
      () => ride.tiles.size > 3 && !ride.stats().missing && [...ride.tiles.values()].every((q) => q.g),
      null,
      { timeout: 30000 },
    );
  };
  // The n-th home from the start, and its spot.
  const card = (n) =>
    page.evaluate(async (n) => {
      const { buildings, whatIs, homeAt } = await import('/src/homes.ts'),
        { toLatLon } = await import('/src/geo.ts'),
        far = (q) => Math.hypot(q.at[0] - ride.me.x, q.at[1] - ride.me.y),
        q = [...ride.tiles.values()]
          .flatMap((t) => buildings(t))
          .filter((q) => whatIs(q).home && q.kind === 1 && homeAt(...q.at) === q)
          .sort((a, b) => far(a) - far(b))[n];
      await (await ride.homes()).openAt(...q.at);
      return { at: q.at, spot: toLatLon(...q.at) };
    }, n);
  await open();
  const home = await card(0);
  await page.waitForSelector('#home .quick li');
  await page.waitForTimeout(500);
  const early = asked.filter((u) => DRIVES.test(u) && !u.includes('.ways.json'));
  assert.deepEqual(early, [], 'nothing of it before there is a place');

  // The county of the house, and the one next door that the work is in. 20 km of main road, half of it in each.
  const index = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'tests/fixtures/counties/06073.json.gz')))),
    national = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'web/commute.json.gz')))),
    us = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'web/us-places.json.gz')))),
    // The zip code next door that is closest.
    [zip, [county, lat, lon]] = Object.entries(us.zips)
      .filter(([, z]) => z[0] === '06059')
      .sort(([, a], [, b]) => a[1] - b[1])[0],
    away = await page.evaluate(async ([lat, lon]) => (await import('/src/geo.ts')).toLocal(lat, lon), [lat, lon]),
    [x, y] = home.at,
    middle = [(x + away[0]) / 2, (y + away[1]) / 2];
  const pair = await page.evaluate(
      async ([at, origin]) => {
        const { toLatLon, toLocal } = await import('/src/geo.ts');
        return at.map((p) => toLocal(...toLatLon(...p), origin));
      },
      [
        [middle, away],
        [lat, lon],
      ],
    ),
    edge = (await page.evaluate(async (p) => (await import('/src/geo.ts')).toLatLon(...p), middle)).map((v) =>
      Math.round(v * 1e7),
    );
  const head = (origin) => ({ origin, kinds: ['residential', 'primary'], roads: [[1, 100]] });
  const files = (code, origin, from, to, ends) => {
    // One square holds all: where it ends nobody asks. It counts from its corner.
    const size = 1e5,
      [i, j] = [-1, -1],
      small = line([from[0] - i * size, from[1] - j * size], [to[0] - i * size, to[1] - j * size]),
      pack = gzipSync(JSON.stringify({ ...small, seam: [[], []], edge: ends }));
    made[`/data/us/${code}.ways.pack`] = pack;
    made[`/data/us/${code}.ways.json.gz`] = gzipSync(
      JSON.stringify({ ...head(origin), size, i: [i], j: [j], bytes: [pack.length] }),
    );
    made[`/data/us/${code}.roads.json.gz`] = gzipSync(
      JSON.stringify({ ...head(origin), ...line(from, to), use: [3], past: [0], apart: [], edge: ends }),
    );
  };
  files('06073', index.origin, [x, y - 20], middle, [[1, ...edge]]);
  files(county, [lat, lon], pair[0], pair[1], [[0, ...edge]]);
  const km = Math.hypot(away[0] - x, away[1] - y) / 1000,
    minutes = Math.round((km / 80) * 60); // at 80% of the limit of 100
  // '1 h 20' and '19 min' in minutes.
  const inMinutes = (words) => {
    const [, h = 0, m = 0] = /(?:(\d+) ?h)?\s*(\d+)?/.exec(words);
    return h * 60 + +m;
  };
  const shown = () => page.locator('#homedrive, #home .trips');

  await t.test('the button opens the panel, and a zip code is found', async () => {
    asked.length = 0;
    await page.click('#home .trips .own');
    await page.waitForSelector('#mine:not([hidden])');
    await page.keyboard.press('Tab');
    await page.fill('#mine input', zip);
    await page.click('#mine .hits button');
    await page.waitForSelector('#mine', { state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement.className), 'own', 'the focus is back on the button');
  });
  await t.test('the card says how long it takes, without traffic, with the rush hour and the link', async () => {
    await page.waitForFunction(() => /\d/.test(document.querySelector('#home .drives .min')?.textContent), null, {
      timeout: 20000,
    });
    const text = await shown().innerText(),
      min = inMinutes(await page.textContent('#home .drives .min')),
      [, usual, bad] = national.rush.areas[national.rush.counties[county]];
    assert.match(text, /By car\s+without traffic/i);
    assert.match(text, /Work/);
    assert.ok(Math.abs(min - minutes) <= 1, `${min} for ${minutes}`);
    const [low, high] = (await page.textContent('#home .drives .sub'))
      .replace(/^Rush hour /, '')
      .split('\u2013')
      .map(inMinutes);
    assert.ok(Math.abs(low - minutes * usual) <= 2 && Math.abs(high - minutes * bad) <= 3, `${low} to ${high}`);
    const link = new URL(await page.getAttribute('#home .drives a', 'href'));
    assert.equal(link.host, 'www.google.com');
    assert.equal(link.searchParams.get('origin'), home.spot.map((v) => v.toFixed(5)).join());
    await page.click('#home .trips .est');
    assert.match(
      await page.innerText('#home .trips .why'),
      /without traffic.*Federal Highway Administration.*stay in this browser/s,
    );
    await page.click('#home .trips .est');
  });
  await t.test('the next home says it too, with nothing that moves and no file twice', async () => {
    asked.length = 0;
    await card(1);
    await page.waitForSelector('#home .drives li');
    const before = await page.evaluate(() => document.querySelector('#home .quick')?.getBoundingClientRect().top ?? 0);
    await page.waitForFunction(() => /\d/.test(document.querySelector('#home .drives .min').textContent));
    await page.waitForSelector('#home .quick li');
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => document.querySelector('#home .quick').getBoundingClientRect().top);
    if (before) assert.equal(after, before);
    assert.ok(!asked.some((u) => /\.roads\.|commute\.json/.test(u)), 'the files are here already');
  });
  await t.test('saved homes compare by it, in the same words', async () => {
    const said = await page.textContent('#home .drives .min');
    await page.click('#home .save:enabled');
    await page.waitForSelector('#home .save.on');
    await card(0);
    await page.click('#home .save:enabled');
    await page.waitForSelector('#home .save.on');
    await page.click('#saves');
    await page.click('#saved .main');
    await page.waitForFunction(() => /by car/.test(document.querySelector('#saved table')?.textContent));
    await page.waitForFunction(
      () =>
        !/\u2026/.test(
          [...document.querySelectorAll('#saved tr')].find((r) => /by car/.test(r.textContent)).textContent,
        ),
    );
    const cells = await page.evaluate(() =>
      [...[...document.querySelectorAll('#saved tr')].find((r) => /by car/.test(r.textContent)).cells].map(
        (c) => c.textContent,
      ),
    );
    assert.equal(cells[0], 'Work, by car');
    assert.ok(
      cells.slice(1).some((c) => c.startsWith(said)),
      `${cells} for ${said}`,
    );
    await page.click('#saved .shut');
  });
  await t.test('it is there after the page was loaded again, and in no request and no link', async () => {
    await open();
    await card(0);
    await page.waitForFunction(() => /\d/.test(document.querySelector('#home .drives .min')?.textContent), null, {
      timeout: 20000,
    });
    const secret = new RegExp([lat.toFixed(3), lon.toFixed(3), ...home.spot.map((v) => v.toFixed(4))].join('|'));
    assert.ok(!asked.some((u) => secret.test(u)), asked.filter((u) => secret.test(u)).join());
    assert.ok(!(await page.evaluate(() => location.href)).includes(zip));
  });
  await t.test('with schools and two places the card is not too tall, and its end can be read', async () => {
    // As in Minneapolis: a district, a school for each level, and both trips.
    const origin = index.origin,
      at = await page.evaluate(
        async ([p, o]) => (await import('/src/geo.ts')).toLocal(...p, o).map(Math.round),
        [home.spot, origin],
      ),
      ring = [at[0] - 3000, at[1] - 3000, 6000, 0, 0, 6000, -6000, 0, 0, -6000],
      about = { source: 'Made-up Schools', url: 'https://example.org/' };
    made['/data/us/06073.districts.json.gz'] = gzipSync(
      JSON.stringify({
        ...about,
        year: '2025-26',
        districts: [['2721240', 'Minneapolis Public School District', 'PK', '12', [ring]]],
      }),
    );
    made['/data/us/06073.zones.json.gz'] = gzipSync(
      JSON.stringify({
        ...about,
        ...{ licence: 'CC0', licence_url: 'https://example.org/terms', year: '2025-26', note: 'There is more.' },
        zones: [
          [0, [['Barton Elementary', 'PK-5', null, null]], [0]],
          [1, [['Justice Page Middle', '6-8', null, null]], [0]],
          [2, [['Washburn High', '9-12', null, null]], [0]],
        ],
        rings: [ring],
      }),
    );
    await page.evaluate(() => {
      const kept = JSON.parse(localStorage.getItem('cityhop-places'));
      kept.places.push({ ...kept.places[0], name: 'Family' });
      localStorage.setItem('cityhop-places', JSON.stringify(kept));
    });
    await open();
    await card(0);
    await page.waitForFunction(
      () =>
        document.querySelectorAll('#home .drives li').length === 2 &&
        [...document.querySelectorAll('#home .drives .min')].every((e) => /\d/.test(e.textContent)) &&
        document.querySelector('#home .quick li') &&
        /Barton/.test(document.getElementById('home').textContent),
      null,
      { timeout: 20000 },
    );
    const measured = () =>
      page.evaluate(() => {
        const box = document.getElementById('home'),
          high = (s) => [...document.querySelectorAll(s)].map((e) => e.offsetHeight);
        box.scrollTop = 1e4;
        const end = box.querySelector('nav').getBoundingClientRect(),
          last = [...box.querySelectorAll('.quick li')].at(-1).getBoundingClientRect();
        return {
          ...{ all: box.scrollHeight, seen: box.clientHeight, wide: box.scrollWidth - box.clientWidth },
          ...{ school: high('#homeschool > button'), trips: high('#home .drives li') },
          ...{ hidden: last.bottom - end.top, out: end.bottom - box.getBoundingClientRect().bottom },
        };
      });
    const size = await measured();
    t.diagnostic(`the card is ${size.all} in ${size.seen}`);
    assert.deepEqual(size.school, [54], 'two lines for the schools');
    assert.deepEqual(size.trips, [34, 34], 'one line for each place');
    assert.ok(size.all <= size.seen, `all of it fits: ${size.all} in ${size.seen}`);
    // In a lower window it scrolls, and the last row does not lie over the end.
    await page.setViewportSize({ width: 1280, height: 560 });
    const low = await measured();
    assert.ok(low.all > low.seen, 'it scrolls');
    assert.ok(low.hidden <= 0 && low.out <= 0 && low.wide <= 0, `the end of it is covered: ${JSON.stringify(low)}`);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.click('#home .trips .own');
    await page.click('#mine .have li:last-child button');
    await page.click('#mine .shut');
  });
  await t.test('removing it takes the times away', async () => {
    await page.click('#home .trips .own');
    await page.click('#mine .have button');
    await page.click('#mine .shut');
    assert.match(await page.innerText('#home .trips'), /^\s*How long to work\? Add a place\s*$/);
    assert.equal(await page.evaluate(() => localStorage.getItem('cityhop-places')), null);
  });
  await t.test('on a phone the panel fits, and so do the times', async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.goto(page.url());
    await phone.evaluate(
      (p) => localStorage.setItem('cityhop-places', p),
      JSON.stringify({ v: 1, places: [{ name: 'Work', title: zip, sub: '', at: [lat, lon], county }] }),
    );
    await phone.reload();
    await phone.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    await phone.waitForFunction(() => ride.tiles.size > 3 && [...ride.tiles.values()].every((q) => q.g));
    await phone.evaluate(async (at) => (await ride.homes()).openAt(...at), home.at);
    await phone.waitForFunction(() => /\d/.test(document.querySelector('#home .drives .min')?.textContent), null, {
      timeout: 20000,
    });
    await phone.tap('#home .trips .own');
    const b = await phone.locator('#mine').boundingBox();
    assert.ok(b.x >= 0 && b.x + b.width <= 390 && b.y + b.height <= 845, JSON.stringify(b));
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 390);
    await phone.close();
  });
  assert.deepEqual(errors, []);
});
