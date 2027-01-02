// Every window that is fetched on its first click must open, in New York and in a county. When one breaks, the game only says "reload".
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
const PLACES = { 'New York': '', 'San Diego County': '?town=06073&near=32.9935,-117.2600' };
// The button for saved homes only shows to someone who saved one. This list is empty again, as it is right after the last one was taken off it.
const savedOnce = (page) =>
  page.addInitScript(() => localStorage.setItem('cityhop-homes', '{"v":1,"homes":[],"was":{"at":0}}'));
// The button, and something that is only there once its window works.
const WINDOWS = {
  lay: '#layered input[type=checkbox]',
  filt: '#filter:not([hidden])',
  dbg: '#debug:not([hidden]) dd',
  saves: '#saved:not([hidden]) .empty',
  sky: '#weather:not([hidden]) .kinds button',
  cover: '#covers .sources input',
  live: '#debug:not([hidden]) #numbers[data-ready] .asked button',
  cust: '#custom[open] fieldset',
};
// Live numbers reads files that only the real site has. One that is missing or broken must not take the other parts away.
const RUN = {
    start: '2027-01-08T08:41:00Z',
    seconds: 95,
    ok: true,
    reason: null,
    counties: 9,
    files: 9,
    bytes: 4200000,
    newest: null,
    next: null,
  },
  JOB = { id: 'sold', name: 'Homes sold', where: 'On GitHub', old_after: null, runs: [RUN] },
  CLOUD = {
    get at() {
      return new Date().toISOString();
    },
    requests: 12345,
    reads: 678901,
    writes: 2345,
    files: 91234,
    bytes: 31e9,
  },
  PEOPLE = {
    online: 12,
    today: 345,
    month: 6789,
    since: '2027-01-03',
    states: [
      ['36', 4321],
      ['32', 210],
    ],
    connected: true,
    cloud: CLOUD,
  },
  // 400 days and 48 hours for the graphs, the last of them now.
  N = 400,
  YEAR = {
    days: {
      first: new Date(Date.now() - (N - 1) * 864e5).toISOString().slice(0, 10),
      visits: Array.from({ length: N }, (_, i) => (i === N - 3 ? null : i)),
      requests: Array.from({ length: N }, (_, i) => i * 200),
      bytes: Array.from({ length: N }, (_, i) => 2e10 + i * 1e7),
    },
    hours: {
      first: new Date((Math.floor(Date.now() / 36e5) - 47) * 36e5).toISOString(),
      online: Array.from({ length: 48 }, (_, i) => i % 9),
    },
  },
  FIRST = {
    days: { first: new Date().toISOString().slice(0, 10), visits: [1], requests: [18816], bytes: [29e9] },
    hours: { ...YEAR.hours, online: YEAR.hours.online.map((_, i) => (i < 47 ? null : 1)) },
  },
  FILES = {
    good: [
      {
        made: RUN.start,
        jobs: [JOB, { ...JOB, name: 'Schools', runs: [{ ...RUN, ok: false, reason: 'a source did not answer' }] }],
      },
      { made: RUN.start, kinds: [{ name: 'Aerial photos', files: 32, bytes: 5e8 }] },
      PEOPLE,
    ],
    'a broken record': [
      { made: RUN.start, jobs: [{ ...JOB, runs: [{ start: 5 }, RUN] }, 7] },
      '<html>',
      '{"online":"many"}',
    ],
    missing: [null, null, null],
    'not connected': [null, null, { ...PEOPLE, online: 0, today: 0, connected: false, cloud: null }],
    paused: [null, null, { ...PEOPLE, online: null, cloud: null }],
    'the first day': [null, null, { ...PEOPLE, today: 1, ...FIRST }],
    'a year': [null, null, { ...PEOPLE, ...YEAR }],
    'broken days': [null, null, { ...PEOPLE, days: { ...FIRST.days, bytes: [] }, hours: 'x' }],
  },
  SAYS = {
    good: [
      '~12',
      '~6,789',
      'New York4,321Nevada210',
      '12,345',
      '678,901',
      '91,234 files',
      '31 GB',
      'just now',
      '1 needs a look',
      'A source did not answer',
      '32 files, 500 MB',
      'Streets and buildings',
      'Version',
    ],
    'a broken record': [
      'The counter does not answer at the moment',
      'Homes sold',
      'None needs a look',
      'what is stored did not load',
      'Streets and buildings',
      'Version',
    ],
    'not connected': ['~0', 'Not connected yet', 'Nothing is wrong'],
    paused: ['Paused', 'has not told us yet', '~345'],
    'the first day': [
      'About 1 visit today so far. This is the first day',
      '19% of what is free',
      '29 GB now. This is the first',
    ],
    'a year': ['About 399 visits today so far. The most was 398', '80% of what is free', 'more than on'],
    'broken days': ['~345', '12,345', 'Streets and buildings'],
    missing: [
      'The counter does not answer at the moment',
      'do not load at the moment',
      'No job has written down',
      'Nobody has counted it yet',
      'Streets and buildings',
      'Version',
    ],
  };
// How many graphs each of them has. The list of jobs is one.
const GRAPHS = { good: 1, 'a broken record': 1, 'the first day': 4, 'a year': 4 };
// The same number with the mouse, with a finger and with the keys, and in the table.
async function graphsWork(page) {
  const visits = page.locator('#numbers .graph').first(),
    tag = visits.locator('.tag'),
    bars = () => visits.locator('svg rect.bar').count();
  await visits.scrollIntoViewIfNeeded();
  assert.equal(await bars(), 29, 'thirty days, and one of them was not counted');
  const { width, height } = await visits.boundingBox();
  await visits.hover({ position: { x: width - 3, y: height / 2 } });
  assert.match(await tag.innerText(), /^399 visits\s+Today/);
  await page.mouse.move(0, 0);
  assert.ok(!(await tag.isVisible()), 'it goes when the mouse does');
  await visits.click();
  assert.notEqual(
    await page.evaluate(() => document.activeElement.className),
    'graph',
    'a click leaves the arrows to the ride',
  );
  await visits.dispatchEvent('pointerdown', {
    pointerType: 'touch',
    clientX: (await visits.boundingBox()).x + width - 3,
  });
  assert.match(await tag.innerText(), /^399 visits/);
  const was = await page.evaluate(() => ride.me.dist);
  await visits.focus();
  for (const k of ['ArrowLeft', 'ArrowLeft']) await page.keyboard.press(k);
  assert.match(await tag.innerText(), /^Not counted/);
  await page.keyboard.press('ArrowLeft');
  assert.match(await visits.getAttribute('aria-valuetext'), /^\w+ \d+, \d+: 396 visits$/);
  assert.equal(await page.evaluate(() => ride.me.dist), was, 'the keys do not ride');
  await page.click('#numbers .span button:last-of-type');
  await visits.focus();
  await page.keyboard.press('Home');
  assert.match(await visits.getAttribute('aria-valuetext'), /: 0 visits$/);
  const table = page.locator('#numbers .ask details').first();
  await table.evaluate((d) => (d.open = false));
  await table.locator('summary').click();
  const rows = page.locator('#numbers .rows').first().locator('tbody tr');
  await rows.first().waitFor();
  assert.equal(await rows.count(), 400);
  assert.match(await rows.nth(2).innerText(), /Not counted/);
}
async function numbersWindow(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }),
    errors = [];
  let files;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/us/status/*.json', (r) => {
    const body = files[['jobs', 'storage', 'live'].findIndex((n) => r.request().url().endsWith(`/${n}.json`))];
    return body === null
      ? r.fulfill({ status: 404 })
      : r.fulfill({ body: typeof body === 'string' ? body : JSON.stringify(body) });
  });
  await savedOnce(page);
  await page.goto(url);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  for (const [kind, words] of Object.entries(SAYS)) {
    files = FILES[kind];
    // The way through "What covers this place" once, and the menu for the others.
    if (kind === 'good') {
      await page.evaluate(() => document.getElementById('cover').click());
      await page.click('#covers button.live');
    } else {
      await page.evaluate(() => {
        document.getElementById('menu').click();
        document.getElementById('live').click();
      });
      await page.waitForSelector('#numbers[data-ready]');
      await page.evaluate(() => {
        const n = document.getElementById('numbers');
        [...n.querySelectorAll('button')].find((b) => b.textContent === 'Ask again').click();
      });
    }
    await page.waitForSelector('#numbers[data-ready]', { timeout: 8000 });
    const folded = await page.innerText('#numbers');
    await page.evaluate(() => document.querySelectorAll('#numbers details').forEach((d) => (d.open = true)));
    const text = (await page.innerText('#numbers')).replace(/\n+/g, '');
    assert.ok(folded.length < 1500, `${kind}: ${folded.length} letters before anything is unfolded`);
    for (const w of words) assert.ok(text.includes(w), `${kind}: it does not say "${w}"`);
    const wide = await page.evaluate(() => {
      const d = document.getElementById('debug');
      return d.scrollWidth - d.clientWidth;
    });
    assert.ok(wide <= 0, `${kind}: wider than a phone by ${wide} px`);
    assert.equal(await page.locator('#numbers .graph').count(), GRAPHS[kind] ?? 0, `${kind}: graphs`);
    if (kind === 'a year') await graphsWork(page);
    assert.equal(await page.locator('dialog[open]').count(), 0, 'no window lies over the city');
    assert.ok(!(await page.isVisible('#set.open')), 'nor the menu');
    await page.click('#debug .shut');
  }
  assert.deepEqual(errors, []);
  await page.close();
}
// The numbers of the site are asked for when someone looks at them, and not before, nor again and again.
test('the developer tools ask for the numbers of the site only when that tab is open', async (t) => {
  const { open } = await play(t),
    { page, errors, asked } = await open(''),
    times = () => asked.filter((p) => p === '/us/status/live.json').length,
    tab = (name) => page.click(`#debug .seg button:has-text("${name}")`);
  await page.keyboard.press('x');
  await page.waitForSelector('#debug:not([hidden]) dd');
  await page.waitForTimeout(1500);
  assert.deepEqual([times(), asked.filter((p) => p.endsWith('/numbers.ts')).length], [0, 0], 'this ride needs none');
  await tab('Cityhop');
  await page.waitForSelector('#numbers[data-ready]');
  assert.equal(await page.isVisible('#riding'), false);
  await page.waitForTimeout(3000);
  for (const name of ['This ride', 'Cityhop']) await tab(name);
  await page.waitForTimeout(500);
  assert.equal(times(), 1, 'once, while it is open and when someone comes back soon');
  await page.click('#numbers button:has-text("Ask again")');
  await page.waitForSelector('#numbers[data-ready]');
  assert.equal(times(), 2);
  // The city stays in view and the ride goes on.
  const was = await page.evaluate(() => ride.me.dist);
  await page.keyboard.down('w');
  await page.waitForFunction((d) => ride.me.dist > d + 1, was, { timeout: 8000 });
  await page.keyboard.up('w');
  await page.keyboard.press('x');
  assert.equal(await page.isVisible('#debug'), false, 'its key closes it');
  assert.deepEqual(errors, []);
  await page.close();
});
// The game with the map files of the repository, in a browser that closes with the test.
async function play(t) {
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
  const url = `http://127.0.0.1:${server.address().port}/`;
  const open = async (query, before) => {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 } }),
      errors = [],
      asked = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
    });
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await before?.(page);
    await savedOnce(page);
    await page.goto(url + query);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    return { page, errors, asked };
  };
  return { open, browser, url };
}
test('every window opens on the first click', async (t) => {
  const { open, browser, url } = await play(t);
  await numbersWindow(browser, url);
  for (const [name, query] of Object.entries(PLACES))
    for (const [button, inside] of Object.entries(WINDOWS)) {
      const { page, errors } = await open(query);
      await page.evaluate((id) => document.getElementById(id).click(), button);
      const opened = await page.waitForSelector(inside, { timeout: 8000 }).then(
        () => true,
        () => false,
      );
      assert.ok(opened, `${name}: #${button} did not open. ${errors.join(' | ')}`);
      // It stays open while riding, also after a click on a switch in it.
      if (!['cover', 'cust'].includes(button)) {
        const panel = {
            lay: '#layered',
            filt: '#filter',
            saves: '#saved',
            dbg: '#debug',
            live: '#debug',
            sky: '#weather',
          }[button],
          choice = page.locator(`${panel} label:has(input[type=checkbox]):visible`).first();
        if (await choice.count()) await choice.click();
        const was = await page.evaluate(() => ride.me.dist);
        await page.keyboard.down('w');
        const rode = await page
          .waitForFunction((d) => ride.me.dist > d + 1, was, { timeout: 8000 })
          .then(
            () => true,
            () => false,
          );
        await page.keyboard.up('w');
        assert.ok(rode, `${name}: W does not ride while #${button} is open`);
        assert.ok(await page.isVisible(inside), `${name}: riding closed #${button}`);
      }
      assert.deepEqual(errors, [], `${name}: #${button}`);
      await page.close();
    }
});

// Counting people, see here.ts. It waits for the first picture, and the game must not notice when the counter is away.
test('a page says it is here after the first picture, and goes on without an answer', async (t) => {
  const { open } = await play(t),
    answers = {
      works: (r) => r.fulfill({ json: { again: 60 } }),
      missing: (r) => r.fulfill({ status: 404 }),
      broken: (r) => r.fulfill({ body: '<html>' }),
      blocked: (r) => r.abort('blockedbyclient'),
      silent: () => {},
    };
  for (const [kind, answer] of Object.entries(answers)) {
    const said = [],
      { page, errors, asked } = await open('?count', (page) =>
        page.route('**/us/here', async (r) => {
          said.push({
            body: r.request().postDataJSON(),
            cookie: (await r.request().allHeaders()).cookie,
            drawn: await page.evaluate(() => ride.stats().firstMs > 0),
          });
          await answer(r);
        }),
      );
    for (let i = 0; i < 80 && !said.length; i++) await page.waitForTimeout(250);
    assert.deepEqual(said, [{ body: { first: true, state: '36' }, cookie: undefined, drawn: true }], kind);
    assert.ok(asked.some((u) => u.endsWith('/here.ts')));
    const was = await page.evaluate(() => ride.me.dist);
    await page.keyboard.down('w');
    await page.waitForFunction((d) => ride.me.dist > d + 1, was, { timeout: 8000 });
    await page.keyboard.up('w');
    assert.deepEqual(errors, [], kind);
    assert.deepEqual(
      await page.evaluate(() => [document.cookie, Object.keys(localStorage).join()]),
      ['', 'cityhop-homes'],
      'nothing is kept in the browser',
    );
    await page.close();
  }
  const { page, asked } = await open('');
  await page.waitForTimeout(12e3);
  assert.ok(!asked.includes('/us/here'), 'a copy that is not published counts nobody');
  await page.close();
});

// The panels beside the city, which all come from panel.ts.
const PANELS = { filt: 'filter', lay: 'layered', dbg: 'debug', sky: 'weather', saves: 'saved' };
test('one panel is open at a time, its X is large, and Escape goes back to the button that opened it', async (t) => {
  const { browser, url } = await play(t);
  for (const size of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    const page = await browser.newPage({ viewport: size }),
      errors = [],
      at = `at ${size.width} px`,
      shown = () => page.evaluate(() => [...document.querySelectorAll('aside:not([hidden])')].map((e) => e.id)),
      press = (id) => page.evaluate((id) => document.getElementById(id).click(), id),
      opened = (id) => page.waitForSelector(`#${id}:not([hidden])`, { timeout: 10000 }),
      // Where its X is, and what is on top there.
      cross = (id) =>
        page.evaluate((id) => {
          const x = document.querySelector(`#${id} .shut`),
            r = x.getBoundingClientRect(),
            top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
            box = document.getElementById(id).getBoundingClientRect(),
            title = document.createRange();
          title.selectNodeContents(document.querySelector(`#${id} h2`));
          return {
            // Other things to press that reach under it.
            under: [...document.querySelectorAll(`#${id} :is(button,input,select,a,label)`)]
              .filter((e) => e !== x && e.checkVisibility())
              .filter((e) => {
                const b = e.getBoundingClientRect();
                return b.right > r.left + 1 && b.left < r.right - 1 && b.top < r.bottom - 1 && b.bottom > r.top + 1;
              })
              .map((e) => e.textContent || e.tagName),
            size: [r.width, r.height],
            icon: x.firstElementChild.getBoundingClientRect().width,
            free: x.contains(top),
            corner: [box.right - r.right, r.top - box.top],
            title: r.left - title.getBoundingClientRect().right,
          };
        }, id);
    page.on('pageerror', (e) => errors.push(e.message));
    await savedOnce(page);
    await page.goto(`${url}?town=06073&near=32.9935,-117.2600`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    for (const [button, id] of Object.entries(PANELS)) {
      await press(button);
      await opened(id);
      assert.deepEqual(await shown(), [id], `only ${id} is open ${at}`);
      assert.equal(await page.getAttribute(`#${button}`, 'aria-expanded'), 'true');
      assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H2', `${id} has the focus ${at}`);
      const x = await cross(id);
      assert.ok(Math.min(...x.size) >= 44 && x.icon >= 24, `the X of ${id} is ${x.size} ${at}`);
      assert.ok(x.free, `something lies over the X of ${id} ${at}`);
      assert.ok(Math.max(...x.corner.map(Math.abs)) <= 2, `the X of ${id} is in the corner ${at}: ${x.corner}`);
      assert.deepEqual(x.under, [], `the X of ${id} covers something else to press ${at}`);
      assert.ok(x.title >= 0, `the title of ${id} runs into the X ${at}`);
      // Scrolled down it is still there.
      await page.evaluate((id) => document.getElementById(id).scrollTo(0, 1e4), id);
      assert.ok((await cross(id)).free, `the X of ${id} stays in sight ${at}`);
    }
    await page.keyboard.press('Escape');
    assert.deepEqual(await shown(), [], 'Escape closes it');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'saves');
    for (const [button, id] of Object.entries(PANELS)) {
      await press(button);
      await opened(id);
      await page.click(`#${id} .shut`);
      assert.deepEqual(await shown(), [], `the X closes ${id} ${at}`);
      assert.equal(await page.getAttribute(`#${button}`, 'aria-expanded'), 'false');
    }
    // The card about a home has the same X.
    await page.evaluate(async () => {
      (await ride.homes()).nearest();
    });
    await opened('home');
    const x = await cross('home');
    assert.ok(Math.min(...x.size) >= 44 && x.icon >= 24 && x.free, `the X of the card ${at}: ${JSON.stringify(x)}`);
    assert.deepEqual(x.under, [], `the X of the card covers something else to press ${at}`);
    await page.click('#home .shut');
    assert.deepEqual(await shown(), []);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('time and weather change while riding, are kept, and nothing of the weather is asked for before', async (t) => {
  const { open } = await play(t),
    { page, errors, asked } = await open(''),
    of = (name) => asked.filter((p) => p.endsWith(`/${name}.ts`)).length,
    dressed = (yes) =>
      page.waitForFunction(
        (yes) =>
          import('/src/materials.ts').then((m) => m.mBuild.customProgramCacheKey().includes('in the weather') === yes),
        yes,
        { timeout: 20000 },
      ),
    look = () =>
      page.evaluate(() =>
        import('/src/materials.ts').then((m) => m.mBuild.customProgramCacheKey().includes('in the weather')),
      ),
    kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('city-ride-ui')));
  await page.waitForFunction(() => window.ride.cars, null, { timeout: 30000 });
  await page.waitForTimeout(4500); // everything that comes by itself is here by then
  assert.deepEqual([of('weather'), of('weatherpanel')], [0, 0], 'nothing of the weather before someone wants it');
  await page.click('#sky');
  await page.waitForSelector('#weather:not([hidden])');
  await page.waitForFunction(() => window.ride.readied?.(), null, { timeout: 20000 });
  assert.ok(!(await look()), 'the open panel gets the weather ready, and changes nothing yet');
  // The ride goes on while the slider moves.
  const box = await page.locator('#weather input').boundingBox();
  await page.keyboard.down('w');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2, { steps: 5 });
  const was = await page.evaluate(() => ride.me.dist);
  await page.waitForFunction((d) => ride.me.dist > d + 1, was, { timeout: 8000 });
  await page.mouse.up();
  await page.keyboard.up('w');
  assert.ok((await kept()).hour > 20, `${(await kept()).hour}`);
  assert.match(await page.getAttribute('#sky', 'aria-label'), /^Time and weather: \d+:\d\d pm, clear$/);
  await page.click('#weather button:has-text("Snow")');
  await dressed(true);
  assert.equal(of('weather'), 1);
  assert.equal((await kept()).weather, 'snow');
  // The time of the place, whatever the computer of the person playing says.
  assert.equal(asked.filter((p) => p.includes('/us/weather/')).length, 0, 'tests have a fixed hour and clear weather');
  await page.click('#weather .at button');
  const there = await page.evaluate(() =>
    new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }),
  );
  await page.waitForFunction(
    (t) => document.querySelector('#weather output').textContent === t,
    there.toLowerCase().replace(/\s/, ' '),
    {
      timeout: 8000,
    },
  );
  assert.equal((await kept()).real, true);
  await page.click('#weather button:has-text("Clear")');
  await dressed(false);
  assert.deepEqual(errors, []);
});

// ?real switches on what is off in tests. The clock and the answer are made up.
const REPORT = { kind: 'snow', at: '2027-01-02T19:51:00.000Z', station: 'Central Park', c: 1 };
async function thereAt(t, when, answer) {
  const { open } = await play(t),
    asked = [],
    stood = [], // was there a picture when it was asked?
    { page, errors } = await open('?real', async (page) => {
      await page.clock.setFixedTime(new Date(when));
      await page.route('**/us/weather/**', async (r) => {
        stood.push(await page.evaluate(() => window.ride?.stats?.().firstMs));
        asked.push(new URL(r.request().url()).pathname);
        return answer ? r.fulfill({ json: answer }) : r.fulfill({ status: 503 });
      });
    }),
    says = (words) =>
      page.waitForFunction((w) => document.getElementById('sky').getAttribute('aria-label') === w, words, {
        timeout: 15000,
      });
  return { page, errors, asked, stood, says };
}
test('it starts with the time and the weather there, and what someone picks wins', async (t) => {
  const { page, errors, asked, stood, says } = await thereAt(t, '2027-01-02T20:00:00Z', REPORT);
  await says('Time and weather: 3:00 pm, snow');
  assert.deepEqual(asked, ['/us/weather/40.7,-74.0.json'], 'only which few miles, and once');
  assert.ok(stood[0] > 0, 'asked after the first picture');
  await page.click('#sky');
  await page.waitForSelector('#weather:not([hidden])');
  const panel = () => page.innerText('#weather');
  assert.match(await panel(), /Weather there now: snow, 34\u00b0F, at 2:51 pm in Central Park\./);
  assert.match(await panel(), /National Weather Service\. The picture of it is ours/);
  await page.click('#weather .kinds button:has-text("Fog")');
  await says('Time and weather: 3:00 pm, fog');
  assert.match(await panel(), /Your own pick, not the weather there now/);
  assert.doesNotMatch(await panel(), /National Weather Service/);
  await page.click('#weather .at button');
  await says('Time and weather: 3:00 pm, snow');
  assert.equal(asked.length, 1, 'the answer is kept');
  assert.deepEqual(errors, []);
});
test('at night it starts by day and offers the night, and without an answer the sky is clear', async (t) => {
  const { page, errors, asked, says } = await thereAt(t, '2027-01-03T03:40:00Z', null);
  await page.waitForSelector('#said.on button', { timeout: 15000 });
  assert.match(await page.innerText('#said'), /It\u2019s 10:40 pm there/);
  await says('Time and weather: 1:00 pm, clear');
  await page.click('#sky');
  await page.waitForSelector('#weather:not([hidden])');
  const now = page.locator('#weather .at button');
  assert.match(await page.innerText('#weather'), /10:40 pm and dark there\. You see it by day/);
  assert.equal(await now.getAttribute('aria-pressed'), 'false');
  await page.click('#said button');
  await says('Time and weather: 10:40 pm, clear');
  assert.equal(await now.getAttribute('aria-pressed'), 'true');
  assert.match(await page.innerText('#weather'), /There is no weather report from there right now/);
  assert.equal(asked.length, 1, 'never asked again by itself');
  assert.deepEqual(errors, []);
});
