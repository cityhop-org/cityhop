// Saving homes in two counties, putting them side by side after the page was loaded again, going to one, and taking a removal back. Sales and
// addresses are made up. Nothing about a saved home may be fetched before it is needed, and nothing of it may be in a request.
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
  },
  SAN_DIEGO = '?town=06073&near=32.9935,-117.2600',
  DENVER = '?town=08031&near=39.7528,-104.9992';
test('homes in two counties are saved, compared, visited, and removed by mistake', async (t) => {
  const sold = {},
    asked = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      code = /^\/data\/us\/(\d{5})\.sold\.json\.gz$/.exec(path)?.[1];
    asked.push(req.url);
    if (sold[code]) return res.writeHead(200).end(gzipSync(JSON.stringify(sold[code])));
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const ready = async () => {
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    await page.waitForFunction(() => [...ride.tiles.values()].filter((q) => q.g).length > 3, null, { timeout: 30000 });
  };
  const open = async (query) => {
    await page.goto(`http://127.0.0.1:${server.address().port}/${query}`);
    await ready();
  };
  // The first home in the files near the start.
  const house = () =>
    page.evaluate(async () => {
      const { buildings, whatIs, homeAt } = await import('/src/homes.ts'),
        q = [...ride.tiles.values()]
          .filter((t) => t.g)
          .flatMap((t) => buildings(t))
          .filter((q) => whatIs(q).home && q.x1 - q.x0 > 8 && homeAt(...q.at) === q)
          .sort(
            (a, b) =>
              Math.hypot(a.at[0] - ride.me.x, a.at[1] - ride.me.y) -
              Math.hypot(b.at[0] - ride.me.x, b.at[1] - ride.me.y),
          )[0];
      return { at: q.at, square: `${q.t.i}_${q.t.j}`, x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2 };
    });
  const save = async (query, address, price) => {
    await open(query);
    const q = await house(),
      code = query.slice(6, 11);
    sold[code] = {
      source: 'Made-up records',
      newest: '2026-03',
      squares: { [q.square]: [[q.x, q.y, price, '2026-03', 0, address]] },
    };
    await open(query);
    await page.waitForFunction(() => [...ride.tiles.values()].some((t) => t.homes?.length), null, { timeout: 20000 });
    assert.ok(await page.evaluate(async (at) => (await ride.homes()).openAt(...at), q.at));
    await page.click('#home .save:enabled');
    await page.waitForSelector('#home .save.on');
  };
  const count = () => page.textContent('#saves b'),
    there = () => page.textContent('#homet');
  await open(SAN_DIEGO);
  assert.ok(!(await page.isVisible('#saves')), 'no heart before there is a saved home');
  assert.ok(!asked.some((u) => u.includes('/saved')), 'nothing for saved homes is fetched at the start');
  await save(SAN_DIEGO, '12 Maple St', 412);
  assert.ok(await page.isVisible('#saves'), 'the heart is there with the first one');
  assert.equal(await count(), '1');
  await save(DENVER, '7 Oak Ln', 655);
  await open(DENVER);
  assert.ok(await page.isVisible('#saves'), 'and right away on the next visit');
  await page.waitForFunction(() => document.querySelector('#saves b').textContent === '2', null, { timeout: 20000 });

  await t.test('both are in the list after the page was loaded again, and say where they are kept', async () => {
    asked.length = 0;
    await page.click('#saves');
    await page.waitForSelector('#saved li');
    assert.deepEqual(await page.locator('#saved li b').allTextContents(), ['7 Oak Ln', '12 Maple St']);
    assert.match(await page.textContent('#saved .where'), /this browser only/);
    assert.ok(!asked.some((u) => u.includes('06073')), 'the other county is not loaded for the list');
  });
  await t.test('a note is typed and does not ride, the panel stays open while W does', async () => {
    const was = await page.evaluate(() => ride.me.dist);
    await page.locator('#saved li textarea').nth(1).click();
    await page.keyboard.type('was sad');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => ride.me.dist), was);
    await page.click('#savedt');
    await page.keyboard.down('w');
    await page.waitForFunction((d) => ride.me.dist > d + 1, was, { timeout: 8000 });
    await page.keyboard.up('w');
    assert.ok(await page.isVisible('#saved'));
  });
  await t.test('side by side: the same rows, a mark at the lowest, and a word for what is not known', async () => {
    await page.click('#saved .main');
    await page.waitForSelector('#saved table');
    const rows = await page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll('#saved tbody tr')].map((r) => [
          r.cells[0].textContent,
          [...r.cells].slice(1).map((c) => c.querySelector('textarea')?.value ?? c.textContent),
        ]),
      ),
    );
    assert.deepEqual(rows['Last sale'], ['$655KMar 2026', '$412K (lowest)Mar 2026']);
    assert.ok(!('Size' in rows), 'known of neither, so it has no row');
    assert.match(rows.County.join(), /Denver County, CO.*San Diego County, CA/);
    assert.match(rows.Groceries.join(), /min (walk|drive)/);
    assert.deepEqual(rows['Your note'], ['', 'was sad']);
  });
  await t.test('going to the other county opens its card and brings the facts up to date', async () => {
    await page.evaluate(() => {
      const list = JSON.parse(localStorage.getItem('cityhop-homes'));
      for (const h of list.homes) h.seen = 1;
      localStorage.setItem('cityhop-homes', JSON.stringify(list));
    });
    asked.length = 0;
    await page.click('#saved th a[aria-label="Go to 12 Maple St"]');
    await page.waitForURL(/town=06073/);
    await ready();
    await page.waitForSelector('#home:not([hidden]) .save.on', { timeout: 30000 });
    assert.equal(await there(), '12 Maple St');
    assert.equal(new URL(page.url()).hash, '', 'the address bar is tidy again');
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('cityhop-homes')).homes.find((h) => h.town === '06073').seen > 1,
      null,
      { timeout: 20000 },
    );
    assert.ok(!asked.some((u) => /saved=|Maple|117\./.test(u)), 'no address and no spot in a request');
  });
  await t.test('a home in this county is a move, not a new page', async () => {
    await page.evaluate(() => {
      window.same = true;
      ride.me.x += 60;
    });
    await page.click('#saves');
    await page.waitForSelector('#saved li');
    assert.ok(!(await page.isVisible('#home')), 'the list takes the place of the card');
    await page.click('#saved li a[aria-label="Go to 12 Maple St"]');
    await page.waitForSelector('#home:not([hidden])', { timeout: 30000 });
    assert.ok(!(await page.isVisible('#saved')));
    assert.equal(await page.evaluate(() => window.same), true);
  });
  await t.test('a removal is taken back, with the note, by keyboard', async () => {
    await page.click('#saves');
    await page.locator('#saved li button[aria-label="Remove 12 Maple St"]').press('Enter');
    assert.equal(await count(), '1');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Undo');
    await page.keyboard.press('Enter');
    assert.equal(await count(), '2');
    assert.equal(await page.locator('#saved li textarea').nth(1).inputValue(), 'was sad');
    await page.keyboard.press('Escape');
    assert.ok(!(await page.isVisible('#saved')));
    assert.equal(await page.evaluate(() => document.activeElement.id), 'saves');
  });
  assert.deepEqual(errors, []);
});
