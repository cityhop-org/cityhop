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
const until = (page, what, arg) => page.waitForFunction(what, arg, { timeout: 90000, polling: 200 });
const stands = async (page) => {
  await until(page, () => window.ride?.stats?.().firstMs > 0);
  await until(page, () => [...ride.tiles.values()].every((t) => t.g && !t.stale) && !ride.stats().missing);
};
const TIMES = '?town=nyc&spot=40.754900,-73.984000,29';
// Every shop sign of a square used to be on a picture of its own, up to 44 MB for a square. Now all share the letters, see sheet.ts.
test('pictures and shop signs around Times Square take little of the graphics chip, and the shapes are not kept twice', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.addInitScript(countGpu);
  await page.goto(`${site.url}${TIMES}`);
  await stands(page);
  // A shape is let go when it was drawn, so look around until all that are shown were. One that is hidden has never been on the chip.
  const look = () =>
    page.evaluate(() => {
      let twice = 0,
        shops = 0;
      for (const t of ride.tiles.values()) {
        if (t.signs) shops++;
        if (t.far?.visible) twice += t.far.geometry.attributes.position.array.byteLength;
      }
      return { pictures: window.gpu.pictureBytes / 1e6, twice, shops };
    });
  let seen;
  for (let turn = 1; turn <= 5 || (seen.twice && turn <= 60); turn++) {
    await page.evaluate((a) => (ride.me.a = a), turn * 1.26);
    await page.waitForTimeout(400);
    seen = await look();
  }
  await page.close();
  assert.ok(seen.shops > 5, 'there are shops here');
  assert.ok(seen.pictures < 30, `the pictures take ${Math.round(seen.pictures)} MB`);
  assert.equal(seen.twice, 0);
});
test('a telephone keeps fewer squares than a desktop, from the ground and from the air', async () => {
  const squares = async (how) => {
    const page = await browser.newPage(how),
      out = [];
    await page.goto(`${site.url}${TIMES}`);
    await stands(page);
    for (const z of [0, 120]) {
      await page.evaluate((z) => Object.assign(ride.me, { z, held: true }), z);
      // On a slow machine squares are still being asked for: count when none has come or gone for two seconds.
      let size = -1,
        calm = 0;
      for (let n = 0; n < 120 && calm < 4; n++) {
        await page.waitForTimeout(500);
        await stands(page);
        const now = await page.evaluate(() => ride.tiles.size);
        calm = now === size ? calm + 1 : 0;
        size = now;
      }
      out.push(size);
    }
    await page.close();
    return out;
  };
  const desk = await squares({ viewport: { width: 900, height: 600 } }),
    phone = await squares({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  assert.ok(phone[0] <= desk[0] && phone[1] < desk[1] * 0.85, `phone ${phone}, desktop ${desk}`);
});
// Phones take the graphics chip away from a page that was put aside. What is not kept here is made again then.
test('the city and its signs come back after the graphics chip was taken away', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    window.sheets = 0;
    HTMLCanvasElement.prototype.getContext = function (...a) {
      const c = get.apply(this, a);
      if (/webgl/.test(a[0]) && !window.chip) {
        window.chip = c;
        const put = c.texSubImage2D;
        c.texSubImage2D = function (...b) {
          const from = b.at(-1);
          // The letters of the signs are the only canvas this wide.
          if (from instanceof HTMLCanvasElement && from.width === 2048) window.sheets++;
          return put.apply(c, b);
        };
      }
      return c;
    };
  });
  await page.goto(`${site.url}${TIMES}`);
  await stands(page);
  await until(page, () => window.sheets > 0);
  await page.evaluate(() => {
    const lose = window.chip.getExtension('WEBGL_lose_context');
    window.chip.canvas.addEventListener('webglcontextrestored', () => {
      window.old = new Set(ride.tiles.values());
      window.sheets = 0;
    });
    lose.loseContext();
    setTimeout(() => lose.restoreContext(), 500);
  });
  await until(page, () => window.old);
  // Every square that stood then has been made again, and the letters are back on the chip.
  await until(page, () => [...ride.tiles.values()].every((t) => t.g && !t.stale && !window.old.has(t)));
  await until(page, () => window.sheets > 0);
  assert.ok(await page.evaluate(() => window.old.size > 10));
  assert.deepEqual(errors, []);
  await page.close();
});
