// Landmarks made by hand, in the piece of San Diego County that is in the repository. Nothing of ours stands there, so the list is made up here:
// a pyramid in place of one of its buildings, and a wheel where the map has none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, statSync } from 'node:fs';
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
  };
const HIGH = 60;
const recipes = ([a, b]) => [
  {
    ...{ id: 'a', name: 'Glass pyramid', at: a, turn: 0, colors: ['#333333'], light: ['#ffffff'] },
    ...{ shape: { is: 'pyramid', half: 30, high: HIGH, beam: 200 }, size: { from: 'scan', year: 2022 } },
  },
  {
    ...{ id: 'b', name: 'Big wheel', at: b, open: true, turn: 0, colors: ['#eeeeee'], light: ['#ff0000'] },
    shape: { is: 'wheel', hub: 40, rim: 30, cabins: { count: 12, at: 33, r: 2, first: 0 }, axle: 8, feet: [3, 12] },
    size: { from: 'map' },
  },
];
test('a landmark made by hand stands in place of its block, and is only loaded near one', async (t) => {
  let spots = null; // until it is known the real list is handed out
  const asked = new Set();
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/us/')
            ? join(ROOT, 'tests/fixtures/counties', path.slice(9))
            : join(ROOT, 'web', path);
    asked.add(path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    const made = spots && path === '/src/landmark-list.ts',
      all = made ? Buffer.from(`export const LANDMARKS=${JSON.stringify(recipes(spots))}`) : read(file),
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
    visit = async () => {
      const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript(() =>
        localStorage.setItem(
          'city-ride-ui',
          JSON.stringify({ v: 3, traffic: false, real: false, hour: 13, weather: 'clear' }),
        ),
      );
      await page.goto(`http://127.0.0.1:${server.address().port}/?town=06073&near=32.9935,-117.2600`);
      await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
      return page;
    };
  const far = await visit();
  for (let i = 0; i < 100 && !asked.has('/src/landmark-list.ts'); i++) await far.waitForTimeout(100);
  assert.ok(asked.has('/src/landmark-list.ts'), 'the small list comes after the start');
  await far.waitForTimeout(1500);
  assert.ok(!asked.has('/src/landmarks.ts'), 'what draws them stays away where there is none');
  // A building of some size close by, and a spot without one.
  spots = await far.evaluate(async () => {
    const { toLatLon } = await import('/src/geo.ts'),
      { under } = await import('/src/landmarks.ts'),
      { me } = ride,
      t = ride.tiles.get(`${Math.floor(me.x / 512)}_${Math.floor(me.y / 512)}`),
      size = (P) => Math.max(...P.map((p) => p[0])) - Math.min(...P.map((p) => p[0])),
      mid = (P) => [0, 1].map((i) => P.reduce((s, p) => s + p[i], 0) / P.length),
      P = t.outlines
        .filter((P, n) => P && under(t, ...mid(P)) === n)
        .filter((P) => mid(P).every((v) => v > 60 && v < 450))
        .sort((a, b) => size(b) - size(a))[0],
      [x, y] = mid(P);
    let free = null;
    for (let u = 60; u < 450 && !free; u += 15)
      for (let v = 60; v < 450 && !free; v += 15)
        if (under(t, u, v) < 0 && Math.hypot(u - x, v - y) > 120) free = [u, v];
    return [[x, y], free].map(([u, v]) => toLatLon(t.i * 512 + u, t.j * 512 + v));
  });
  await far.close();
  const page = await visit();
  const stands = () =>
    page.waitForFunction(
      () => {
        for (const t of ride.tiles.values())
          for (const [n, q] of t.parts?.of ?? [])
            if (q.made) return { k: `${t.i}_${t.j}`, n, things: t.parts.things.length, top: q.walls.at(-1).top };
        return null;
      },
      null,
      { timeout: 30000 },
    );
  const it = await (await stands()).jsonValue();
  const left = () =>
    page.evaluate(({ k, n }) => {
      const t = ride.tiles.get(k),
        i = t.items.find((i) => i.n === n);
      return [...t.far.geometry.index.array.slice(i.start, i.start + i.count)].filter((v) => v).length;
    }, it);
  assert.equal(it.things, 1, 'the wheel too');
  assert.equal(await left(), 0, 'the block is gone');
  await page.waitForFunction(() => ride.parts.sinking() === 0, null, { timeout: 20000 });

  const at = await page.evaluate(async (ll) => (await import('/src/geo.ts')).toLocal(...ll), spots[0]);
  // From the side: its point is met high up, above it there is nothing.
  const met = await page.evaluate(
    async ({ at: [x, y], top }) => {
      const { hit, thingAt } = await import('/src/homes.ts'),
        look = (h) => hit([x - 200, y, h], [1, 0, 0])?.n ?? null;
      return { high: look(top - 3), over: look(top + 4), no: thingAt([x - 200, y, top + 4], [1, 0, 0]).made };
    },
    { at, top: it.top },
  );
  assert.deepEqual([met.high, met.over, met.no], [it.n, null, null]);
  // A rider stops at its side.
  const held = await page.evaluate(async ([x, y]) => {
    const { slide, around } = await import('/src/walls.ts'),
      z = (await import('/src/world.ts')).at(x - 45, y);
    let p = [x - 45, y];
    for (let i = 0; i < 80; i++) {
      const to = [p[0] + 0.5, y];
      p = slide(p, to, [...around(ride.tiles, ...p, ...to)], z);
    }
    return p[0] - x;
  }, at);
  assert.ok(held < -24 && held > -40, `${held} m from its middle`);
  // X-ray says what it is.
  const facts = await page.evaluate(
    async ({ at: [x, y], top, wheel }) => {
      const { xray } = await import('/src/xray.ts'),
        { toLocal } = await import('/src/geo.ts'),
        { Scene } = await import('/vendor/three.module.min.js'),
        scene = new Scene(),
        eye = xray(scene, ride.me),
        [u, v] = toLocal(...wheel),
        z = (await import('/src/world.ts')).at(u, v);
      const say = (ray) => {
        for (let n = 0; n < 200 && !eye.ask(ray); n++) scene.onBeforeRender();
        const a = eye.ask(ray);
        scene.onAfterRender();
        return a && [a.title, ...a.facts.map((f) => `${f.what}: ${f.value}, ${f.date ?? f.by}`)].join('; ');
      };
      await eye.learn();
      eye.show(true);
      const out = [
        say({ from: [x - 60, y, top - 3], way: [1, 0, 0] }),
        say({ from: [u - 60, v, z + 40], way: [1, 0, 0] }),
      ];
      eye.show(false);
      return out;
    },
    { at, top: it.top, wheel: spots[1] },
  );
  assert.match(facts[0], /^Glass pyramid;.*Shape: Made by hand.*Size: As in the scan, Scanned in 2022/);
  assert.match(facts[1], /^Big wheel; Shape: Made by hand.*Size: As on the map, OpenStreetMap/);
  // Switched off the block is back, and on again it is not.
  const turn = (yes) =>
    page.evaluate(async (yes) => {
      (await import('/src/sources.ts')).turn('landmarks', yes);
    }, yes);
  await turn(false);
  assert.ok((await left()) > 0);
  await turn(true);
  assert.equal(await left(), 0);
  // It is there from the first moment of a square that comes later.
  const later = await page.evaluate(async ({ k }) => {
    const t = ride.tiles.get(k);
    t.stale = true;
    await new Promise((ok) => {
      const look = () => (ride.tiles.get(k) === t ? requestAnimationFrame(look) : ok());
      look();
    });
    return { made: [...ride.tiles.get(k).parts.of.values()].some((q) => q.made), sinking: ride.parts.sinking() };
  }, it);
  assert.deepEqual(later, { made: true, sinking: 0 });
  assert.deepEqual(errors, []);
});
