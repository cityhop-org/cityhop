// In every panel and window, at three sizes: rows that belong together begin at the same place and not before the title, nothing is cut off or
// sticks out, and a finger can hit what there is to press. It measures what is on the screen, see tools/edges.mjs, so a new part of a panel is
// tested by itself. A new panel gets a line in SHOW.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { edges } from '../../tools/edges.mjs';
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
  SIZES = { desktop: [1280, 720], laptop: [1024, 768], phone: [390, 844] },
  // A suburb with real files of few kinds, so the list of what is not there is long.
  AT = '?town=06073&near=32.9935,-117.2600',
  { start } = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'tests/fixtures/counties/06073.json.gz')))),
  MAPS = {
    source: 'Made-up maps',
    url: 'https://example.org/',
    licence: 'CC0',
    licence_url: 'https://example.org/cc0',
  },
  // Flood zones and wildfire of every kind, for the longest legend below the small map.
  RISK = {
    flood: { ...MAPS, published: '2026-03-04', mapped: 'all', error: 5, zones: [], lines: [] },
    fire: {
      ...MAPS,
      ...{ made: '2024', land: '2022', cell: 240 },
      ...{ x: Math.round(start[0]) - 2400, y: Math.round(start[1]) + 2400 },
      rows: Array(20).fill('01234-'.repeat(4).slice(0, 20)),
    },
  },
  STORED = ['Streets and buildings', 'Aerial photos', "What's nearby"],
  RUN = { start: '2027-01-08T08:41:00Z', seconds: 95, counties: 9, files: 9, bytes: 4.2e6, newest: null, next: null },
  STATUS = {
    jobs: {
      made: RUN.start,
      jobs: [
        { name: 'Homes sold, upload', runs: [{ ...RUN, ok: true, reason: null }] },
        { name: 'Size, rooms and year built', runs: [{ ...RUN, ok: false, reason: 'a source did not answer' }] },
      ].map((j, i) => ({ id: `job${i}`, where: 'On GitHub', old_after: null, ...j })),
    },
    storage: { made: RUN.start, kinds: STORED.map((name) => ({ name, files: 103072, bytes: 25904691569 })) },
    live: {
      online: 1234,
      today: 12345,
      month: 234567,
      since: '2027-01-02',
      states: [
        ['36', 4321],
        ['32', 210],
      ],
      connected: true,
      cloud: {
        at: RUN.start,
        requests: 99999,
        reads: 1234567,
        writes: 159356,
        files: 213636,
        bytes: 29305204892,
      },
    },
  };
// How each of them is opened, in the page, and what is there once it has its contents.
const press = (id) => (page) => page.evaluate((id) => document.getElementById(id).click(), id),
  home = (page) => page.evaluate(async () => (await ride.homes()).nearest()),
  SHOW = {
    '#set': { open: press('menu'), ready: '#set.open', close: press('menu') },
    '#layered': { open: press('lay'), ready: '#layered .missing li' },
    '#filter': { open: press('filt'), ready: '#filter:not([hidden])' },
    '#weather': { open: press('sky'), ready: '#weather:not([hidden])' },
    // The tab about this ride with X-ray on, and then the one about the whole site with all its parts unfolded.
    '#debug': {
      open: async (page) => {
        await press('dbg')(page);
        await page.click('#debug .on');
      },
      ready: '#riding .near li',
    },
    '#debug:not([hidden])': {
      open: async (page) => {
        await press('live')(page);
        await page.waitForSelector('#numbers[data-ready]');
        await page.evaluate(() => document.querySelectorAll('#numbers details').forEach((d) => (d.open = true)));
      },
      ready: '#numbers .lines li',
    },
    '#home': { open: home, ready: '#home .near li' },
    '#mine': { open: (page) => home(page).then(() => page.click('#home .own')), ready: '#mine:not([hidden])' },
    '#saved': {
      open: async (page) => {
        await home(page);
        await page.click('#home .save:not(.on)');
        await press('saves')(page);
      },
      ready: '#saved li',
    },
    '#about': { open: press('how'), ready: '#about[open]' },
    '#covers': { open: press('cover'), ready: '#covers .usmap' },
    '#custom': { open: press('cust'), ready: '#custom[open] fieldset' },
  };
let server, browser;
test.before(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      status = /^\/us\/status\/(\w+)\.json$/.exec(path)?.[1],
      risk = /^\/data\/us\/06073\.(flood|fire)\.json\.gz$/.exec(path)?.[1],
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/us/')
            ? join(ROOT, 'tests/fixtures/counties', path.slice(9))
            : join(ROOT, 'web', path);
    if (risk) return res.writeHead(200).end(JSON.stringify(RISK[risk]));
    if (STATUS[status]) return res.writeHead(200).end(JSON.stringify(STATUS[status]));
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    const all = read(file),
      part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    res
      .writeHead(part ? 206 : 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
      .end(part ? all.subarray(+part[1], +part[2] + 1) : all);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  browser = await chromium.launch({
    channel: CHANNEL,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
});
test.after(async () => {
  await browser?.close();
  server?.close();
});
for (const [name, [width, height]] of Object.entries(SIZES))
  test(`every panel and window is laid out well, ${name}`, async () => {
    const page = await browser.newPage({ viewport: { width, height } }),
      wrong = [];
    await page.goto(`http://127.0.0.1:${server.address().port}/${AT}`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    for (const [box, { open, ready, close }] of Object.entries(SHOW)) {
      await open(page);
      await page.waitForSelector(ready, { state: 'attached', timeout: 20000 });
      await page.waitForTimeout(400);
      // The window with tabs: each of them.
      const tabs = await page.locator(`${box} [role=tab]`).count();
      for (let i = 0; i < Math.max(1, tabs); i++) {
        if (tabs) {
          await page.evaluate(([b, i]) => document.querySelectorAll(`${b} [role=tab]`)[i].click(), [box, i]);
          await page.waitForTimeout(300);
        }
        const found = await page.evaluate(edges, [box, name === 'phone']);
        wrong.push(...found.map((w) => `${box}${tabs ? `, tab ${i + 1}` : ''}: ${w}`));
      }
      if (close) await close(page);
      else
        await page.evaluate((b) => {
          const e = document.querySelector(b);
          if (e instanceof HTMLDialogElement) e.close();
          else e.querySelector('.shut').click();
        }, box);
    }
    assert.deepEqual(wrong, []);
    await page.close();
  });

// What is always on the screen, and each panel beside it, with everything switched on that adds something: the speed graph, the legend of what
// shows over homes, and that of flood and fire.
const ALWAYS = ['hud', 'go', 'set', 'map', 'by', 'corner', 'overkey', 'fly', 'pull', 'sky', 'compass'],
  ASIDE = { lay: 'layered', filt: 'filter', sky: 'weather', dbg: 'debug' };
for (const [name, [width, height]] of Object.entries(SIZES))
  test(`nothing lies over something else, ${name}`, async () => {
    const phone = name === 'phone',
      page = await browser.newPage({ viewport: { width, height }, hasTouch: phone, isMobile: phone }),
      wrong = [],
      look = (what, aside) =>
        page
          .evaluate(
            ([ids, aside]) => {
              const all = [...ids, aside]
                  .map((id) => document.getElementById(id))
                  .filter((e) => e?.checkVisibility({ opacityProperty: true, visibilityProperty: true })),
                box = (e) => e.getBoundingClientRect(),
                over = [];
              for (const [i, a] of all.entries()) {
                const p = box(a);
                if (p.left < -1 || p.right > innerWidth + 1 || p.top < -1 || p.bottom > innerHeight + 1)
                  over.push(`${a.id} goes off the screen`);
                for (const b of all.slice(i + 1)) {
                  const q = box(b),
                    w = Math.min(p.right, q.right) - Math.max(p.left, q.left),
                    h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
                  if (w > 1 && h > 1 && !a.contains(b) && !b.contains(a))
                    over.push(`${a.id} and ${b.id} by ${Math.round(w)} x ${Math.round(h)} px`);
                }
              }
              return over;
            },
            [ALWAYS, aside],
          )
          .then((o) => wrong.push(...o.map((t) => `${what}: ${t}`)));
    await page.goto(`http://127.0.0.1:${server.address().port}/${AT}`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    for (const hud of ['compact', 'full']) {
      await page.evaluate(
        (hud) =>
          import('/src/config.ts').then((m) =>
            m.setConfig({
              hud,
              graph: true,
              show: 'size',
              off: m.ui.off.filter((id) => !['flood', 'fire'].includes(id)),
            }),
          ),
        hud,
      );
      await page.waitForSelector('#map .risk-key li + li', { state: 'attached', timeout: 20000 });
      await page.waitForSelector('#overkey span', { state: 'attached', timeout: 20000 });
      await page.waitForTimeout(600);
      await look(`${hud}, riding`);
      if (!phone || hud === 'compact')
        for (const [button, id] of Object.entries(ASIDE)) {
          await press(button)(page);
          await page.waitForSelector(`#${id}:not([hidden])`);
          await page.waitForTimeout(400);
          await look(`${hud}, with ${id}`, id);
          await page.click(`#${id} .shut`);
        }
    }
    assert.deepEqual(wrong, []);
    await page.close();
  });
