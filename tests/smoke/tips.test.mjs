// Every button that is only a symbol says what it does, and the ones people need are all there. New buttons are tested by themselves:
// this looks at what is on the screen, not at a list of names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL, DRAW } from '../../tools/chrome.mjs';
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
  // Where people look for them. The heart only shows after the first saved home.
  THERE = {
    '#go': ['Go', 'Map layers', 'What shows over homes', 'Saved homes', 'Time and weather'],
    '#set': ['Gravity', 'Walls', 'Sound', 'Debug panel', 'Menu'],
    '#corner': ['Copy link', 'Open source'],
  },
  PANELS = ['lay', 'filt', 'saves', 'sky', 'dbg', 'menu'];
let server, browser, base;
test.before(async () => {
  server = createServer((q, r) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname),
      f = ['web', 'public-data/nyc', '.'].map((d) =>
        join(ROOT, d, u === '/' ? 'index.html' : u.replace(/^\/data\/nyc\//, '/')),
      ),
      file = f.find((x) => existsSync(x) && statSync(x).isFile());
    if (!file) return r.writeHead(404).end();
    r.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(read(file));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ channel: CHANNEL, args: DRAW });
});
test.after(async () => {
  await browser?.close();
  server?.close();
});
async function open(viewport) {
  const page = await browser.newPage({ viewport });
  await page.addInitScript(() => localStorage.setItem('cityhop-homes', '{"v":1,"homes":[],"was":{"at":0}}'));
  await page.goto(base);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0 && document.getElementById('tip'), null, {
    timeout: 60000,
  });
  return page;
}
// What can be clicked and shows no words: [its name, its title].
const symbols = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('button,a[href]')]
      .filter((b) => b.checkVisibility({ visibilityProperty: true }) && !/[a-z]{2}/i.test(b.innerText))
      .map((b) => ({ id: b.id || b.className, name: b.getAttribute('aria-label') ?? '', title: b.title })),
  );
const nameless = (all) => all.filter((b) => !b.name.trim() || !b.title.trim());
for (const [what, size] of Object.entries({
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
}))
  test(`every symbol has a name and a tooltip, ${what}`, async () => {
    const page = await open(size),
      all = await symbols(page);
    assert.ok(all.length >= 6, `only ${all.length} found`);
    assert.deepEqual(nameless(all), []);
    for (const id of PANELS) {
      await page.click(`#${id}`);
      await page.waitForTimeout(700);
      await page.mouse.move(size.width / 2, 120);
      assert.deepEqual(nameless(await symbols(page)), [], `with ${id} open`);
      if (id === 'menu') await page.click('#menu');
      else await page.keyboard.press('Escape');
    }
    await page.close();
  });
test('the buttons are all there, each where it belongs', async () => {
  const page = await open({ width: 1280, height: 800 });
  for (const [where, names] of Object.entries(THERE))
    for (const name of names)
      assert.ok(
        await page
          .locator(where)
          .getByRole('button', { name })
          .or(page.locator(where).getByRole('link', { name }))
          .first()
          .isVisible(),
        `${name} is not in ${where}`,
      );
  await page.close();
});
test('on a phone gravity and walls are above Up and Down', async () => {
  const page = await open({ width: 390, height: 844 }),
    box = (s) => page.locator(s).boundingBox(),
    pull = await box('#pull'),
    menu = await box('#menu');
  assert.ok(pull.y > 400 && pull.x + pull.width <= 390, JSON.stringify(pull));
  assert.ok(menu.x + menu.width <= 390, JSON.stringify(menu));
  // And they don't shine through a panel that takes that place.
  for (const id of ['lay', 'filt', 'saves', 'sky', 'dbg']) {
    await page.click(`#${id}`);
    await page.waitForSelector('#pull', { state: 'hidden', timeout: 5000 }).catch(() => {});
    assert.equal(await page.isVisible('#pull'), false, `with ${id} open`);
    await page.keyboard.press('Escape');
  }
  await page.close();
});
test('a tooltip comes for the mouse and for the keyboard, keeps up with a click, and goes', async () => {
  const page = await open({ width: 1280, height: 800 }),
    tip = page.locator('#tip'),
    says = (text) =>
      page.waitForFunction(
        (t) => {
          const e = document.getElementById('tip');
          return !e.hidden && e.textContent === t;
        },
        text,
        { timeout: 3000 },
      );
  await page.hover('#wall');
  const was = await page.evaluate(() => JSON.parse(localStorage.getItem('city-ride-ui') ?? '{}').walls !== false);
  await says(`Walls ${was ? 'on' : 'off'} (R)`);
  const at = await tip.boundingBox();
  assert.ok(at.x >= 0 && at.x + at.width <= 1280, JSON.stringify(at));
  await page.click('#wall');
  await says(`Walls ${was ? 'off' : 'on'} (R)`);
  await page.mouse.move(640, 400);
  assert.equal(await tip.isVisible(), false);
  assert.equal(await page.getAttribute('#wall', 'title'), `Walls ${was ? 'off' : 'on'} (R)`);
  await page.focus('#q');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await says('Map layers (L)');
  await page.close();
});
