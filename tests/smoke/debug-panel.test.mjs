// The debug panel: nothing of it is there before the first click, the X-ray view colours the city and answers a click, and afterwards the
// city looks as it did.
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
    '.svg': 'image/svg+xml',
    '.css': 'text/css',
  },
  // A suburb where a laser scan measured most buildings.
  AT = '?town=06073&spot=32.994016,-117.269274,30,35',
  SIZES = { 'a small laptop': [1280, 720], 'a narrow laptop': [1100, 700], 'a phone': [390, 844] };
// How many pixels of two pictures are clearly another colour, in percent.
const differ = (page, a, b) =>
  page.evaluate(
    async ([a, b]) => {
      const pixels = async (s) => {
        const i = new Image();
        i.src = 'data:image/png;base64,' + s;
        await i.decode();
        const c = new OffscreenCanvas(i.width, i.height).getContext('2d');
        c.drawImage(i, 0, 0);
        return c.getImageData(0, 0, i.width, i.height).data;
      };
      const [p, q] = [await pixels(a), await pixels(b)];
      let n = 0;
      for (let i = 0; i < p.length; i += 4)
        if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 24) n++;
      return (n / p.length) * 400;
    },
    [a.toString('base64'), b.toString('base64')],
  );
// Until nothing has been added for a second.
const settle = (page) =>
  page.waitForFunction(
    () => {
      const s = ride.stats(),
        key = [s.tris, s.calls, s.files, ride.tiles.size].join(),
        w = (window.still ??= {});
      if (w.key !== key || !ride.planted || ![...ride.tiles.values()].every((t) => t.g))
        Object.assign(w, { key, at: performance.now() });
      return performance.now() - w.at > 1500;
    },
    null,
    { timeout: 60000, polling: 100 },
  );
// The scene without anything over it, and without what moves.
const picture = async (page) => {
  await page.evaluate(() => document.body.classList.add('bare'));
  const p = await page.screenshot({ type: 'png', animations: 'disabled' });
  await page.evaluate(() => document.body.classList.remove('bare'));
  return p;
};
const materials = (page) =>
  page.evaluate(() => {
    const all = [];
    for (const [k, t] of [...ride.tiles].sort())
      t.g?.traverse((o) => o.material && all.push(`${k} ${o.material.uuid}`));
    return all.sort();
  });
test('the debug panel', async (t) => {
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
  const visit = async (size, still, at = AT) => {
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } }),
      asked = [],
      errors = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
    });
    await page.addInitScript((still) => {
      localStorage.setItem('city-ride-ui', JSON.stringify({ v: 3, traffic: false, pedestrians: false }));
      if (!still) return;
      const ask = requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (f) => ask(() => f(1e9));
      Math.random = () => 0.5;
    }, still);
    await page.goto(`http://127.0.0.1:${server.address().port}/${at}`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    return { page, asked, errors };
  };
  await t.test('X-ray on and off leaves the city as it was', async () => {
    const { page, asked, errors } = await visit([1280, 720], true),
      own = () => asked.filter((u) => /debug-panel|xray|origins|coverage/.test(u));
    await settle(page);
    assert.deepEqual(own(), [], 'nothing of it is loaded before the first click');
    const before = await picture(page),
      wore = await materials(page);
    await page.click('#dbg');
    await page.waitForSelector('#debug:not([hidden]) dd');
    const files = own();
    assert.ok(files.includes('/src/xray.ts'));
    await page.click('#debug .on');
    await page.waitForSelector('#debug .near li');
    await settle(page);
    const text = await page.innerText('#debug');
    for (const w of ['Measured', 'Map, photo or record', 'Guess', 'Unknown', 'Buildings, by height', '% measured'])
      assert.ok(text.includes(w), `it does not say "${w}"`);
    const on = await picture(page);
    const other = await differ(page, before, on);
    t.diagnostic(`X-ray changes ${other.toFixed(1)}% of the picture`);
    assert.ok(other > 25, `the city has other colours, in ${other.toFixed(1)}% of the picture`);
    assert.deepEqual(await materials(page), wore, 'between two pictures everything has its own material');
    // A click on some building in view.
    let facts = '';
    for (const [x, y] of [
      [300, 420],
      [400, 460],
      [500, 420],
      [600, 480],
      [700, 440],
      [480, 520],
      [620, 560],
      [350, 560],
    ]) {
      await page.mouse.click(x, y);
      await page.waitForTimeout(120);
      facts = await page.innerText('#debug');
      if (facts.includes('Scanned in 2014')) break;
    }
    assert.match(facts, /Height: \d+ ft\s+Measured\. USGS laser scan\. Scanned in 2014/);
    assert.match(facts, /Walls, windows, doors: Made up\s+Guess/);
    await page.waitForFunction(() => /Data from /.test(document.getElementById('debug').textContent));
    assert.equal(await page.locator('#home:not([hidden])').count(), 0, 'the card stays away');
    await page.mouse.move(5, 715);
    await page.click('#debug .on');
    await page.waitForTimeout(2500); // the outline under the mouse fades
    await settle(page);
    const off = await picture(page),
      left = await differ(page, before, off);
    assert.ok(left < 0.1, `switched off, ${left.toFixed(2)}% of the picture is not as it was`);
    assert.deepEqual(await materials(page), wore);
    // Closing it switches the view off too.
    await page.click('#debug .on');
    await page.waitForFunction(() => document.body.classList.contains('xrayed'));
    await page.click('#debug .x');
    await page.waitForTimeout(300);
    assert.ok((await differ(page, before, await picture(page))) < 0.1);
    assert.deepEqual(errors, []);
    await page.close();
  });
  await t.test('X-ray looks the same in every weather, and the weather comes back after it', async () => {
    const { page, errors } = await visit([1280, 720], false),
      weather = (w) =>
        page.evaluate((w) => import('/src/config.ts').then((m) => m.setConfig({ weather: w, real: false })), w);
    await settle(page);
    await page.click('#dbg');
    await page.click('#debug .on');
    await page.waitForSelector('#debug .near li');
    await page.evaluate(() => import('/src/rider.ts').then((m) => void (m.bike.visible = false))); // its ears move
    await page.mouse.move(5, 715);
    await page.waitForTimeout(2500);
    const clear = await picture(page);
    for (const w of ['snow', 'fog']) {
      await weather(w);
      await page.waitForTimeout(3500);
      const much = await differ(page, clear, await picture(page));
      assert.ok(much < 0.1, `${w} changes ${much.toFixed(2)}% of the X-ray view`);
    }
    await weather('snow');
    await page.click('#debug .on');
    await page.waitForFunction(
      () => import('/src/materials.ts').then((m) => m.mBuild.customProgramCacheKey().includes('in the weather')),
      null,
      { timeout: 20000 },
    );
    await page.waitForTimeout(3500);
    const snowy = await picture(page);
    await weather('clear');
    await page.waitForTimeout(6000);
    assert.ok((await differ(page, snowy, await picture(page))) > 20, 'there was snow');
    assert.deepEqual(errors, []);
    await page.close();
  });
  await t.test('in New York nearly every height is from somewhere, and a click says from where', async () => {
    const { page, asked, errors } = await visit([1440, 900], false, '?town=nyc&spot=40.742440,-73.988940,200,12');
    assert.ok(!asked.some((u) => /origins/.test(u)), 'nobody waits for that file');
    await page.click('#dbg');
    await page.click('#debug .on');
    await page.waitForFunction(() =>
      /\d% map, photo or record/.test(document.querySelector('#debug .near li')?.textContent),
    );
    const share = await page.innerText('#debug .near li');
    assert.doesNotMatch(share, /100%|[2-9]\d% unknown/, share);
    await page.mouse.click(740, 250);
    await page.waitForFunction(() => /Flatiron Building/.test(document.getElementById('debug').textContent));
    assert.match(await page.innerText('#debug'), /Height: 300 ft\s+Measured\. The city’s list of buildings/);
    assert.deepEqual(errors, []);
    await page.close();
  });
  await t.test('it fits, and the keys still ride', async () => {
    for (const [name, size] of Object.entries(SIZES)) {
      const { page, errors } = await visit(size, false),
        field = await page.evaluate(() => document.getElementById('q').getBoundingClientRect().width);
      assert.ok(field > 80, `${name}: room to type an address, ${field} px`);
      const over = await page.evaluate(() => {
        const r = (id) => document.getElementById(id).getBoundingClientRect(),
          b = r('dbg');
        return ['hud', 'go', 'compass', 'menu'].filter((id) => {
          const q = r(id);
          return (
            q.width && q.right > b.left + 1 && q.left < b.right - 1 && q.bottom > b.top + 1 && q.top < b.bottom - 1
          );
        });
      });
      assert.deepEqual(over, [], `${name}: the button lies over something`);
      await page.click('#dbg');
      await page.click('#debug .on');
      await page.waitForSelector('#debug .near li');
      const box = await page.evaluate(() => {
        const d = document.getElementById('debug'),
          b = d.getBoundingClientRect();
        return {
          in: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight,
          wide: d.scrollWidth - d.clientWidth,
        };
      });
      assert.ok(box.in, `${name}: the panel goes off the screen`);
      assert.ok(box.wide <= 0, `${name}: the panel scrolls sideways`);
      const was = await page.evaluate(() => ride.me.dist);
      await page.keyboard.down('w');
      await page.waitForFunction((d) => ride.me.dist > d + 1, was, { timeout: 8000 });
      await page.keyboard.up('w');
      assert.ok(await page.isVisible('#debug'));
      // On a phone the panel lies over that button, and the key L still opens it.
      await page.keyboard.press('l');
      await page.waitForSelector('#layered:not([hidden])');
      assert.ok(!(await page.isVisible('#debug')), `${name}: only one panel at a time`);
      assert.deepEqual(errors, [], name);
      await page.close();
    }
  });
});
