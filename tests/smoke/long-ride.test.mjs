// Rides away and back, and counts what stays on the graphics chip: everything that is not needed any more has to be deleted by the code that
// made it. What is only forgotten stays until the browser cleans up, which can take minutes. make long-ride does this over many kilometers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { countGpu } from '../../tools/gpu-count.mjs';
import { TRUST, publish } from '../../tools/published.mjs';
const ROOT = join(import.meta.dirname, '../..'),
  site = await publish(ROOT, { us: join(ROOT, 'tests/fixtures/lines') }),
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args: [
      TRUST,
      ...(process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']),
    ],
  });
test.after(async () => {
  await browser.close();
  site.close();
});
// far: metres out, and then back. Both are jumps in steps, so that a slow machine sees the same squares as a fast one.
async function ride(query, far) {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } }),
    cdp = await page.context().newCDPSession(page),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(countGpu);
  await page.goto(`${site.url}?town=${query}`);
  const until = (what) => page.waitForFunction(what, null, { timeout: 90000, polling: 200 }),
    settled = () => until(() => [...ride.tiles.values()].every((t) => t.g && !t.stale) && !ride.stats().missing);
  await until(() => window.ride?.stats?.().firstMs > 0);
  await page.waitForTimeout(4000); // what comes some seconds after the start
  await settled();
  const from = await page.evaluate(() => ({ x: ride.me.x, y: ride.me.y, a: ride.me.a })),
    steps = 6;
  for (const n of [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 0]) {
    // Looks back and forth, or what lies behind is never drawn.
    for (const turn of [0, Math.PI]) {
      await page.evaluate(
        ([{ x, y, a }, d, turn]) =>
          Object.assign(ride.me, {
            x: x + Math.sin(a) * d,
            y: y + Math.cos(a) * d,
            a: a + turn,
            z: 60,
            v: 0,
            h: null,
            held: true,
          }),
        [from, (far * n) / steps, turn],
      );
      await page.waitForTimeout(700);
    }
    await settled();
  }
  for (let i = 0; i < 3; i++) {
    await cdp.send('HeapProfiler.collectGarbage');
    await page.waitForTimeout(300);
  }
  const gpu = await page.evaluate(() => ({
    deleted: window.gpu.deleted,
    forgotten: window.gpu.forgotten,
    kinds: window.gpu.forgottenKinds,
    squares: ride.tiles.size,
  }));
  await page.close();
  assert.deepEqual(errors, []);
  assert.ok(gpu.deleted > 200, `only ${gpu.deleted} things were deleted, so no square was left behind`);
  return gpu;
}
// Over the river, past the end of the map and back.
test('New York leaves nothing on the graphics chip', async () => {
  const gpu = await ride('nyc&spot=40.754900,-73.984000,119', 4200);
  assert.deepEqual(gpu.kinds, {});
  assert.equal(gpu.forgotten, 0);
});
// Phones take the graphics chip away from a page that was put aside. The names on shops are drawn again then, for their canvas is gone.
test('the signs come back after the graphics chip was taken away', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.addInitScript(() => {
    // The signs of a square are the only pictures this wide.
    window.signs = new Set();
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (...a) {
      const c = get.apply(this, a);
      if (a[0] === '2d' && !c.seen) {
        c.seen = true;
        const draw = c.fillText;
        c.fillText = function (...b) {
          if (this.canvas.width === 2048) window.signs.add(this.canvas);
          return draw.apply(this, b);
        };
      } else if (/webgl/.test(a[0])) window.chip ??= c;
      return c;
    };
  });
  await page.goto(`${site.url}?town=nyc&spot=40.754900,-73.984000,29`);
  const until = (what, arg) => page.waitForFunction(what, arg, { timeout: 90000, polling: 200 });
  await until(() => window.ride?.stats?.().firstMs > 0);
  await until(() => [...ride.tiles.values()].every((t) => t.g && !t.stale) && !ride.stats().missing);
  await until(() => [...window.signs].some((c) => c.width === 0)); // on the chip, and emptied
  await page.evaluate(() => {
    const lose = window.chip.getExtension('WEBGL_lose_context');
    window.chip.canvas.addEventListener('webglcontextrestored', () => {
      window.old = new Set(ride.tiles.values());
      window.drawn = window.signs.size;
    });
    lose.loseContext();
    setTimeout(() => lose.restoreContext(), 500);
  });
  await until(() => window.old);
  // Every square that stood then has been made again, and with them their signs.
  await until(() => [...ride.tiles.values()].every((t) => t.g && !t.stale && !window.old.has(t)));
  assert.ok(await page.evaluate(() => window.old.size > 10 && window.signs.size > window.drawn + 10));
  await page.close();
});
