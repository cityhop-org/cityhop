// What shows over homes, in Chrome: choosing, narrowing down, going back, keeping it over a reload, a shared link, and a place without
// records. In a piece of Denver with made-up sales and tax records. Squares may not be built again for any of it.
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
  DENVER = '?town=08031&near=39.7528,-104.9992',
  SOURCE = {
    name: 'Maple County',
    url: 'https://example.org/',
    licence: 'CC0',
    licence_url: 'https://example.org/cc0',
    date: '2026-11-12',
  };
// A record for each building of these squares: every third one is new, and every second one was sold.
function recordsOf(squares) {
  const packs = [],
    index = {},
    sold = {};
  let to = 0;
  for (const [key, spots] of Object.entries(squares)) {
    const pack = gzipSync(
      JSON.stringify({
        x: spots.map((p) => Math.round(p[0] * 10)),
        y: spots.map((p) => Math.round(p[1] * 10)),
        year: spots.map((_, i) => (i % 3 ? 1924 : 2016)),
        area: spots.map((_, i) => 900 + (i % 5) * 700),
        address: spots.map((_, i) => `${i + 1} Made Up Street`),
      }),
    );
    packs.push(pack);
    index[key] = [to, pack.length, spots.length];
    to += pack.length;
    sold[key] = spots.flatMap(([x, y], i) =>
      i % 2 ? [] : [[Math.round(x), Math.round(y), 400 + i, '2026-10', 1, `${i + 1} Made Up Street`]],
    );
  }
  return {
    'facts.pack': Buffer.concat(packs),
    'facts.json.gz': gzipSync(JSON.stringify({ source: SOURCE, match: 'land', squares: index })),
    'sold.json.gz': gzipSync(
      JSON.stringify({
        source: 'Made up',
        url: 'https://example.org/',
        license: 'CC0',
        newest: '2026-10-31',
        count: Object.values(sold).flat().length,
        middle: 400,
        squares: sold,
      }),
    ),
  };
}
test('what shows over homes', async (t) => {
  let made = {};
  const asked = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      own = made[/^\/data\/us\/08031\.(.+)$/.exec(path)?.[1]];
    asked.push(path);
    const file =
      path === '/'
        ? join(ROOT, 'web/index.html')
        : path.startsWith('/data/us/')
          ? join(ROOT, 'tests/fixtures/counties', path.slice(9))
          : join(ROOT, 'web', path);
    if (!own && (!existsSync(file) || !statSync(file).isFile())) return res.writeHead(404).end();
    const all = own ?? read(file),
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
    url = (query) => `http://127.0.0.1:${server.address().port}/${query}`;
  const open = async (context, query) => {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url(query));
    await page.waitForFunction(
      () => window.ride?.stats?.().firstMs > 0 && !ride.stats().missing && [...ride.tiles.values()].every((q) => q.g),
      null,
      { timeout: 60000 },
    );
    return page;
  };
  const visit = () => browser.newContext({ viewport: { width: 1280, height: 800 } }),
    first = await visit(),
    bare = await open(first, DENVER);
  // The middle of every building that is a home, by square.
  made = recordsOf(
    await bare.evaluate(async () => {
      const { buildings, whatIs } = await import('/src/homes.ts');
      return Object.fromEntries(
        [...ride.tiles].map(([k, q]) => [
          k,
          buildings(q)
            .filter((h) => h.seen && whatIs(h).home !== false)
            .map((h) => [(h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2]),
        ]),
      );
    }),
  );
  await bare.close();
  const page = await open(first, DENVER);
  // The mesh of each square, and whether it wears other colors.
  const cityOf = (page) =>
      page.evaluate(async () => {
        const { mPaint } = await import('/src/paint.ts');
        return [...ride.tiles.values()].flatMap((q) =>
          q.far ? [[q.far.geometry.uuid, q.far.material === mPaint]] : [],
        );
      }),
    city = () => cityOf(page),
    // Waits until all of them do, or none does.
    wearing = async (page, yes) => {
      for (let n = 0; n < 100; n++) {
        const all = await cityOf(page);
        if (all.length && all.every((c) => c[1] === yes)) return;
        await page.waitForTimeout(200);
      }
      assert.fail(`not every square ${yes ? 'is colored' : 'has its own colors'}`);
    },
    // How much of the picture is the pale yellow of the oldest homes, in thousandths. What counts in the end is what one sees.
    yellow = async (page) => {
      const png = (await page.screenshot()).toString('base64');
      return page.evaluate(async (png) => {
        const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0)),
          picture = await createImageBitmap(new Blob([bytes])),
          c = new OffscreenCanvas(picture.width, picture.height),
          g = c.getContext('2d');
        g.drawImage(picture, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4)
          if (d[i] > 150 && d[i + 1] > 150 && d[i] - d[i + 2] > 45 && Math.abs(d[i] - d[i + 1]) < 25) n++;
        return Math.round((n * 4000) / d.length);
      }, png);
    };
  const ids = (list) => list.map((c) => c[0]),
    pick = (name) => page.getByRole('radio', { name, exact: false }),
    badge = () => page.locator('#filt b'),
    start = await city();

  await t.test('homes sold show at the start, and nothing is fetched for the rest', async () => {
    assert.ok(!asked.some((p) => /over-homes|home-lens|\.facts\./.test(p)));
    assert.equal(await badge().isVisible(), false);
    await page.click('#filt');
    await page.waitForFunction(() => document.querySelector('#filter [value=year]')?.disabled === false, null, {
      timeout: 20000,
    });
    assert.ok(await pick('Sold price and when').isChecked());
    assert.ok(await page.getByRole('button', { name: 'Back to the start' }).isDisabled());
    assert.match(await page.textContent('#filter'), /Not in the open records here: .*bedrooms/);
  });
  await t.test('a choice colors the same meshes, with a legend and labels', async () => {
    await pick('Year built').check();
    await wearing(page, true);
    assert.deepEqual(ids(await city()).toSorted(), ids(start).toSorted(), 'no square was built again');
    assert.equal(await badge().textContent(), '1');
    assert.equal(await page.getAttribute('#filt', 'aria-label'), 'What shows over homes, 1 changed');
    await page.click('#filter .shut');
    assert.match(await page.textContent('#overkey'), /^Year built.*Before 1940.*2015 on.*Not known$/);
    await page.evaluate(() => Object.assign(ride.me, { z: 60, vz: 0, held: true }));
    await page.waitForTimeout(1500); // the houses close by are made with more detail now, and take their color too
    const much = await yellow(page);
    assert.ok(much > 40, `${much} thousandths of the picture are yellow`);
    await page.waitForFunction(() => document.querySelectorAll('.pin.over').length > 0, null, { timeout: 20000 });
    const labels = await page.locator('.pin.over b').allTextContents();
    assert.ok(labels.length <= 8 && labels.every((l) => /^(1924|2016)$/.test(l)), labels.join());
  });
  await t.test('a click on a label opens the card of that home', async () => {
    await page.evaluate(() => document.querySelector('.pin.over').click());
    await page.waitForSelector('#home:not([hidden])', { timeout: 20000 });
    await page.keyboard.press('Escape');
  });
  await t.test('narrowing it down leaves the newer ones, and the count says how many', async () => {
    await page.click('#filt');
    await page.getByLabel('Year built, lowest').selectOption('2000');
    await page.waitForFunction(() =>
      /^[\d,]+ of [\d,]+ homes around you$/.test(document.querySelector('#filter .n').textContent),
    );
    const [n, all] = (await page.textContent('#filter .n')).replaceAll(',', '').match(/\d+/g).map(Number);
    assert.ok(n > 0 && n < all * 0.45, `${n} of ${all}`);
    assert.equal(await badge().textContent(), '2');
    await page.click('#filter .shut');
    await page.waitForFunction(
      () => [...document.querySelectorAll('.pin.over b')].every((b) => b.textContent === '2016'),
      null,
      { timeout: 20000 },
    );
  });
  const link = await page.evaluate(async () => {
    const { choiceLink } = await import('/src/share.ts'),
      { ui } = await import('/src/config.ts');
    return choiceLink(ui);
  });
  await t.test('it is still there after the page is loaded again', async () => {
    await page.reload();
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    await page.waitForSelector('#overkey:not([hidden])', { timeout: 20000 });
    assert.match(await page.textContent('#overkey'), /^Year built.*All others$/);
    assert.equal(await badge().textContent(), '2');
  });
  await t.test('back to the start gives the city its own colors back', async () => {
    await wearing(page, true);
    await page.click('#filt');
    await page.getByRole('button', { name: 'Back to the start' }).click();
    await wearing(page, false);
    assert.ok(await page.evaluate(() => [...ride.tiles.values()].every((q) => !q.far?.geometry.attributes.aP)));
    assert.equal(await badge().isVisible(), false);
    assert.ok(await page.locator('#overkey').isHidden());
  });
  await t.test('a shared link shows the same to someone else, and leaves their own choice alone', async () => {
    assert.equal(link, '&show=year&only=year.2000.');
    const other = await visit(),
      theirs = await open(other, DENVER + link);
    await theirs.waitForSelector('#overkey:not([hidden])', { timeout: 20000 });
    assert.match(await theirs.textContent('#overkey'), /^Year built/);
    assert.ok(!theirs.url().includes('show='), theirs.url());
    await theirs.reload();
    await theirs.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    assert.equal(await theirs.locator('#filt b').isVisible(), false);
    await other.close();
  });
  await t.test('a phone colors them too', async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
      there = await open(phone, DENVER);
    await there.evaluate(() => Object.assign(ride.me, { z: 60, vz: 0, held: true }));
    await there.waitForTimeout(1500);
    const before = await yellow(there);
    await there.tap('#filt');
    await there.waitForFunction(() => document.querySelector('#filter [value=year]')?.disabled === false);
    await there.getByRole('radio', { name: 'Year built' }).check();
    await there.tap('#filter .shut');
    await wearing(there, true);
    await there.waitForTimeout(500);
    const after = await yellow(there);
    assert.ok(after > before + 30, `${before} and then ${after} thousandths are yellow`);
    await phone.close();
  });
  await t.test('a place without records says why, and offers what it has', async () => {
    const other = await visit(),
      there = await open(other, '?town=20135&near=38.4528,-99.9057');
    await there.click('#filt');
    await there.waitForFunction(() => /No open tax records/.test(document.querySelector('#filter')?.textContent ?? ''));
    const row = (id) => there.locator(`#filter .pick:has([value=${id}])`);
    assert.match(await row('sold').textContent(), /No public sales records here yet/);
    assert.match(await row('work').textContent(), /No road data here yet|Add a place first/);
    for (const id of ['sold', 'year', 'size', 'firsts']) assert.ok(await row(id).locator('input').isDisabled(), id);
    assert.ok(await row('none').locator('input').isEnabled());
    assert.equal(await there.locator('#filter .f').count(), 0, 'and no filter that could do nothing');
    await other.close();
  });
  assert.deepEqual(errors, []);
});
