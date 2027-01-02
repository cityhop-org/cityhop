// The graphics setting in Chrome: Normal fetches nothing of the higher ones, High and Ultra draw without a complaint from the graphics chip,
// going back leaves the picture as it was and nothing on the chip, and the choice is kept for the next visit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { countGpu } from '../../tools/gpu-count.mjs';
import { read } from '../../tools/ts.mjs';
const ROOT = join(import.meta.dirname, '../..'),
  TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.ts': 'text/javascript',
    '.svg': 'image/svg+xml',
    '.css': 'text/css',
  };
// How many pixels of two pictures are clearly another colour, in percent.
const differ = (page, a, b) =>
  page.evaluate(
    async (both) => {
      const [p, q] = await Promise.all(
        both.map(async (s) => {
          const i = new Image();
          i.src = 'data:image/png;base64,' + s;
          await i.decode();
          const c = new OffscreenCanvas(i.width, i.height).getContext('2d');
          c.drawImage(i, 0, 0);
          return c.getImageData(0, 0, i.width, i.height).data;
        }),
      );
      let n = 0;
      for (let i = 0; i < p.length; i += 4)
        if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 24) n++;
      return (n / p.length) * 400;
    },
    [a.toString('base64'), b.toString('base64')],
  );
// Until nothing has been added for a second and a half.
const settle = (page) =>
  page.waitForFunction(
    () => {
      const s = ride.stats(),
        key = [s.shapes, s.pictures, s.files, ride.tiles.size].join(),
        w = (window.still ??= {});
      if (w.key !== key || !ride.planted || ![...ride.tiles.values()].every((t) => t.g && !t.stale))
        Object.assign(w, { key, at: performance.now() });
      return performance.now() - w.at > 1500;
    },
    null,
    { timeout: 60000, polling: 100 },
  );
const picture = async (page) => {
  await page.evaluate(() => document.body.classList.add('bare'));
  const p = await page.screenshot({ type: 'png', animations: 'disabled' });
  await page.evaluate(() => document.body.classList.remove('bare'));
  return p;
};
const pick = async (page, name) => {
  await page.click('#menu');
  await page.click('#cust');
  await page.check(`#custom .grade:has-text("${name}") input`);
  await page.click('#custom header button');
  await page.click('#menu');
  await page.waitForFunction((on) => ride.picture.ready() === on, name !== 'Normal', { timeout: 30000 });
  await settle(page);
};
// The most dots of one line that are white while those above and below are not: no thing in the city looks like that.
const whiteDots = (page, a) =>
  page.evaluate(async (s) => {
    const i = new Image();
    i.src = 'data:image/png;base64,' + s;
    await i.decode();
    const c = new OffscreenCanvas(i.width, i.height).getContext('2d');
    c.drawImage(i, 0, 0);
    const d = c.getImageData(0, 0, i.width, i.height).data,
      low = (x, y) => Math.min(...[0, 1, 2].map((k) => d[(y * i.width + x) * 4 + k]));
    let most = 0;
    for (let y = 1; y < i.height - 1; y++) {
      let n = 0;
      for (let x = 0; x < i.width; x++) if (low(x, y) > 235 && low(x, y - 1) < 190 && low(x, y + 1) < 190) n++;
      most = Math.max(most, n);
    }
    return most;
  }, a.toString('base64'));
// New York on a small web server, and a page to look at it.
async function start(t, deviceScaleFactor = 1) {
  const asked = [],
    server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname,
        file =
          path === '/'
            ? join(ROOT, 'web/index.html')
            : path.startsWith('/data/')
              ? join(ROOT, 'public-data', path.slice(6))
              : join(ROOT, 'web', path);
      asked.push(path);
      if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(read(file));
    });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({
      channel: CHANNEL,
      headless: true,
      args:
        process.platform === 'darwin'
          ? ['--use-angle=metal']
          : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    }),
    page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor });
  t.after(async () => {
    await browser.close();
    server.close();
  });
  return { page, asked, at: `http://127.0.0.1:${server.address().port}/?town=nyc&spot=40.740929,-73.988288,118` };
}
// In the page, before its own code.
function frozen() {
  // The clock of the scene stands still, so two pictures of the same are the same. It only goes on while window.flow is set.
  const ask = requestAnimationFrame.bind(window);
  let at = 1e9,
    last = 0;
  window.requestAnimationFrame = (f) =>
    ask((now) => {
      if (window.flow) at += Math.min(50, now - last);
      last = now;
      f(at);
    });
  Math.random = () => 0.5;
  if (!localStorage.getItem('city-ride-ui'))
    localStorage.setItem('city-ride-ui', JSON.stringify({ v: 6, traffic: false, pedestrians: false }));
}
test('graphics up and down again', async (t) => {
  const { page, asked, at } = await start(t),
    wrong = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  page.on('console', (m) => {
    if (/THREE|WebGL|GL_|graphics/i.test(m.text())) wrong.push(m.text().slice(0, 600));
  });
  await page.addInitScript(countGpu);
  await page.addInitScript(frozen);
  const open = async () => {
      await page.goto(at);
      await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
      await settle(page);
    },
    fine = () => asked.filter((p) => p.includes('/fine/')).length,
    chip = () =>
      page.evaluate(() => ({ bytes: window.gpu.bytes, textures: window.gpu.textures, sizes: window.gpu.sizes }));
  await open();
  // The signs and lights of the street come last, with a picture of their own.
  await page.waitForFunction(() => document.getElementById('credit').textContent.includes('Street lights'));
  await settle(page);
  assert.equal(fine(), 0, 'Normal fetches nothing of it');
  const extra = () => asked.filter((p) => p.includes('/fine/extra/')).length;
  // Shadows and reflections also look at what is behind the rider and above, which then goes to the chip. So everything has been in sight first.
  for (let i = 1; i <= 8; i++) {
    await page.evaluate((a) => (ride.me.a += a), Math.PI / 4);
    await page.waitForTimeout(200);
  }
  await settle(page);
  const before = await picture(page),
    first = await chip();
  await pick(page, 'High');
  assert.equal(extra(), 0, 'and High nothing of Max');
  await pick(page, 'Normal');
  const had = await chip();
  // At most the signs of the garden, which nobody had looked at yet: a picture of 512 by 512.
  assert.ok(had.bytes - first.bytes < 2.5e6, `${first.bytes} bytes on the chip became ${had.bytes}`);
  const most = () => asked.filter((p) => p.includes('/fine/most/')).length;
  for (const name of ['High', 'Ultra', 'Max', 'High']) {
    if (name === 'Max') assert.equal(most(), 0, 'nor Ultra');
    await pick(page, name);
    const now = await picture(page);
    assert.ok((await differ(page, before, now)) > 20, `${name} looks different`);
    assert.ok((await chip()).bytes > had.bytes + 40e6, 'it has shadow maps');
  }
  assert.ok(fine() > 0);
  assert.deepEqual(wrong, [], 'no shader fails');
  await pick(page, 'Normal');
  const after = await chip();
  assert.deepEqual(after.sizes, had.sizes, 'no picture stays on the chip');
  assert.ok(Math.abs(after.bytes - had.bytes) < 1e6, `${had.bytes} bytes on the chip became ${after.bytes}`);
  assert.ok((await differ(page, before, await picture(page))) < 0.1, 'and it looks as it did');
  await pick(page, 'High');
  await open();
  await page.waitForFunction(() => ride.picture.ready(), null, { timeout: 30000 });
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('city-ride-ui')).graphics === 'high'));
  // A picture: everything stands still, it can be saved, and then High goes on.
  const still = () => page.evaluate(() => [ride.me.x, ride.me.y, ride.me.a].join());
  await page.click('#menu');
  await page.click('#shoot');
  const from = await still();
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => ride.picture.taken() === 1, null, { timeout: 60000 });
  assert.equal(await still(), from);
  await page.keyboard.up('ArrowUp');
  const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#shot button:has-text("Save")')]);
  assert.equal(saved.suggestedFilename(), 'cityhop-new-york-manhattan.png');
  assert.ok(statSync(await saved.path()).size > 100e3);
  await page.click('#shot button:has-text("Back")');
  await page.waitForFunction(() => ride.picture.ready() && !ride.picture.posing(), null, { timeout: 30000 });
  assert.ok(!(await page.evaluate(() => document.body.classList.contains('bare'))));
  // The X-ray view shows plain colours with a meaning, without shadows on them.
  await page.evaluate(() => ride.picture.hide(true));
  assert.equal(await page.evaluate(() => ride.picture.ready()), false);
  await page.evaluate(() => ride.picture.hide(false));
  await page.waitForFunction(() => ride.picture.ready(), null, { timeout: 30000 });
  assert.deepEqual(wrong, []);
});
test('High that is too slow draws fewer dots, and then offers Normal', async (t) => {
  const { page, at } = await start(t, 2);
  await page.addInitScript(() => {
    localStorage.setItem('city-ride-ui', JSON.stringify({ v: 6, traffic: false, pedestrians: false }));
    // A computer that needs 60 ms more for each picture, once it is told so.
    const ask = requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) =>
      ask((now) => {
        if (window.slow && ride.picture.ready()) for (const end = performance.now() + 60; performance.now() < end;);
        f(now);
      });
  });
  await page.goto(at);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  await settle(page);
  const wide = () => page.evaluate(() => document.querySelector('body > canvas').width);
  await page.evaluate(() => {
    window.slow = true;
    window.seen = [];
    setInterval(() => {
      const w = document.querySelector('body > canvas').width;
      if (window.seen.at(-1) !== w) window.seen.push(w);
    }, 50);
  });
  await pick(page, 'High');
  await page.waitForSelector('#said.on button:has-text("Use Normal")', { timeout: 90000 });
  assert.deepEqual(
    await page.evaluate(() => window.seen),
    [1680, 1920, 1680, 1440],
    'from Normal to every dot of the screen, and then one step after the other',
  );
  await page.click('#said button:has-text("Use Normal")');
  await page.waitForFunction(() => !ride.picture.ready());
  assert.equal(await wide(), 1680, 'as Normal always has');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('city-ride-ui')).graphics), 'normal');
});
// Painted homes have a second version of the material of walls, see paint.ts. Whatever comes first, it has to be as good as that one.
test('painted homes look right on High, whichever comes first, and with rain and X-ray in between', async (t) => {
  const { page, at } = await start(t),
    wrong = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  page.on('console', (m) => {
    if (/THREE|WebGL|GL_|graphics|plain light|weather/i.test(m.text())) wrong.push(m.text().slice(0, 300));
  });
  await page.addInitScript(countGpu);
  await page.addInitScript(frozen);
  await page.goto(at);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  await page.waitForFunction(() => document.getElementById('credit').textContent.includes('Street lights'));
  await settle(page);
  const paint = async (yes) => {
      await page.evaluate(async (yes) => {
        const { inkOf, paintTile, unpaint } = await import('/src/paint.ts'),
          coat = { of: (n) => (n % 2 ? inkOf('#257de0') : inkOf('#f47230')), row: () => undefined };
        for (const q of ride.tiles.values())
          if (!yes) unpaint(q);
          else for (const _ of paintTile(q, coat));
      }, yes);
      await settle(page);
    },
    look = async () => {
      await page.waitForTimeout(400); // reflections take a few drawings to get there
      return picture(page);
    },
    same = async (a, b, what) => {
      const d = await differ(page, a, b);
      assert.ok(d < 1, `${what}: ${d.toFixed(2)}% of the picture differ`);
    },
    // Which shader painted walls and plain ones have.
    worn = () =>
      page.evaluate(async () => {
        const [{ mPaint }, { mBuild }] = await Promise.all([import('/src/paint.ts'), import('/src/materials.ts')]);
        return [mPaint, mBuild].map((m) => m.customProgramCacheKey().split(' in ').slice(1).join());
      });
  // Buildings in parts take the place of plain blocks with the first steps of the clock.
  await page.evaluate(() => (window.flow = true));
  await page.waitForTimeout(3000);
  await page.evaluate(() => (window.flow = false));
  const plain = await look(),
    bytes = () => page.evaluate(() => window.gpu.bytes);
  // Once up and down, so that all there is has been in sight.
  await pick(page, 'High');
  await pick(page, 'Normal');
  const had = await bytes();
  await paint(true);
  const painted = await look();
  await pick(page, 'High');
  const paintFirst = await look();
  let [own, walls] = await worn();
  assert.match(walls, /the light/);
  assert.equal(own, walls, 'painted walls wear all that plain ones do');
  await paint(false);
  const high = await look();
  const dots = await whiteDots(page, high);
  assert.ok(dots < 40, `${dots} white dots in one line: where one looks level at a window`);
  assert.ok((await differ(page, high, paintFirst)) > 3, 'one sees the paint');
  await paint(true);
  await same(paintFirst, await look(), 'paint before High, and after it');
  await page.evaluate(() => ride.picture.hide(true));
  await same(painted, await look(), 'Normal while X-ray shows');
  await page.evaluate(() => ride.picture.hide(false));
  await page.waitForFunction(() => ride.picture.ready(), null, { timeout: 30000 });
  await same(paintFirst, await look(), 'High after X-ray');
  const weather = (w) =>
    page.evaluate(async (w) => {
      const { setConfig } = await import('/src/config.ts');
      setConfig({ real: false, weather: w });
    }, w);
  await page.evaluate(() => (window.flow = true));
  await weather('rain');
  await page.waitForFunction(() => ride.readied(), null, { timeout: 30000 });
  await page.waitForTimeout(3000);
  [own, walls] = await worn();
  assert.match(walls, /weather/);
  assert.equal(own, walls, 'also in the rain');
  await weather('clear');
  for (let n = 0; n < 100 && /weather/.test((await worn())[1]); n++) await page.waitForTimeout(200);
  [own, walls] = await worn();
  assert.deepEqual([/weather/.test(own), /weather/.test(walls)], [false, false], 'dry again');
  await page.evaluate(() => (window.flow = false));
  await pick(page, 'Normal');
  await same(painted, await look(), 'painted on Normal, before and after');
  await paint(false);
  await same(plain, await look(), 'and without paint');
  assert.deepEqual(wrong, []);
  const more = (await bytes()) - had,
    drops = (4200 + 5200) * (48 + 64 + 24); // of the rain and the flakes, which weather.ts keeps
  assert.ok(Math.abs(more - drops) < 3e5, `${more} bytes more on the chip, of colors and shadows that nobody sees`);
});
test('High that is opened at night draws the city', async (t) => {
  const { page, at } = await start(t),
    wrong = [];
  page.on('console', (m) => {
    if (/THREE|WebGL|GL_/i.test(m.text())) wrong.push(m.text().slice(0, 300));
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      'city-ride-ui',
      JSON.stringify({ v: 6, real: false, hour: 22, graphics: 'high', traffic: false, pedestrians: false }),
    );
  });
  await page.goto(at);
  await page.waitForFunction(() => window.ride?.picture?.ready(), null, { timeout: 60000 });
  await settle(page);
  assert.deepEqual(wrong, []);
});
