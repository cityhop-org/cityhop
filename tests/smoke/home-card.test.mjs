// A click on a house: the label over it, the card, its marks and sources, riding on with the card open, and Escape. In a county, with a sale,
// prices and a house number that are made up, and on a phone. The list of what is nearby may only be fetched once a card is open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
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
test('a click on a house shows a label over it and a card', async (t) => {
  const made = {},
    asked = [];
  // The same county with sidewalks: `sw` of every square. Without one it is the file as it was before anyone asked about them.
  const walked = (sw) => {
    const file = (name) => readFileSync(join(ROOT, 'tests/fixtures/counties', name)),
      index = JSON.parse(gunzipSync(file('06073.json.gz'))),
      pack = file('06073.pack'),
      out = [];
    let to = 0;
    for (const [k, [at, shapes, painted]] of Object.entries(index.squares)) {
      const o = JSON.parse(gunzipSync(pack.subarray(at, at + shapes))),
        a = gzipSync(JSON.stringify({ ...o, sw: sw.repeat(o.r.length) }));
      out.push(a, pack.subarray(at + shapes, at + shapes + painted));
      index.squares[k] = [to, a.length, painted];
      to += a.length + painted;
    }
    return { '/data/us/06073.json.gz': gzipSync(JSON.stringify(index)), '/data/us/06073.pack': Buffer.concat(out) };
  };
  let map = {};
  // What answers only once this is over: a slow network.
  let hold = { path: '-', until: null };
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      kind = /^\/data\/us\/06073\.(\w+)\.json\.gz$/.exec(path)?.[1];
    asked.push(path);
    if (path.includes(hold.path)) await hold.until;
    if (path === '/data/us/06073.ways.pack' && made.pack) return res.writeHead(200).end(made.pack);
    if (path === '/data/us/06073.facts.pack' && made.piece) return res.writeHead(200).end(made.piece);
    if (kind && made[kind]) return res.writeHead(200).end(gzipSync(JSON.stringify(made[kind])));
    const file =
      path === '/'
        ? join(ROOT, 'web/index.html')
        : path.startsWith('/data/us/')
          ? join(ROOT, 'tests/fixtures/counties', path.slice(9))
          : join(ROOT, 'web', path);
    if (!map[path] && (!existsSync(file) || !statSync(file).isFile())) return res.writeHead(404).end();
    const all = map[path] ?? read(file),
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
  const errors = [];
  const visit = async (phone) => {
    const page = await browser.newPage(
      phone
        ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
        : { viewport: { width: 1280, height: 720 } },
    );
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/?town=06073&near=32.9935,-117.2600`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
    return page;
  };
  // Stands in front of a house that can be seen from there, and gives the spot on the screen to click.
  const stand = async (page) => {
    // All of them: which house is the first depends on the squares that are here, and it has to be the same one each time.
    await page.waitForFunction(
      () => ride.tiles.size > 3 && !ride.stats().missing && [...ride.tiles.values()].every((q) => q.g),
      null,
      { timeout: 30000 },
    );
    await page.evaluate(async () => {
      const { buildings, hit } = await import('/src/homes.ts'),
        { at } = await import('/src/world.ts');
      const all = [...ride.tiles.values()]
        .flatMap((q) => buildings(q))
        .filter((q) => q.kind === 1 && q.x1 - q.x0 > 9 && q.x1 - q.x0 < 20)
        .sort((a, b) => (a.id < b.id ? -1 : 1));
      for (const q of all) {
        const [x, y] = [q.at[0], q.at[1] - 26],
          from = [x, y - 9, (at(x, y) ?? 0) + 9],
          v = [0, q.at[1] - from[1], q.lo + (q.top - q.lo) / 2 - from[2]],
          l = Math.hypot(...v);
        if (
          hit(
            from,
            v.map((c) => c / l),
          )?.id !== q.id
        )
          continue;
        Object.assign(ride.me, { x, y, a: 0, v: 0, vz: 0, z: 5, h: null, held: true });
        window.house = q;
        return;
      }
      throw Error('no house to look at');
    });
    await page.waitForTimeout(500);
    return page.evaluate(async () => {
      const card = await ride.homes();
      for (let r = 0; r < 300; r += 12)
        for (let k = 0; k < 12; k++) {
          const x = innerWidth / 2 + r * Math.cos(k),
            y = innerHeight * 0.45 + r * Math.sin(k);
          if (
            document.elementFromPoint(x, y)?.tagName === 'CANVAS' &&
            card.under(ride.sight(x, y))?.id === window.house.id
          )
            return [x, y];
        }
      throw Error('the house is not on the screen');
    });
  };
  // Where the label and the roof are.
  const label = (page) =>
    page.evaluate(() => {
      const b = document.querySelector('#homelabel .back').getBoundingClientRect(),
        line = document.querySelector('#homelabel .down'),
        seen = getComputedStyle(document.getElementById('homelabel')).visibility === 'visible';
      return {
        seen,
        text: [...document.querySelectorAll('#homelabel text')].map((e) => e.textContent),
        left: b.left,
        right: b.right,
        top: b.top,
        bottom: b.bottom,
        tip: [line.x2.baseVal.value, line.y2.baseVal.value],
        width: innerWidth,
        height: innerHeight,
        sheet: document.getElementById('home').getBoundingClientRect().top,
      };
    });
  // First a look at which house it will be, then the same with facts about it.
  const scout = await visit();
  await stand(scout);
  assert.ok(
    !asked.some((p) => /\.(near|schools|flood|fire)\./.test(p)),
    'what is nearby was fetched before a card was open',
  );
  const q = await scout.evaluate(() => {
    const q = window.house;
    return { at: q.at, square: `${q.t.i}_${q.t.j}`, x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2 };
  });
  await scout.close();
  const [x, y] = q.at,
    ring = [x - 900, y - 900, x + 900, y - 900, x + 900, y + 900, x - 900, y + 900];
  made.sold = {
    source: 'Made-up records',
    newest: '2025-09',
    squares: { [q.square]: [[q.x, q.y, 412, '2025-09', 0, '12 Maple St']] },
  };
  made.around = {
    zips: { '00000': [ring] },
    prices: { zips: { '00000': { value: 416000, rent: 2100 } }, month: '2026-11', years: '', areas: [] },
    map: {
      town: 'Maple County',
      main: [],
      side: [],
      counties: [['Maple', q.at, [ring]]],
      cities: [['Maple Town', q.at, [[x - 900, y - 900, 1800, 0, 0, 1800, -1800, 0]]]],
    },
  };
  const school = (far, name, level, grades, pupils, marks, district) => [
    Math.round(x),
    Math.round(y) + far,
    name,
    level,
    grades,
    pupils,
    15.4,
    marks,
    district,
    '00001',
  ];
  made.schools = {
    source: 'Made-up Center',
    url: 'https://example.org/',
    years: { public: '2025-26', private: '2023-24' },
    levels: ['', 'elementary', 'middle', 'high'],
    districts: [['0000001', 'Oak Valley Unified']],
    schools: [
      school(40, 'Screen School', 1, 'K-5', 90, 'v', 0),
      school(60, 'Maple Academy', 3, '9-12', 80, 'p', null),
      school(500, 'Elm Elementary', 1, 'K-5', 423, '', 0),
      school(700, 'Creek Middle', 2, '6-8', 463, '', 0),
    ],
  };
  // No digital flood map, and the longest words there are for wildfire: the card has to fit with them too.
  const maps = {
    source: 'Made-up maps',
    url: 'https://example.org/',
    licence: 'CC0',
    licence_url: 'https://example.org/cc0',
  };
  made.flood = { ...maps, published: '2026-03-04', mapped: 'none', error: 10, zones: [], lines: [] };
  made.fire = {
    ...maps,
    ...{ made: '2024', land: '2022', cell: 240, x: Math.round(x) - 120, y: Math.round(y) + 120, rows: ['24'] },
  };
  const page = await visit();
  const before = await page.evaluate(() => document.getElementById('hud').offsetHeight);
  // Its sale has to be there, or this would be a home that was not sold.
  await page.waitForFunction(() => [...ride.tiles.values()].some((t) => t.homes?.length), null, { timeout: 20000 });
  await page.mouse.click(...(await stand(page)));
  await page.waitForSelector('#home .quick li');
  await page.waitForTimeout(300);
  await t.test('the label is above the house and says the same as the card', async () => {
    const l = await label(page);
    assert.ok(l.seen);
    assert.deepEqual(l.text, ['12 Maple St', 'Sold $412K, Sep 2025']);
    assert.ok(l.bottom < l.tip[1], 'above the roof');
    assert.ok(l.left >= 0 && l.top >= 0 && l.right <= l.width, 'inside the window');
    assert.equal(await page.textContent('#homet'), '12 Maple St');
    assert.equal(await page.textContent('#home .cost'), 'Sold Sep 2025$412KTypical here$416K');
    assert.match(await page.textContent('#home .where'), /^Maple Town, CA 00000$/);
    const bar = await page.evaluate(async () => {
      const { colourOf } = await import('/src/filter.ts'),
        e = document.createElement('i');
      e.style.color = colourOf('2025-09');
      return [
        getComputedStyle(document.querySelector('#home .own')).borderLeftColor,
        document.body.appendChild(e) && getComputedStyle(e).color,
      ];
    });
    assert.equal(bar[0], bar[1], 'the sale has the colour it has in the city');
    assert.match(await page.textContent('#home .quick'), /Groceries~\d+ min/);
    assert.match(await page.getAttribute('#home .quick .time', 'aria-label'), /^about \d+ minute (walk|drive)$/);
  });
  await t.test('flood and wildfire are one line, with no word cut off', async () => {
    const says = page.locator('#homerisk .says');
    assert.match(await says.textContent(), /^No (digital )?flood map, (wild)?fire (medium|up) to very high$/);
    assert.ok(await says.evaluate((e) => e.scrollWidth <= e.clientWidth));
    assert.ok((await page.evaluate(() => document.getElementById('homerisk').offsetHeight)) <= 28);
  });
  await t.test('the readout shows less', async () => {
    assert.ok((await page.evaluate(() => document.getElementById('hud').offsetHeight)) < before / 2);
    assert.ok(await page.isVisible('#st'));
    assert.ok(!(await page.isVisible('#v')));
  });
  await t.test('School opens the closest ones, with the year and who decides', async () => {
    const line = page.locator('#home .quick button[aria-expanded]'),
      part = page.locator('#home .schools');
    assert.match(await line.textContent(), /^Schools~\d+ min$/);
    assert.ok(!(await part.isVisible()));
    await line.click();
    assert.deepEqual(await part.locator('li .name').allTextContents(), [
      'Elm Elementary',
      'Creek Middle',
      'Maple Academy',
    ]);
    const first = part.locator('li').first(),
      last = part.locator('li').last();
    assert.match(
      await first.locator('button').first().textContent(),
      /^Elementary K\u20135Elm Elementary~8 min423 students \u00b7 15 per teacher$/,
    );
    assert.match(await last.textContent(), /Private \u00b7 80 students/);
    assert.ok(await part.getByText('Ask the district which one is yours.').isVisible());
    // The rest of a school comes with a click on it, and one at a time.
    const more = first.locator('.more-of');
    assert.ok(!(await more.isVisible()));
    await first.locator('button').first().click();
    assert.match(
      await more.innerText(),
      /Run by Oak Valley Unified\s+School year 2025-26\s+Source: Made-up Center\s+Go there/,
    );
    await last.locator('button').first().click();
    assert.ok(!(await more.isVisible()));
    assert.match(await last.locator('.more-of').innerText(), /Private school\s+School year 2023-24/);
    assert.doesNotMatch(await page.textContent('#home'), /assigned|score|rating|pupil|Screen School/i);
    await line.press('Enter');
    assert.ok(!(await part.isVisible()));
  });
  await t.test('with Schools closed the whole card fits, and every mark can be hit with a thumb', async () => {
    const [inside, all] = await page.evaluate(() => {
      const b = document.getElementById('home');
      return [b.clientHeight, b.scrollHeight];
    });
    assert.ok(all <= inside, `${all} in ${inside} at 1280 x 720`);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('#home .est')].flatMap((e) => {
        const { width, height } = getComputedStyle(e, '::after');
        return parseFloat(width) >= 44 && parseFloat(height) >= 44 ? [] : [`${width} ${height}`];
      }),
    );
    assert.deepEqual(small, []);
  });
  await t.test('the small map shows the same schools, and not those of OpenStreetMap too', async () => {
    await page.click('#mapx'); // the large one has the switches
    await page.click('#map button:has-text("Schools")');
    const { names, old, left } = await page.evaluate(async () => {
      const { mapSchools, inList } = await import('/src/map-schools.ts');
      for (let n = 0; n < 100 && !mapSchools().length; n++) await new Promise((r) => setTimeout(r, 100));
      const old = [...ride.tiles.values()].flatMap((t) => t.places ?? []).filter((p) => p.cat === 'school');
      return { names: mapSchools().map((s) => s.name), old: old.length, left: old.filter((p) => !inList(p)).length };
    });
    assert.deepEqual(names, ['Maple Academy', 'Elm Elementary', 'Creek Middle']);
    assert.ok(old > 0, 'the piece of the county has a school of its own');
    assert.equal(left, 0);
    assert.equal(asked.filter((p) => p.includes('.schools.')).length, 1, 'the card and the map share one file');
    await page.click('#map button:has-text("Schools")');
    await page.click('#mapx');
  });
  await t.test('a mark says why, by mouse and by keyboard, and sources open', async () => {
    const mark = page.locator('#home .near .est');
    assert.equal(await mark.textContent(), '~ is a guess');
    await mark.click();
    assert.match(await page.textContent('#home .near .why'), /A time with ~ is a guess.*OpenStreetMap/);
    assert.ok(await page.isVisible('#home .near .why'));
    await mark.press('Enter');
    assert.ok(!(await page.isVisible('#home .near .why')));
    await page.click('#home nav button:not(.more)');
    assert.ok(await page.isVisible('#home .src a[href*="openstreetmap.org/copyright"]'));
  });
  await t.test('the ride goes on while the card is open, also after a click in it', async () => {
    for (const spot of ['#home nav button:not(.more)', '#homet', '#home .cost']) {
      await page.click(spot);
      const d = await page.evaluate(() => ride.me.dist);
      await page.keyboard.down('s');
      await page.waitForFunction((d) => ride.me.dist > d + 0.5, d, { timeout: 5000 });
      await page.keyboard.up('s');
      await page.evaluate(() => Object.assign(ride.me, { v: 0 }));
    }
    assert.ok(await page.isVisible('#home'));
  });
  await t.test('the label hides while the house is behind the rider, and stays in the window beside it', async () => {
    await page.evaluate(() => {
      ride.me.a = Math.PI;
    });
    await page.waitForFunction(
      () => getComputedStyle(document.getElementById('homelabel')).visibility === 'hidden',
      null,
      { timeout: 5000 },
    );
    await page.evaluate(() => {
      ride.me.a = 1;
    });
    await page.waitForTimeout(400);
    const l = await label(page);
    assert.ok(!l.seen || (l.left >= 0 && l.right <= l.width));
  });
  await t.test('Escape closes both, and the readout comes back', async () => {
    await page.keyboard.press('Escape');
    assert.ok(!(await page.isVisible('#home')));
    await page.waitForTimeout(100);
    assert.equal((await label(page)).seen, false);
    assert.equal(await page.evaluate(() => document.getElementById('hud').offsetHeight), before);
  });
  await page.close();
  await t.test('a sale that comes after the card is opened still gets on it, and on the label', async () => {
    let arrive;
    hold = { path: '.sold.', until: new Promise((ok) => (arrive = ok)) };
    const slow = await visit();
    await slow.mouse.click(...(await stand(slow)));
    await slow.waitForSelector('#home .quick li');
    assert.ok(!/Sold/.test((await label(slow)).text.join()), 'it is not known yet');
    arrive();
    await slow.waitForFunction(
      () =>
        /Sold \$412K/.test(document.getElementById('homelabel').textContent) &&
        /\$412K/.test(document.querySelector('#home .cost').textContent),
      null,
      { timeout: 20000 },
    );
    await slow.close();
  });
  await t.test('what the tax office wrote down goes on the card, and nothing moves when it comes', async () => {
    const year = new Date().getFullYear();
    made.piece = gzipSync(
      JSON.stringify({
        ...{ x: [Math.round(q.x * 10)], y: [Math.round(q.y * 10)], year: [1956], area: [1556] },
        ...{ beds: [3], baths: [1.5], storeys: [2], address: ['12 Maple Street'] },
        ...{ lot: [6210], worth: [412000], tax: [5120] },
      }),
    );
    made.facts = {
      ...{ years: { worth: year, tax: year - 1 }, note: 'The estimate of the county.' },
      source: {
        ...{ name: 'Maple County', url: 'https://example.org/', licence: 'CC0' },
        ...{ licence_url: 'https://example.org/cc0', date: '2026-11-12' },
      },
      match: 'land',
      squares: { [q.square]: [0, made.piece.length, 1] },
    };
    let arrive;
    hold = { path: '.facts.pack', until: new Promise((ok) => (arrive = ok)) };
    asked.length = 0;
    const home = await visit(),
      spot = await stand(home),
      // The whole card, and where its parts are.
      size = () =>
        home.evaluate(() =>
          ['#home .in', '#home .cost', '#homeschool', '#home .quick'].map((s) => {
            const { top, height } = document.querySelector(s).getBoundingClientRect();
            return [s, Math.round(top), Math.round(height)];
          }),
        );
    assert.ok(!asked.some((p) => p.includes('.facts.')), 'the records were fetched before a card was open');
    await home.mouse.click(...spot);
    await home.waitForSelector('#home .quick li');
    await home.waitForFunction(() => document.querySelector('#homet').textContent === '12 Maple St');
    await home.waitForTimeout(300);
    const before = await size();
    assert.equal(await home.textContent('#home .facts'), 'House');
    arrive();
    await home.waitForFunction(() => /1956/.test(document.querySelector('#home .facts').textContent), null, {
      timeout: 10000,
    });
    assert.deepEqual(await home.locator('#home .facts li').allTextContents(), [
      ...['House', 'Built 1956', '3 bed', '1.5 bath', '1,556 sq ft', '6,210 sq ft lot', 'More'],
    ]);
    assert.deepEqual(await size(), before, 'nothing moves');
    // The value for tax is no price: it waits behind a click, with its year.
    const more = home.locator('#homemore');
    assert.ok(!(await more.isVisible()));
    await home.click('#home .facts button:has-text("More")');
    assert.deepEqual(await more.locator('li').allTextContents(), [
      '2 stories',
      `Value for property tax, ${year}: $412K. Not an asking price.`,
      'The estimate of the county.',
      `Property tax, ${year - 1}: $5,120.`,
    ]);
    await home.click('#home .facts button:has-text("More")');
    assert.deepEqual(await size(), before, 'closed, it is as it was');
    assert.equal(await home.textContent('#homet'), '12 Maple Street', 'the address of the record');
    assert.match(await home.textContent('#home .cost'), /^Sold Sep 2025\$412K/, 'the same address is not said twice');
    await home.click('#home nav button:not(.more)');
    const source = home.locator('#home .src li', { hasText: 'Maple County' });
    assert.match(
      await source.textContent(),
      /size, stories, lot, value for property tax, property tax: Maple County, tax records, Nov 12, 2026, terms: CC0$/,
    );
    assert.equal(await source.locator('a').last().getAttribute('href'), 'https://example.org/cc0');
    await home.click('#home .save');
    await home.waitForSelector('#home .save.on');
    const list = await home.evaluate(async () => {
      const [{ asText }, { savedHomes }] = await Promise.all([import('/src/saved-words.ts'), import('/src/saved.ts')]);
      return asText(savedHomes());
    });
    assert.match(list, /\nBuilt: 1956\nSize: 1,556 sq ft\nBedrooms: 3\nBathrooms: 1.5\n/);
    assert.deepEqual(
      asked.filter((p) => p.includes('.facts.')),
      ['/data/us/06073.facts.json.gz', '/data/us/06073.facts.pack'],
    );
    await home.close();
    delete made.facts;
    delete made.piece;
    hold = { path: '-', until: null };
  });
  await t.test('the card says whether the street has a sidewalk, and nothing moves when the records come', async () => {
    made.piece = gzipSync(
      JSON.stringify({
        ...{ x: [Math.round(q.x * 10)], y: [Math.round(q.y * 10)], year: [1956], area: [1556] },
        ...{ beds: [3], baths: [1.5], storeys: [2], address: ['12 Maple Street'] },
      }),
    );
    made.facts = {
      source: {
        name: 'Maple County',
        url: 'https://example.org/',
        licence: 'CC0',
        licence_url: 'https://example.org/cc0',
        date: '2026-11-12',
      },
      match: 'land',
      squares: { [q.square]: [0, made.piece.length, 1] },
    };
    for (const [sw, says] of [
      ['a', 'Sidewalk: yes'],
      ['5', 'Sidewalk: no'],
      ['', ''], // the map does not say, and the card says nothing of it
    ]) {
      map = walked(sw);
      let arrive;
      hold = { path: '.facts.pack', until: new Promise((ok) => (arrive = ok)) };
      const home = await visit(),
        places = () =>
          home.evaluate(() =>
            ['.in', '.cost', '.walk', '#homeschool', '.quick'].map((s) => {
              const at = document.querySelector(`#home ${s}`)?.getBoundingClientRect();
              return [s, at && Math.round(at.top), at && Math.round(at.height)];
            }),
          );
      await home.mouse.click(...(await stand(home)));
      await home.waitForSelector('#home .quick li');
      await home.waitForFunction(() => document.querySelector('#homet').textContent === '12 Maple St');
      await home.waitForTimeout(300);
      assert.equal(await home.textContent('#home .facts'), `House${says}`);
      const before = await places();
      arrive();
      await home.waitForFunction(() => /1956/.test(document.querySelector('#home .facts').textContent), null, {
        timeout: 10000,
      });
      assert.equal(await home.evaluate(() => document.querySelector('#home .walk')?.textContent ?? ''), says);
      assert.deepEqual(await places(), before, 'nothing moves');
      const [inside, all] = await home.evaluate(() => {
        const b = document.getElementById('home');
        return [b.clientHeight, b.scrollHeight];
      });
      assert.ok(all <= inside, `the card fits: ${all} in ${inside}`);
      assert.equal(/sidewalk/i.test(await home.textContent('#home .src')), says !== '', 'who says so');
      await home.close();
    }
    map = {};
    delete made.facts;
    delete made.piece;
    hold = { path: '-', until: null };
  });
  await t.test('a walk follows the streets once they are here, and is a guess until then', async () => {
    // The house on a street, and a river behind it. Over there is the closest grocery store, a long way round. One on this side is further off
    // in a straight line.
    const nodes = [
        [x - 600, y - 15],
        [x, y - 15],
        [x + 480, y - 15],
        [x + 600, y - 15],
        [x - 100, y + 260],
        [x, y + 260],
        [x + 600, y + 1000],
        [x, y + 1000],
      ].map((p) => p.map(Math.round)),
      pieces = [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 6],
        [4, 5],
        [5, 7],
        [6, 7],
      ],
      steps = (l) => l.map((v, i) => v - (i ? l[i - 1] : 0)),
      all = (v) => pieces.map(() => v),
      place = (n, name) => [...nodes[n], name];
    made.near = {
      updated: '2026-12-30',
      kinds: { grocery: [place(5, 'River Market'), place(2, 'Corner Grocery')], cafe: [place(5, 'River Cafe')] },
    };
    const index = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'tests/fixtures/counties/06073.json.gz'))));
    // All of it in one square. The worker reads `square`, the page the list that says where it is.
    const square = {
        x: steps(nodes.map((p) => p[0] + 1e5)),
        y: steps(nodes.map((p) => p[1] + 1e5)),
        from: steps(pieces.map((p) => p[0])),
        to: pieces.map(([a, b]) => b - a),
        more: all(0),
        road: all(0),
        use: all(31),
        seam: [[], []],
        edge: [],
      },
      streets = (square) => {
        made.pack = gzipSync(JSON.stringify(square));
        made.ways = {
          ...{ origin: index.origin, kinds: ['residential'], roads: [[0, 40]], size: 1e5 },
          ...{ i: [-1], j: [-1], bytes: [made.pack.length] },
        };
      };
    assert.ok(Math.max(...nodes.flat()) < 0, 'the house lies south-west of the middle of the county');
    const rows = (page) =>
      page.evaluate(() =>
        [...document.querySelectorAll('#home .quick li')].map((li) => {
          const { top, height } = li.getBoundingClientRect();
          return {
            text: li.textContent,
            goes: li.querySelector('button')?.title,
            said: li.querySelector('.time').getAttribute('aria-label'),
            top,
            height,
          };
        }),
      );
    let arrive;
    hold = { path: '.ways.', until: new Promise((ok) => (arrive = ok)) };
    streets(square);
    asked.length = 0;
    const walker = await visit(),
      spot = await stand(walker);
    assert.ok(!asked.some((p) => /\.ways\.|route-worker/.test(p)), 'the streets were fetched before a card was open');
    await walker.mouse.click(...spot);
    await walker.waitForSelector('#home .quick li');
    const before = await rows(walker);
    assert.match(before[0].text, /^Groceries~\d+ min$/);
    assert.match(before[0].said, /^about \d+ minute walk$/);
    assert.equal(before[0].goes, 'Go there: River Market');
    arrive();
    await walker.waitForFunction(
      () => /Groceries6 min/.test(document.querySelector('#home .quick').textContent),
      null,
      {
        timeout: 20000,
      },
    );
    const after = await rows(walker);
    assert.equal(after[0].said, '6 minute walk');
    assert.equal(after[0].goes, 'Go there: Corner Grocery', 'the quicker one, not the closer one');
    assert.match(after[1].said, /^about \d+ minute drive$/, 'too far round to walk');
    const where = (all) => all.map(({ top, height }) => [top, height]);
    assert.deepEqual(where(after), where(before), 'nothing moves');
    await walker.click('#home .save');
    await walker.waitForSelector('#home .save.on');
    const list = await walker.evaluate(async () => {
      const [{ asText }, { savedHomes }] = await Promise.all([import('/src/saved-words.ts'), import('/src/saved.ts')]);
      return asText(savedHomes());
    });
    assert.match(list, /\nGroceries: 6 min walk\n/);
    const drive = /Coffee: ~(\d+) min drive/.exec(list)?.[1];
    assert.equal(after[1].said, `about ${drive} minute drive`, 'a saved home says what the card says');
    await walker.click('#home .near .est');
    assert.match(await walker.textContent('#home .near .why'), /Walks follow the streets/);
    await walker.close();
    // A file that cannot be read: the guess stays, marked as one.
    streets({ ...square, from: [] });
    const broken = await visit();
    await broken.mouse.click(...(await stand(broken)));
    await broken.waitForSelector('#home .quick li');
    await broken.waitForTimeout(1500);
    assert.deepEqual(
      (await rows(broken)).map((r) => r.text),
      before.map((r) => r.text),
    );
    await broken.close();
    delete made.ways;
    delete made.pack;
    delete made.near;
  });
  await t.test(
    'who lives around here: one line about the area, and race and ethnicity only when turned on',
    async () => {
      const about = {
          ...{ source: 'Made-up Census', url: 'https://example.org/', years: '2020 to 2024' },
          places: ['06073', '06073008305'],
        },
        [X, Y] = [Math.round(x), Math.round(y)],
        lists = (all) => ({
          values: Object.fromEntries(Object.entries(all).map(([k, [v]]) => [k, v])),
          margins: Object.fromEntries(Object.entries(all).map(([k, [, m]]) => [k, m])),
        });
      made.people = {
        ...{ ...about, names: ['Maple County'], land: [180] },
        rings: [[[X - 900, Y - 900, 1800, 0, 0, 1800, -1800, 0, 0, -1800]]],
        ...lists({
          people: [
            [700000, 4127],
            [0, 352],
          ],
          own: [
            [55, 62],
            [1, 8],
          ],
          age: [
            [364, 384],
            [2, 41],
          ],
          moved: [
            [2014, 2012],
            [1, 2],
          ],
          alone: [
            [34, null],
            [1, null],
          ],
        }),
      };
      made.ethnicity = {
        ...about,
        ...lists({
          white: [
            [28, 40],
            [0, 9],
          ],
          hispanic: [
            [11, 52],
            [0, 7],
          ],
        }),
      };
      // The X of the card stays in the corner while the card is scrolled. Wherever that puts this line, the two share no pixel, and each answers
      // where it is drawn.
      const apart = async (page, how, id = 'homepeople') => {
        const wrong = await page.evaluate((id) => {
          const box = document.getElementById('home'),
            x = box.querySelector('.closer button'),
            line = document.querySelector(`#${id} > button`),
            tall = document.createElement('div'),
            bad = [];
          tall.style.height = '900px'; // so that there is something to scroll, whatever else is on the card
          box.querySelector('.in').append(tall);
          box.scrollTop = 0;
          const top = line.getBoundingClientRect().top - box.getBoundingClientRect().top;
          for (const to of [0, top - 30, top - 10, top, top + 10]) {
            box.scrollTop = to;
            const a = x.getBoundingClientRect();
            for (const e of [line, line.querySelector('.turn'), line.querySelector('.line, .says')]) {
              const b = e.getBoundingClientRect();
              if (a.left < b.right - 0.5 && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
                bad.push(`${e.className || 'button'} under the X at ${Math.round(to)}`);
            }
            const hit = ({ left, top, width, height }) => document.elementFromPoint(left + width / 2, top + height / 2);
            if (!x.contains(hit(a))) bad.push(`the X does not answer at ${Math.round(to)}`);
            if (to > 0 && to <= top && !line.contains(hit(line.querySelector('.turn').getBoundingClientRect())))
              bad.push(`the arrow does not answer at ${Math.round(to)}`);
          }
          tall.remove();
          box.scrollTop = 0;
          return bad;
        }, id);
        assert.deepEqual(wrong, [], `${id} ${how}`);
      };
      const requests = (kind) => asked.filter((p) => p.includes(`.${kind}.`)).length;
      let arrive;
      hold = { path: '.people.', until: new Promise((ok) => (arrive = ok)) };
      asked.length = 0;
      const home = await visit(),
        spot = await stand(home),
        layout = () =>
          home.evaluate(() => [
            document.getElementById('home').scrollHeight,
            ...['#home .in', '#homeschool', '#homepeople', '#home .quick', '#home nav'].flatMap((s) => {
              const { top, height } = document.querySelector(s).getBoundingClientRect();
              return [Math.round(top), Math.round(height)];
            }),
          ]);
      assert.equal(requests('people'), 0, 'fetched before a card was open');
      await home.mouse.click(...spot);
      await home.waitForSelector('#home .quick li');
      await home.waitForTimeout(1000);
      const before = await layout();
      assert.match(await home.textContent('#homepeople button'), /^Around here: Looking/);
      arrive();
      await home.waitForFunction(() => /62% own/.test(document.querySelector('#homepeople button').textContent));
      assert.deepEqual(await layout(), before, 'nothing moves');
      assert.match(await home.textContent('#homepeople button'), /^Around here: 62% own, median age 38/);
      const [inside, all, line] = await home.evaluate(() => {
        const b = document.getElementById('home');
        return [b.clientHeight, b.scrollHeight, document.getElementById('homepeople').offsetHeight];
      });
      assert.ok(line <= 28, `one line, not ${line} pixels`);
      assert.ok(all <= inside, `${all} in ${inside} at 1280 x 720`);
      await apart(home, 'closed');
      await apart(home, 'closed', 'homerisk');
      // By keyboard. What it opens is a table with headers, for a screen reader.
      const button = home.locator('#homepeople > button'),
        more = home.locator('#homepeople .more-people');
      await button.press('Enter');
      assert.equal(await button.getAttribute('aria-expanded'), 'true');
      assert.match(
        await more.innerText(),
        /^About an area of 4,100 people, not about this home\. .*Own their home.*Census tract 83\.05, Maple County, .*Not known: the Census.*2020 to 2024/s,
      );
      await apart(home, 'open');
      const row = home.getByRole('row', { name: /Own their home/ });
      assert.equal(await row.getByRole('rowheader').textContent(), 'Own their home');
      assert.deepEqual(await row.getByRole('cell').allTextContents(), ['62% \u00b18', '55%']);
      assert.deepEqual(
        await home
          .getByRole('row', { name: /Living alone/ })
          .getByRole('cell')
          .allTextContents(),
        [...['not known', '34%']],
      );
      // Off at first, and then it is not asked for.
      const box = home.getByRole('switch', { name: 'Race and ethnicity, from the US Census' });
      assert.equal(await box.isChecked(), false);
      assert.match(await more.innerText(), /fair housing law forbids/);
      assert.doesNotMatch(await more.innerText(), /Hispanic/);
      assert.equal(requests('ethnicity'), 0, 'asked for while it is off');
      await box.press('Space');
      await home.getByRole('row', { name: /Hispanic or Latino, of any race/ }).waitFor();
      assert.equal(requests('ethnicity'), 1);
      const colors = await more.evaluate((e) => [
        ...new Set([...e.querySelectorAll('.bar > :first-child')].map((b) => getComputedStyle(b).backgroundColor)),
      ]);
      assert.equal(colors.length, 1, 'every bar has the same color');
      assert.doesNotMatch(await home.textContent('#homepeople > button'), /Hispanic|White/);
      // The link to this spot says nothing of it. The choice is kept for the next visit, until it is turned off.
      assert.doesNotMatch(home.url(), /ethnic|people/);
      await box.press('Space');
      assert.doesNotMatch(await more.innerText(), /Hispanic/);
      assert.match(await home.evaluate(() => JSON.stringify(localStorage)), /ethnicity[^a-z]*false/);
      await home.close();
      const phone = await visit(true);
      await phone.touchscreen.tap(...(await stand(phone)));
      await phone.waitForFunction(() =>
        /62% own/.test(document.querySelector('#homepeople button')?.textContent ?? ''),
      );
      await apart(phone, 'closed, on a phone');
      await apart(phone, 'closed, on a phone', 'homerisk');
      await phone.evaluate(() => document.querySelector('#homepeople > button').click());
      await apart(phone, 'open, on a phone');
      await phone.close();
      delete made.people;
      delete made.ethnicity;
    },
  );
  await t.test('on a phone the card covers at most half, with the label above it', async () => {
    const phone = await visit(true);
    await phone.touchscreen.tap(...(await stand(phone)));
    await phone.waitForSelector('#home .quick li');
    await phone.waitForTimeout(1200);
    const l = await label(phone);
    assert.equal(l.width, 390, 'nothing makes the page wider than the phone');
    assert.ok(l.sheet >= l.height / 2 - 1, `the card starts at ${l.sheet} of ${l.height}`);
    assert.ok(l.seen && l.bottom < l.sheet && l.left >= 0 && l.right <= l.width);
    assert.ok(l.tip[1] < l.sheet, 'the roof is above the card too');
    // However long the card gets, its last row stays in view.
    await phone.tap('#home .fold');
    const row = await phone.evaluate(() => {
      const b = document.getElementById('home'),
        { top, bottom } = b.querySelector('nav').getBoundingClientRect();
      return { scrolls: b.scrollHeight > b.clientHeight, top, bottom, height: innerHeight };
    });
    assert.ok(row.scrolls && row.top > row.height / 2 && row.bottom <= row.height + 1, JSON.stringify(row));
    await phone.evaluate(() => document.getElementById('home').scrollTo(0, 0));
    await phone.tap('#home .x');
    assert.ok(!(await phone.isVisible('#home')));
    await phone.close();
  });
  assert.deepEqual(errors, []);
});
