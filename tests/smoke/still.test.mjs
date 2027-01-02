// Nothing on the screen may jump while the game loads. Chrome counts what moves that was there already: 0 is still, 0.1 is what it calls good.
// New York, a county and a phone, and with choices that someone made before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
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
  MOST = 0.002; // a number that gets wider beside its unit is less than this
const VISITS = {
  'New York': { size: [1280, 800] },
  'a low window': { size: [1280, 700] },
  'a county, large': { size: [1440, 1100], query: '?town=08031&spot=39.758500,-105.050000,270' },
  'a phone': { size: [390, 844] },
  'small panels and another look': {
    size: [1280, 800],
    ui: { v: 3, theme: 'simple', hud: 'compact', bigMap: false, compass: false },
  },
  'large panels': { size: [1440, 900], ui: { v: 8, hud: 'full', bigMap: true } },
  'no map and no prices': { size: [1280, 800], ui: { v: 3, minimap: false, prices: false, position: false } },
};
async function start(t) {
  // Each answer a little later, so that every step is painted.
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/us/')
            ? join(ROOT, 'tests/fixtures/lines', path.slice(9))
            : path.startsWith('/data/')
              ? join(ROOT, 'public-data', path.slice(6))
              : join(ROOT, 'web', path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    if (path === '/') {
      // In two pieces, cut after the panels, as a slow line or a busy machine does it. The first piece must not show panels of the wrong size.
      const html = readFileSync(file, 'utf8'),
        cut = html.indexOf('<script>still()');
      assert.ok(cut > 0);
      res.writeHead(200, { 'content-type': 'text/html' }).write(html.slice(0, cut));
      setTimeout(() => res.end(html.slice(cut)), 300);
      return;
    }
    setTimeout(() => {
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(read(file));
    }, 20);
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
  return { browser, url: `http://127.0.0.1:${server.address().port}/` };
}
test('the panels stand still while the game loads', async (t) => {
  const { browser, url } = await start(t);
  for (const [name, { size, query = '', ui }] of Object.entries(VISITS)) {
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
    await page.addInitScript((ui) => {
      if (ui) localStorage.setItem('city-ride-ui', JSON.stringify(ui));
      window.moved = [];
      const named = (n) => (n?.nodeType === 1 ? n : n?.parentElement)?.closest('[id]')?.id ?? 'something',
        box = (r) => [r.x, r.y, r.width, r.height].map(Math.round).join(',');
      new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          window.moved.push({
            much: e.value,
            what: e.sources.map((s) => `#${named(s.node)} ${box(s.previousRect)} > ${box(s.currentRect)}`).join('; '),
          });
      }).observe({ type: 'layout-shift', buffered: true });
    }, ui);
    await page.goto(url + query);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0 && window.ride.cars, null, { timeout: 60000 });
    await page.waitForTimeout(3000);
    const moved = await page.evaluate(() => window.moved),
      sum = moved.reduce((all, m) => all + m.much, 0);
    assert.ok(
      sum < MOST,
      `${name}: ${sum.toFixed(4)}\n${moved.map((m) => `${m.much.toFixed(4)} ${m.what}`).join('\n')}`,
    );
    t.diagnostic(`${name}: ${sum.toFixed(5)}`);
    await page.close();
  }
});

// The size of the readout and the small map: small for someone new, and a choice is kept. What was saved before version 8 holds every setting, so a
// size that was usual then is no choice.
test('the readout and the map start small, and keep the size someone chose', async (t) => {
  const { browser, url } = await start(t),
    desktop = [1440, 900],
    phone = [390, 844];
  for (const [what, size, ui, want] of [
    ['someone new', desktop, null, ['compact', false]],
    ['someone new on a phone', phone, null, ['compact', false]],
    [
      'the old usual sizes, saved with something else',
      desktop,
      { v: 6, hud: 'full', bigMap: true },
      ['compact', false],
    ],
    ['the same from the version with flood and fire', desktop, { v: 7, hud: 'full', bigMap: true }, ['compact', false]],
    ['a large one, chosen where small was usual', phone, { v: 6, hud: 'full', bigMap: false }, ['full', false]],
    ['a large map in a low window', [1280, 700], { v: 6, hud: 'full', bigMap: true }, ['compact', true]],
    ['no readout', desktop, { v: 6, hud: 'off', bigMap: false }, ['off', false]],
    ['chosen now', desktop, { v: 8, hud: 'full', bigMap: true }, ['full', true]],
  ]) {
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } }),
      shown = () =>
        page.evaluate(() => [
          document.documentElement.dataset.hud,
          document.getElementById('map').classList.contains('big'),
        ]);
    await page.addInitScript((ui) => {
      if (ui && !localStorage.length) localStorage.setItem('city-ride-ui', JSON.stringify(ui));
    }, ui);
    await page.goto(url, { waitUntil: 'commit' });
    await page.waitForFunction(() => document.documentElement.dataset.still === '');
    assert.deepEqual(await shown(), want, `${what}, before the code`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    assert.deepEqual(await shown(), want, what);
    if (what === 'someone new') {
      await page.click('#hudx');
      await page.click('#mapx');
      await page.reload();
      await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
      assert.deepEqual(await shown(), ['full', true], 'what + opened stays open');
    }
    await page.close();
  }
});

// Nothing of the readout or the map may change its size or its place during a ride, whatever there is to say. The real code says it: the streets
// get other names, and the rider other numbers.
const RIDES = [
  { name: 'A', v: 0, z: 0, a: 0, dist: 0 },
  { name: 'Via Felino', v: 4.47, z: 32.6, a: 5, dist: 1200 },
  { name: 'Southwest Martin Luther King Junior Memorial Boulevard North', v: 894, z: 3000, a: 5.5, dist: 1.5e6 },
  { name: '', v: -2, z: -85, a: 3.9, dist: 99999 },
];
test('the readout and the map keep their size while riding', async (t) => {
  const { browser, url } = await start(t),
    wrong = [];
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [390, 844],
    [360, 700],
  ])
    for (const hud of ['compact', 'full'])
      for (const units of ['mph', 'km/h']) {
        const page = await browser.newPage({ viewport: { width, height } }),
          seen = {};
        await page.addInitScript((ui) => localStorage.setItem('city-ride-ui', JSON.stringify(ui)), {
          v: 8,
          hud,
          units,
          bigMap: hud === 'full',
          graph: units === 'mph',
          traffic: false,
        });
        await page.goto(url);
        await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0 && window.ride.cars, null, {
          timeout: 60000,
        });
        await page.waitForTimeout(1500);
        for (const ride of RIDES) {
          const all = await page.evaluate(async (now) => {
            const me = window.ride.me,
              { x, y } = me,
              names = [...window.ride.tiles.values()].flatMap((t) => t.roads ?? []),
              { net } = await import('/src/net.ts');
            for (const road of names) road[0] = now.name;
            net.bytes = now.dist * 900;
            Object.assign(me, { held: true });
            for (const [k, v] of Object.entries({ x, y, v: now.v, z: now.z, a: now.a, dist: now.dist }))
              Object.defineProperty(me, k, { configurable: true, get: () => v, set() {} });
            await new Promise((done) => setTimeout(done, 1300));
            const box = (e) => {
                const r = e.getBoundingClientRect();
                return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 2) / 2);
              },
              out = {};
            for (const q of ['#hud', '#map', '#st', '#sp', '#data', '#pace', '#pace canvas', '#pace .paced', '#by']) {
              const e = document.querySelector(q);
              if (e?.checkVisibility()) out[q] = box(e).join();
            }
            // Of a number only where it begins, and that it ends before the next thing and inside its panel.
            const hudBox = document.getElementById('hud').getBoundingClientRect(),
              cut = [];
            for (const e of document.querySelectorAll('#sp>div')) {
              const r = e.getBoundingClientRect();
              if (!e.checkVisibility() || r.top > document.getElementById('sp').getBoundingClientRect().bottom - 4)
                continue;
              const b = e.querySelector('b');
              out['#' + b.id] = box(b).slice(0, 2).join();
              const end = Math.max(
                ...[...e.querySelectorAll('b,em')]
                  .filter((c) => c.checkVisibility())
                  .map((c) => c.getBoundingClientRect().right),
              );
              if (end > Math.min(r.right + 1, hudBox.right - 4))
                cut.push(`${e.textContent} is ${end - r.right} px too wide`);
            }
            const line = document.querySelector('#pace .paced'),
              said = line?.checkVisibility()
                ? [...line.children].filter(
                    (c) => c.getBoundingClientRect().top < line.getBoundingClientRect().bottom - 4,
                  )
                : [];
            for (const s of said)
              if (s.getBoundingClientRect().right > line.getBoundingClientRect().right + 0.5)
                cut.push(`"${s.textContent}" is cut`);
            if (line?.checkVisibility() && said.length < 2) cut.push('less than two things under the graph');
            return {
              out,
              cut,
              title: document.getElementById('st').title,
              text: document.getElementById('st').textContent,
            };
          }, ride);
          const at = `${width} px, ${hud}, ${units}, "${ride.name.slice(0, 12)}"`;
          for (const q of width < 390 ? ['#v', '#alt'] : ['#v', '#alt', '#dir'])
            if (!all.out[q]) wrong.push(`${at}: ${q} is out of sight`);
          wrong.push(...all.cut.map((c) => `${at}: ${c}`));
          assert.equal(all.text, ride.name || 'Unnamed road or path', 'the real code says the name');
          if (all.title !== all.text) wrong.push(`${at}: the tooltip says "${all.title}"`);
          for (const [q, b] of Object.entries(all.out))
            if ((seen[q] ??= b) !== b) wrong.push(`${at}: ${q} was ${seen[q]} and is ${b}`);
        }
        await page.close();
      }
  assert.deepEqual(wrong, []);
});
