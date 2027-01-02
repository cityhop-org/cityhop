// A click on a lit piece of wall opens that flat, and two flats on one floor lie beside each other. The buildings are New York's, found by
// their shape and never by a number, and the sales in them are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, statSync } from 'node:fs';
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
// Four flats on every third floor of each plain building of 30 to 90 m.
function madeUp(file) {
  const o = JSON.parse(gunzipSync(file));
  o.s = o.b.flatMap(([ht, kind, , line], n) => {
    if (kind !== 0 || ht < 300 || ht > 900 || line.length > 16) return [];
    const floors = Math.round(ht / 33),
      sales = [];
    for (let f = 2; f <= floors; f += 3)
      for (const [i, letter] of Array.from('ABCD').entries())
        sales.push([f + letter, f, 500 + f * 10 + i, `2026-0${1 + i}`]);
    return [[n, floors, sales]];
  });
  return gzipSync(JSON.stringify(o));
}
test('a click on a lit piece of wall opens that flat', async (t) => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file =
        path === '/'
          ? join(ROOT, 'web/index.html')
          : path.startsWith('/data/')
            ? join(ROOT, 'public-data', path.slice(6))
            : join(ROOT, 'web', path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    const all = /\/nyc\/-?\d+_-?\d+\.json\.gz$/.test(path) ? madeUp(read(file)) : read(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(all);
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
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/?town=nyc&spot=40.742440,-73.988940,28`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  await page.waitForFunction(() => [...ride.tiles.values()].filter((q) => q.soldMesh).length > 3, null, {
    timeout: 30000,
  });
  // Places in the air in front of two flats side by side on one wall, with nothing in between. Which ones there are depends on the squares
  // that came first.
  const places = await page.evaluate(async () => {
    const { hit } = await import('/src/homes.ts'),
      flats = [...ride.tiles.values()].flatMap((t) =>
        (t.sold ?? []).flatMap((s) => s.pieces.filter((p) => p.kind === 'flat').map((p) => ({ t, s, p }))),
      ),
      straight = flats.filter(({ p }) => p.paths.length === 1 && p.paths[0].points.length === 2);
    const way = ({ p }) => {
      const [a, b] = p.paths[0].points,
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
    };
    const spot = ({ t, p }) => {
      const [a, b] = p.paths[0].points;
      return [t.i * 512 + (a[0] + b[0]) / 2, t.j * 512 + (a[1] + b[1]) / 2, (p.low + p.high) / 2];
    };
    const sees = (from, o) => {
      const to = spot(o),
        d = to.map((v, i) => v - from[i]),
        l = Math.hypot(...d);
      return (
        hit(
          from,
          d.map((v) => v / l),
        )?.flat === o.p
      );
    };
    const { at } = await import('/src/world.ts'),
      found = [];
    for (const a of straight)
      for (const b of straight) {
        if (found.length > 15 || found.some((f) => f.s === a.s)) break; // one for each building
        if (a.s !== b.s || a.p === b.p || a.p.at.floor !== b.p.at.floor || a.p.low < 30) continue;
        const [n, m] = [way(a), way(b)],
          [u, v] = [spot(a), spot(b)];
        if (n[0] * m[0] + n[1] * m[1] < 0.99 || Math.hypot(u[0] - v[0], u[1] - v[1]) > 30) continue;
        const from = [0, 1].map((i) => (u[i] + v[i]) / 2 + n[i] * 45);
        if (!sees([...from, u[2] + 4], a) || !sees([...from, u[2] + 4], b)) continue;
        const [x, y] = from.map((c, i) => c - n[i] * 8);
        found.push({ s: a.s, two: [a.p, b.p], x, y, a: Math.atan2(-n[0], -n[1]), z: u[2] - (at(x, y) ?? 0) });
      }
    window.places = found;
    return found.length;
  });
  assert.ok(places, 'two flats to look at');
  // Where on the screen each of the two is, every 8 pixels, as the click sees it.
  const look = async () => {
    const card = await ride.homes(),
      found = [[], []];
    for (let y = 60; y < innerHeight - 60; y += 8)
      for (let x = 0; x < innerWidth; x += 8) {
        if (document.elementFromPoint(x, y)?.tagName !== 'CANVAS') continue;
        const q = card.under(ride.sight(x, y)),
          k = window.two.findIndex((p) => q?.flat?.key === p.key && q.P === window.place.q.P);
        if (k >= 0) found[k].push([x, y]);
      }
    return { found, units: window.two.map((p) => p.flats[0].unit), floor: window.two[0].at.floor };
  };
  // The eye is some metres behind the rider, so something may still be in the way. Then the next place.
  let seen = { found: [[], []] };
  for (let n = 0; n < places && !seen.found.every((l) => l.length > 3); n++) {
    await page.evaluate((n) => {
      const { two, s, ...spot } = window.places[n];
      window.two = two;
      window.place = s;
      Object.assign(ride.me, { v: 0, vz: 0, h: null, held: true, ...spot });
    }, n);
    await page.waitForTimeout(1200);
    seen = await page.evaluate(look);
  }
  assert.ok(
    seen.found.every((l) => l.length > 3),
    'both are on the screen',
  );
  const [left, right] = [...seen.found].sort((a, b) => a[0][0] - b[0][0]).map((l) => l.map(([x]) => x));
  await t.test('two flats on one floor lie side by side', () => {
    assert.ok(Math.max(...left) < Math.min(...right), `${Math.max(...left)} is left of ${Math.min(...right)}`);
  });
  for (const [k, unit] of seen.units.entries())
    await t.test(`a click on ${k ? 'the other' : 'one'} opens it`, async () => {
      const l = seen.found[k],
        [x, y] = l[l.length >> 1];
      await page.mouse.click(x, y);
      await page.waitForFunction(
        (u) => document.querySelector('#home .cost')?.textContent.includes(`Unit ${u}`),
        unit,
        {
          timeout: 15000,
        },
      );
      const facts = page.locator('#home .facts li').first();
      assert.match(await facts.textContent(), new RegExp(`^Floor ${seen.floor}, side not known`));
      await facts.locator('.est').click();
      assert.match(await page.textContent('#home .why:not([hidden])'), /no public record says on which side/);
      assert.ok((await page.textContent('#homelabel .say')).includes(`Unit ${unit} sold`));
      // Each flat is a saved home of its own, and comes back as that flat.
      assert.equal(await page.getAttribute('#home .save', 'aria-label'), 'Save this home');
      await page.click('#home .save:enabled');
      await page.waitForSelector('#home .save.on');
      assert.equal(await page.textContent('#saves b'), String(k + 1));
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.getElementById('home').hidden);
      await page.evaluate(async () => {
        const [{ openSaved }, { savedHomes }, card] = await Promise.all([
          import('/src/saved-home.ts'),
          import('/src/saved.ts'),
          ride.homes(),
        ]);
        await openSaved(savedHomes()[0], () => {}, card);
      });
      assert.ok((await page.textContent('#home .cost')).includes(`Unit ${unit}`), 'from the list');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.getElementById('home').hidden);
    });
  assert.deepEqual(errors, []);
});
