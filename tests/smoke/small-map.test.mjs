// The small map: wherever you ride, you are on it with streets around you, in all three views, and it keeps its place on the screen.
// It reads the pixels of the map itself, which is drawn without the graphics chip, so they are the same everywhere.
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
  };
// Yesterday's small map, as a browser may have kept it: Midtown only, while the city goes on to the north and the south.
const MIDTOWN = [-2032, -2507, 1372, 1897];
function midtown(file) {
  const map = JSON.parse(gunzipSync(file)),
    within = (line) => {
      let x = 0,
        y = 0;
      for (let i = 0; i < line.length; i += 2) {
        x += line[i];
        y += line[i + 1];
        if (x < MIDTOWN[0] || y < MIDTOWN[1] || x > MIDTOWN[2] || y > MIDTOWN[3]) return false;
      }
      return true;
    };
  return gzipSync(JSON.stringify({ ...map, main: map.main.filter(within), side: map.side.filter(within) }));
}
let browser,
  old = false,
  asked = '';
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x'),
    path = url.pathname,
    file =
      path === '/'
        ? join(ROOT, 'web/index.html')
        : path.startsWith('/data/us/')
          ? join(ROOT, 'tests/fixtures/lines', path.slice(9))
          : path.startsWith('/data/')
            ? join(ROOT, 'public-data', path.slice(6))
            : join(ROOT, 'web', path);
  if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  const type = TYPES[extname(file)] ?? 'application/octet-stream',
    body = extname(file) === '.ts' ? read(file) : readFileSync(file),
    map = path.endsWith('/minimap.json.gz');
  if (map) asked = url.search;
  res.writeHead(200, { 'content-type': type }).end(map && old ? midtown(body) : body);
});
test.before(async () => {
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
});
test.after(async () => {
  await browser?.close();
  server.close();
});
const visit = async (t, query = '') => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  t.after(() => page.close());
  // Nothing laid over the map, so that what is green is the rider and what is white is a street.
  await page.addInitScript(() =>
    localStorage.setItem('city-ride-ui', JSON.stringify({ v: 8, over: [], bigMap: true })),
  );
  await page.goto(`http://127.0.0.1:${server.address().port}/${query}`);
  await page.waitForFunction(
    () => window.ride?.stats?.().firstMs > 0 && document.querySelectorAll('#map .seg button').length,
    null,
    {
      timeout: 40000,
    },
  );
  return page;
};
const pick = (page, view) => page.click(`#map .seg button:has-text("${view}")`);
// Where the rider's dot is on the map, and how many pixels near it are part of a street.
const look = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('#map canvas'),
      r = c.width / c.clientWidth,
      { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height),
      dot = { n: 0, x: 0, y: 0 };
    const rgb = (x, y) => data.subarray((y * c.width + x) * 4, (y * c.width + x) * 4 + 4);
    // --brand, #7ee787 or close to it, where nothing shines through.
    const s = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
      want = [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) {
        const p = rgb(x, y);
        if (p[3] < 250 || want.some((v, i) => Math.abs(v - p[i]) > 12)) continue;
        dot.n++;
        dot.x += x;
        dot.y += y;
      }
    dot.x /= dot.n;
    dot.y /= dot.n;
    // Streets are light and without a colour, and lie in the open: the dot and its ray are left out.
    const light = (x, y) => {
      const [a, b, c, solid] = rgb(x, y);
      return solid > 70 && Math.min(a, b, c) > 110 && Math.max(a, b, c) - Math.min(a, b, c) < 40;
    };
    // near: pixels of streets close to the rider. tall: how many rows of the map have streets, more than a border or two.
    const count = (x0, x1, y) => {
      let n = 0;
      for (let x = Math.max(0, Math.ceil(x0)); x < Math.min(c.width, x1); x++)
        if (light(x, y) && Math.hypot(x - dot.x, y - dot.y) > 8 * r) n++;
      return n;
    };
    let streets = 0,
      tall = 0;
    for (let y = 0; y < c.height; y++) {
      if (Math.abs(y - dot.y) < 45 * r) streets += count(dot.x - 45 * r, dot.x + 45 * r, y);
      if (count(0, c.width, y) > 8 * r) tall++;
    }
    return {
      dot: dot.n / r / r,
      x: dot.x / r,
      y: dot.y / r,
      streets: streets / r / r,
      tall: tall / r,
      w: c.clientWidth,
      h: c.clientHeight,
    };
  });
const PLACES = {
  'Inwood, the north end': [4750, 13200],
  'the Battery, the south end': [-2500, -4700],
  'the Hudson side': [900, 5300],
  'the East River side': [3500, 3850],
};
async function everywhere(t, page) {
  for (const [name, [x, y]] of Object.entries(PLACES)) {
    await page.evaluate(([x, y]) => Object.assign(ride.me, { x, y, v: 0, z: 0, h: null }), [x, y]);
    await page.waitForFunction(([i, j]) => ride.tiles.get(`${i}_${j}`)?.g, [Math.floor(x / 512), Math.floor(y / 512)], {
      timeout: 20000,
    });
    for (const view of ['Near', 'City', 'County']) {
      await pick(page, view);
      await page.waitForTimeout(250); // it is painted a few times a second
      const m = await look(page),
        at = `${name}, ${view}: ${JSON.stringify(m)}`;
      assert.ok(m.dot > 25, `the rider is not on the map. ${at}`);
      assert.ok(m.x > 4 && m.y > 4 && m.x < m.w - 4 && m.y < m.h - 4, `the rider is cut off. ${at}`);
      assert.ok(m.streets > 60, `no streets around the rider. ${at}`);
      t.diagnostic(`${name}, ${view}: ${Math.round(m.streets)} pixels of streets`);
    }
  }
}
test('at every end of Manhattan you are on the small map, with streets around you', async (t) => {
  old = false;
  const page = await visit(t);
  await everywhere(t, page);
  assert.match(asked, /^\?\d+$/, 'its address changes when the city grows, so an old one is not used');
});
test('the same when the browser still has the small map from before the city grew', async (t) => {
  old = true;
  t.after(() => {
    old = false;
  });
  await everywhere(t, await visit(t));
});
// Brooklyn and the Bronx are counties without a town of their own in their small map, as they are parts of New York.
test('in a county without a town the City view shows the streets around you, not a small patch', async (t) => {
  const page = await visit(t, '?town=36047'),
    { cities, whole } = await page.evaluate(
      async () => (await (await import('/src/files.ts')).smallMap('36047')) ?? {},
    );
  assert.ok(whole && cities.every((c) => c[0] !== 'New York'), 'another kind of county, this tests nothing');
  // All nine squares of the piece of Brooklyn in tests/fixtures/lines: 1.5 km from top to bottom.
  await page.waitForFunction(() => ride.tiles.size > 8 && [...ride.tiles.values()].every((q) => q.g), null, {
    timeout: 30000,
  });
  await pick(page, 'City');
  await page.waitForTimeout(250);
  const m = await look(page);
  assert.ok(m.dot > 25, `the rider is not on the map: ${JSON.stringify(m)}`);
  assert.ok(m.tall > 0.4 * m.h, `streets on ${Math.round(m.tall)} of ${m.h} pixels from top to bottom`);
  t.diagnostic(`streets on ${Math.round(m.tall)} of ${m.h} pixels from top to bottom`);
});
test('the small map keeps its height and its place', async (t) => {
  const page = await visit(t),
    box = () =>
      page.evaluate(() => {
        const b = document.getElementById('map').getBoundingClientRect();
        return [Math.round(b.top), Math.round(b.height)];
      });
  await page.waitForFunction(() => document.querySelector('#map > span').textContent);
  await page.evaluate(() => document.getElementById('by').removeAttribute('open'));
  const was = await box();
  for (const view of ['Near', 'City', 'County']) {
    await pick(page, view);
    await page.waitForTimeout(150);
    assert.deepEqual(await box(), was, view);
  }
  await page.click('#map .over button:has-text("Prices")');
  await page.waitForTimeout(150);
  assert.deepEqual(await box(), was, 'with the colours of the prices under it');
  await page.evaluate(() => document.getElementById('by').setAttribute('open', ''));
  await page.waitForTimeout(150);
  assert.deepEqual(await box(), was, 'with the credits open');
  assert.ok(await page.isVisible('#credit'));
  await page.evaluate(() => document.querySelector('#map > span').replaceChildren());
  assert.deepEqual(await box(), was, 'without a name under it');
});
