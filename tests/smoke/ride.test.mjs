// Opens the viewer in the installed Chrome and rides: once in the made-up town, once in web/data when it has been built.
// data/spawn.json is never served here, so the private start point stays out of test runs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { read } from '../../tools/ts.mjs';

const ROOT = join(import.meta.dirname, '../..'),
  WEB = join(ROOT, 'web');
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.webp': 'image/webp',
};
const OPTIONAL =
  /\/data\/(?:nyc\/)?(spawn\.json|listings\.json|prices\.json\.gz|layers\.json\.gz|dates\.json\.gz|water\.json\.gz|objects\.json\.gz|roofs\.json\.gz|near\.json\.gz)$|\/data\/nyc\/(index|destinations)\.json\.gz$|\/us\/(streets|names)\//; // the viewer asks for these and copes without them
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

// Serves web/ with data/ taken from another folder, on a free port. Counts bytes sent; code is gzipped as a host would.
async function serve(data) {
  const sent = { bytes: 0 };
  const server = createServer((req, res) => {
    const path = normalize(new URL(req.url, 'http://x').pathname);
    const file =
      path === '/' ? join(WEB, 'index.html') : path.startsWith('/data/') ? join(data, path.slice(6)) : join(WEB, path);
    if (path.endsWith('/spawn.json') || !existsSync(file)) return res.writeHead(404).end();
    const type = TYPES[extname(file)] ?? 'application/octet-stream',
      text = /html|javascript|css/.test(type);
    const body = text ? gzipSync(read(file)) : readFileSync(file);
    sent.bytes += body.length;
    res.writeHead(200, { 'content-type': type, ...(text && { 'content-encoding': 'gzip' }) }).end(body);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    sent,
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function ride(t, data) {
  const server = await serve(data),
    page = await browser.newPage({ viewport: { width: 1000, height: 640 } }),
    errors = [];
  t.after(async () => {
    await page.close();
    server.close();
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !OPTIONAL.test(m.location().url)) errors.push(m.text());
  });
  const at = () => page.evaluate(() => ({ x: ride.me.x, y: ride.me.y, a: ride.me.a }));
  const search = async (text) => {
    if (!(await page.isVisible('#q'))) await page.click('#menu');
    await page.fill('#q', text);
    await page.click('#go button');
    await page.waitForFunction(() => {
      const l = document.getElementById('results'),
        p = l.querySelector('p');
      return l.hidden || (p && p.textContent !== 'Loading places');
    });
    return page.evaluate(() =>
      document.getElementById('results').hidden ? '' : document.querySelector('#results p').textContent,
    );
  };
  const hudShows = (id, text) =>
    page.waitForFunction(([i, s]) => document.getElementById(i).textContent.includes(s), [id, text], {
      timeout: 10000,
    });

  await t.test('tiles load, under 1 MB in total', async () => {
    await page.goto(server.url + '?town=local');
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 20000 });
    const bytes = server.sent.bytes,
      stats = await page.evaluate(() => ride.stats());
    t.diagnostic(
      `first load ${(bytes / 1e6).toFixed(2)} MB sent (map data ${(stats.firstBytes / 1e6).toFixed(2)} MB), ${stats.loaded} tiles, ${stats.firstMs} ms`,
    );
    assert.ok(stats.loaded > 0 && stats.tris > 1000, 'nothing was drawn');
    assert.ok(bytes < 1e6, `${bytes} bytes`);
  });
  await t.test('pressing Up moves the rider forward', async () => {
    const a = await at();
    await page.keyboard.down('ArrowUp');
    await page.waitForFunction(() => ride.me.dist > 2, null, { timeout: 10000 });
    await page.keyboard.up('ArrowUp');
    const b = await at();
    assert.ok((b.x - a.x) * Math.sin(a.a) + (b.y - a.y) * Math.cos(a.a) > 1);
  });
  // A street and a zip that this town really has.
  await t.test('a town of your own has no link to share', async () =>
    assert.equal(await page.isVisible('#share'), false),
  );
  const known = await page.evaluate(async () => {
    const { world } = await import('/src/world.ts'),
      { zipAt } = await import('/src/geo.ts'),
      streets = Object.entries(world.idx.streets);
    return {
      street: streets.at(-1)[0],
      zip: streets.map(([, s]) => zipAt(s[0], s[1])).find(Boolean),
      origin: world.idx.origin.join(', '),
    };
  });
  await t.test('search by street', async () => {
    assert.equal(await search(known.street.toLowerCase()), '');
    const [x, y] = await page.evaluate(async (n) => (await import('/src/world.ts')).world.idx.streets[n], known.street),
      me = await at();
    assert.ok(Math.hypot(me.x - x, me.y - y) < 5);
  });
  await t.test('search by zip', async () => {
    assert.equal(await search(known.zip), '');
    await hudShows('ll', `zip ${known.zip}`);
  });
  await t.test('search by coordinates', async () => {
    assert.equal(await search(known.origin), '');
    const me = await at();
    assert.ok(Math.hypot(me.x, me.y) < 5);
  });
  await t.test('bad searches explain themselves and do not move the rider', async () => {
    const a = await at();
    for (const text of ['no such street', '99999', '1, 1', '', '%$[('])
      assert.notEqual(await search(text), '', `"${text}" was accepted`);
    assert.deepEqual(await at(), a);
  });
  await t.test('a click on a home opens its card, a drag steers instead', async () => {
    // Stand in front of the nearest house, looking at it.
    const known = await page.evaluate(async () => {
      const { nearest } = await import('/src/homes.ts'),
        me = ride.me,
        q = nearest(me);
      if (!q) return false;
      const [x, y] = q.at,
        out = Math.max(q.x1 - q.x0, q.y1 - q.y0) / 2 + 14;
      Object.assign(me, { x, y: y - out, a: 0, v: 0, vz: 0, z: 0, h: null });
      return true;
    });
    assert.ok(known, 'no home near the start');
    await page.waitForTimeout(600);
    const spot = await page.evaluate(async () => {
      // a point on the screen where a home is
      const card = await ride.homes();
      for (let y = 300; y > 120; y -= 20)
        for (const x of [500, 460, 540, 620])
          if (document.elementFromPoint(x, y)?.tagName === 'CANVAS' && card.under(ride.sight(x, y))) return [x, y];
      return null;
    });
    assert.ok(spot, 'no home on screen');
    const a = await at();
    await page.mouse.click(...spot);
    await page.waitForSelector('#home:not([hidden])', { timeout: 10000 });
    assert.match(await page.textContent('#home .src'), /OpenStreetMap contributors/);
    assert.deepEqual(await at(), a, 'a click does not move the rider');
    await page.keyboard.press('Escape');
    assert.ok(!(await page.isVisible('#home')), 'Escape closes it');
    await page.mouse.move(...spot);
    await page.mouse.down();
    await page.mouse.move(spot[0] + 80, spot[1], { steps: 4 });
    await page.waitForTimeout(500);
    await page.mouse.up();
    assert.ok((await at()).a !== a.a, 'dragging steers');
    assert.ok(!(await page.isVisible('#home')), 'and opens nothing');
    await page.evaluate(() => Object.assign(ride.me, { v: 0 }));
    await page.keyboard.press('n');
    await page.waitForSelector('#home:not([hidden])', { timeout: 10000 });
    assert.equal(
      await page.evaluate(() => document.activeElement.id),
      'homet',
      'N opens the nearest home and moves the focus there',
    );
    await page.keyboard.down(' ');
    await page.waitForFunction(() => ride.me.z > 1, null, { timeout: 5000 }); // Space still jumps while the card's title has the focus
    await page.keyboard.up(' ');
    const up = await page.evaluate(() => {
      document.querySelector('#home .x').focus();
      Object.assign(ride.me, { z: 0, vz: 0 });
      return ride.me.z;
    });
    await page.keyboard.press(' ');
    assert.ok(!(await page.isVisible('#home')) && up === 0, 'and presses a button that has the focus');
    await page.keyboard.press('n');
    await page.waitForSelector('#home:not([hidden])');
    await page.keyboard.press('Escape');
  });
  await t.test('no console errors', () => assert.deepEqual(errors, []));
}

test('made-up town', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'city-ride-'));
  t.after(() => rmSync(folder, { recursive: true }));
  execFileSync('uv', ['run', 'python', 'tests/python/made_up_town.py', folder], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  await ride(t, join(folder, 'data'));
});
const built = existsSync(join(WEB, 'data/index.json.gz')) ? join(WEB, 'data') : join(ROOT, 'public-data'); // a fresh checkout has only the public maps
test(
  'town in web/data',
  { skip: !existsSync(join(built, 'index.json.gz')) && 'web/data is not built, run make build' },
  (t) => ride(t, built),
);

test(
  'a copied link opens at the same spot, looking the same way',
  { skip: !existsSync(join(built, 'nyc/index.json.gz')) && 'New York is not built, run make nyc' },
  async (t) => {
    const server = await serve(built),
      context = await browser.newContext({ viewport: { width: 1000, height: 640 } }),
      errors = [];
    t.after(async () => {
      await context.close();
      server.close();
    });
    // The real clipboard and share menu of this computer stay out of it.
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined });
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (s) => {
            if (window.refuse) throw Error('no');
            window.copied = s;
          },
        },
      });
    });
    const visit = async (query) => {
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(server.url + query);
      await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 20000 });
      return page;
    };
    const me = (page) => page.evaluate(() => ({ x: ride.me.x, y: ride.me.y, a: ride.me.a, z: ride.me.z }));
    const copy = async (page) => {
      await page.evaluate(() => {
        window.copied = '';
      });
      await page.click('#share');
      await page.waitForFunction(() => window.copied);
      return page.evaluate(() => window.copied);
    };
    const first = await visit('');
    await first.evaluate(() => Object.assign(ride.me, { x: ride.me.x + 7, y: ride.me.y - 5, a: -2, z: 0 }));
    const ground = await copy(first),
      from = await me(first);
    assert.match(ground, /\/\?town=nyc&spot=40\.\d{6},-73\.\d{6},245$/);
    await first.waitForFunction(() => document.getElementById('said').textContent.includes('Link copied'));
    await first.close(); // one city at a time, they all draw at once
    const there = await visit(ground.slice(server.url.length)),
      to = await me(there);
    assert.ok(Math.hypot(to.x - from.x, to.y - from.y) < 0.3, 'not the same spot');
    assert.ok(Math.cos(to.a - from.a) > 0.9998, 'not the same way');
    assert.equal(to.z, 0);
    assert.equal(new URL(there.url()).search, '');
    await there.close();
    // In the air you stay up there until you move.
    const up = await visit(ground.slice(server.url.length) + ',120');
    await up.waitForTimeout(700);
    assert.ok(Math.abs((await me(up)).z - 120) < 2, 'fell at once');
    await up.keyboard.press('6'); // the rocket falls, unless it was told to hover
    await up.keyboard.press('ArrowUp', { delay: 300 });
    await up.waitForFunction(() => ride.me.z < 110, null, { timeout: 10000 });
    // A refused clipboard leaves the link on screen.
    await up.evaluate(() => {
      window.refuse = true;
    });
    await up.click('#share');
    await up.waitForSelector('#said input');
    assert.match(await up.inputValue('#said input'), /spot=40/);
    await up.click('#said button');
    assert.equal(await up.isVisible('#said input'), false);
    await up.close();
    // Links that lead nowhere say so and start as usual; the older kind still lands.
    for (const bad of ['?spot=0,0,0', '?spot=40.74,x,1']) {
      const p = await visit(bad);
      assert.equal(await p.textContent('#st'), '5th Avenue');
      assert.match(await p.textContent('#said'), /does not lead to a spot/);
      await p.close();
    }
    const old = await me(await visit(`?at=${from.x.toFixed(2)},${from.y.toFixed(2)},1.5`));
    assert.ok(Math.hypot(old.x - from.x, old.y - from.y) < 0.1);
    assert.equal(old.a, 1.5);
    assert.deepEqual(errors, []);
  },
);

test(
  'New York opens first, beside Madison Square Park',
  { skip: !existsSync(join(built, 'nyc/index.json.gz')) && 'New York is not built, run make nyc' },
  async (t) => {
    const server = await serve(built),
      page = await browser.newPage({ viewport: { width: 1000, height: 640 } }),
      errors = [];
    t.after(async () => {
      await page.close();
      server.close();
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(server.url);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 20000 });
    assert.match(await page.title(), /New York/);
    assert.equal(await page.textContent('#st'), '5th Avenue');
    const firstLoad = server.sent.bytes;
    await page.keyboard.press('i');
    await page.waitForSelector('#about .street canvas', { timeout: 5000 }); // I opens How it works on the street
    await page.keyboard.press('i');
    assert.ok(!(await page.isVisible('#about')), 'and closes it');
    assert.ok(firstLoad < 1.2e6, `first load was ${firstLoad} bytes`);
    assert.deepEqual(errors, []);
  },
);
