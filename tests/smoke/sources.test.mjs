// A source that is off must cost nothing: no request at all. Tries every source that has a file of its own, in New York and in San Diego
// County, and then switches each one on while riding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { read } from '../../tools/ts.mjs';
import { LINES, SOURCES, sourceOf } from '../../web/src/sources.ts';

const ROOT = join(import.meta.dirname, '../..'),
  TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.ts': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.css': 'text/css',
  };
const PLACES = {
  'New York': ['', (s) => s.town],
  'San Diego County': ['?town=06073&near=32.9935,-117.2600', (s) => s.file],
};
test('a source that is off is never asked for', async (t) => {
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
  const ids = SOURCES.filter((s) => !s.base).map((s) => s.id);
  for (const [name, [query, has]] of Object.entries(PLACES)) {
    // Homes sold in New York come inside the squares, so there is no file to ask for.
    const filed = SOURCES.filter((s) => !s.base && has(s) && !(name === 'New York' && s.id === 'sold')).map(
      (s) => s.id,
    );
    // enough: what it waits for. Of what must not come there is nothing to wait for, so then it takes the time in which everything comes.
    const open = async (off, enough) => {
      const page = await browser.newPage({ viewport: { width: 1000, height: 800 } }),
        asked = [],
        code = [],
        errors = [];
      page.on('request', (r) => {
        if (/\/data\//.test(r.url())) asked.push(sourceOf(new URL(r.url()).pathname));
        if (/\/border-lines\.ts/.test(r.url())) code.push(r.url());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript((o) => {
        if (!localStorage.getItem('city-ride-ui'))
          localStorage.setItem('city-ride-ui', JSON.stringify({ off: o, v: 6 }));
      }, off);
      await page.goto(`http://127.0.0.1:${server.address().port}/${query}`);
      await page.waitForFunction(
        () => window.ride?.stats?.().firstMs > 0 && [...ride.tiles.values()].every((q) => q.g),
        null,
        { timeout: 60000 },
      );
      for (let i = 0; enough && i < 200 && !enough(asked, code); i++) await page.waitForTimeout(100);
      if (!enough) await page.waitForTimeout(4500); // the last ones come three seconds after the start
      return { page, asked, code, errors };
    };
    const everything = await open([], (asked, code) => code.length && filed.every((id) => asked.includes(id)));
    await everything.page.close(); // two pages that draw at the same time take twice as long
    const bones = await open(ids);
    for (const id of filed) {
      assert.ok(everything.asked.includes(id), `${name}: ${id} was not asked for while on, so this test shows nothing`);
      assert.ok(!bones.asked.includes(id), `${name}: ${id} is off and was asked for`);
    }
    assert.deepEqual(everything.errors, []);
    // Switched on while riding, each asks for its own file and for no other source's.
    const { page, asked, code, errors } = bones,
      settled = () =>
        page.waitForFunction(() => [...ride.tiles.values()].every((q) => q.g && !q.stale), null, { timeout: 60000 });
    await page.evaluate(() => document.querySelector('#cover').click());
    await page.waitForSelector('.sources');
    const low = await page.evaluate(() => ride.stats());
    // The lines mostly come from files that are there anyway. What they do not ask for while off is their code.
    assert.equal(everything.code.length, 1, `${name}: the lines are on and did not come`);
    assert.deepEqual(code, [], `${name}: the lines are off and their code was asked for`);
    for (const id of LINES.filter((l) => !filed.includes(l))) {
      const before = asked.length;
      await page.click(`#src-${id}`);
      for (let i = 0; i < 80 && !code.length; i++) await page.waitForTimeout(100);
      assert.equal(code.length, 1, `${name}: ${id} was switched on and did not come`);
      await page.click(`#src-${id}`);
      assert.deepEqual(
        asked.slice(before).filter((i) => filed.includes(i)),
        [],
        `${name}: switching ${id} on asked for another source`,
      );
    }
    for (const id of filed) {
      const before = asked.length;
      await page.click(`#src-${id}`);
      for (let i = 0; i < 80 && !asked.slice(before).includes(id); i++) await page.waitForTimeout(100);
      await settled();
      const now = new Set(asked.slice(before));
      assert.ok(now.has(id), `${name}: ${id} was switched on and not asked for`);
      for (const other of filed)
        if (other !== id) assert.ok(!now.has(other), `${name}: switching ${id} on asked for ${other}`);
    }
    await page.click('#covers button:has-text("Everything")');
    await settled();
    await page.waitForTimeout(1500);
    const high = await page.evaluate(() => ride.stats());
    await page.click('#covers button:has-text("Only the bones")');
    await settled();
    await page.waitForTimeout(1500);
    const again = asked.length,
      last = await page.evaluate(() => ride.stats());
    // The test piece of San Diego County has no street objects near the start, and the tree models are shared and stay. So there, only growth counts.
    if (name === 'New York')
      assert.ok(
        high.shapes > last.shapes,
        `${name}: ${high.shapes} shapes with everything on, still ${last.shapes} with only the bones`,
      );
    assert.ok(
      last.shapes <= low.shapes * 1.1 + 20,
      `${name}: ${low.shapes} shapes at first, ${last.shapes} after all was on and off again`,
    );
    await page.waitForTimeout(1000);
    assert.deepEqual(
      asked.slice(again).filter((i) => filed.includes(i)),
      [],
    );
    assert.deepEqual(errors, []);
    t.diagnostic(
      `${name}: shapes ${low.shapes} > ${high.shapes} > ${last.shapes}, pictures ${low.pictures} > ${high.pictures} > ${last.pictures}`,
    );
    await page.close();
  }
});
