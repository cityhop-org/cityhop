// Every window that is fetched on its first click must open, in New York and in a county. When one breaks, the game only says "reload".
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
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
const PLACES = { 'New York': '', 'San Diego County': '?town=06073&near=32.9935,-117.2600' };
// The button, and something that is only there once its window works.
const WINDOWS = {
  lay: '#layered input[type=checkbox]',
  filt: '#filter:not([hidden])',
  saves: '#saved:not([hidden]) .empty',
  sky: '#weather:not([hidden]) .kinds button',
  cover: '#covers .sources input',
};
// The game with the map files of the repository, in a browser that closes with the test.
async function play(t) {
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
    channel: 'chrome',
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
  return async (query) => {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 } }),
      errors = [],
      asked = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
    });
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await page.goto(`http://127.0.0.1:${server.address().port}/${query}`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    return { page, errors, asked };
  };
}
test('every window opens on the first click', async (t) => {
  const open = await play(t);
  for (const [name, query] of Object.entries(PLACES))
    for (const [button, inside] of Object.entries(WINDOWS)) {
      const { page, errors } = await open(query);
      await page.evaluate((id) => document.getElementById(id).click(), button);
      const opened = await page.waitForSelector(inside, { timeout: 8000 }).then(
        () => true,
        () => false,
      );
      assert.ok(opened, `${name}: #${button} did not open. ${errors.join(' | ')}`);
      // It stays open while riding, also after a click on a switch in it.
      if (button !== 'cover') {
        const panel = { lay: '#layered', filt: '#filter', saves: '#saved', sky: '#weather' }[button],
          choice = page.locator(`${panel} label:has(input[type=checkbox]):visible`).first();
        if (await choice.count()) await choice.click();
        const was = await page.evaluate(() => ride.me.dist);
        await page.keyboard.down('w');
        const rode = await page
          .waitForFunction((d) => ride.me.dist > d + 1, was, { timeout: 8000 })
          .then(
            () => true,
            () => false,
          );
        await page.keyboard.up('w');
        assert.ok(rode, `${name}: W does not ride while #${button} is open`);
        assert.ok(await page.isVisible(inside), `${name}: riding closed #${button}`);
      }
      assert.deepEqual(errors, [], `${name}: #${button}`);
      await page.close();
    }
});

test('time and weather change while riding, are kept, and nothing of the weather is asked for before', async (t) => {
  const open = await play(t),
    { page, errors, asked } = await open(''),
    of = (name) => asked.filter((p) => p.endsWith(`/${name}.ts`)).length,
    dressed = (yes) =>
      page.waitForFunction(
        (yes) =>
          import('/src/materials.ts').then((m) => m.mBuild.customProgramCacheKey().includes('in the weather') === yes),
        yes,
        { timeout: 20000 },
      ),
    kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('city-ride-ui')));
  await page.waitForFunction(() => window.ride.cars, null, { timeout: 30000 });
  await page.click('#sky');
  await page.waitForSelector('#weather:not([hidden])');
  await page.waitForTimeout(4500); // everything that comes by itself is here by then
  assert.deepEqual([of('weather'), of('weatherpanel')], [0, 1], 'the panel alone brings no weather');
  // The ride goes on while the slider moves.
  const box = await page.locator('#weather input').boundingBox();
  await page.keyboard.down('w');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2, { steps: 5 });
  const was = await page.evaluate(() => ride.me.dist);
  await page.waitForFunction((d) => ride.me.dist > d + 1, was, { timeout: 8000 });
  await page.mouse.up();
  await page.keyboard.up('w');
  assert.ok((await kept()).hour > 20, `${(await kept()).hour}`);
  assert.match(await page.getAttribute('#sky', 'aria-label'), /^Time and weather: \d+:\d\d pm, clear$/);
  await page.click('#weather button:has-text("Snow")');
  await dressed(true);
  assert.equal(of('weather'), 1);
  assert.equal((await kept()).weather, 'snow');
  // The time of the place, whatever the computer of the person playing says.
  await page.click('#weather .at button');
  const there = await page.evaluate(() => {
      const [h, m] = new Date()
        .toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' })
        .split(':');
      return +h * 60 + +m;
    }),
    set = Math.round((await kept()).hour * 60);
  assert.ok((there - set + 1440) % 1440 <= 1, `${set} is not ${there}`);
  await page.click('#weather button:has-text("Clear")');
  await dressed(false);
  assert.deepEqual(errors, []);
});
