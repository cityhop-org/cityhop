// Rides over county lines, with pieces of real counties from tests/fixtures/lines/: from Denver into Jefferson County and back, and from New
// York's own map into Brooklyn. Then to where no county is, or where it does not come. Nowhere may the ground end with sky behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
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
const places = (path) => {
  if (path === '/') return 'web/index.html';
  if (path.startsWith('/data/us/')) return 'tests/fixtures/lines/' + path.slice(9);
  return path.startsWith('/data/') ? 'public-data/' + path.slice(6) : 'web' + path;
};
// Files that are made up here, by their address.
const made = {};
let asked = [],
  online = null, // the list of files as it is online, or none, as on a computer with the files in one folder
  broken = () => false;
const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname.replace(/^\/us\/\w+\/(\d{5})\/mark\./, '/data/us/$1.'),
      file = join(ROOT, places(path));
    asked.push(path);
    if (online && path === '/us/versions/08.json') return res.writeHead(200).end(JSON.stringify(online));
    if (broken(path)) return res.writeHead(503).end();
    const piece = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    if (Buffer.isBuffer(made[path])) return res.writeHead(206).end(made[path].subarray(+piece[1], +piece[2] + 1));
    if (made[path]) return res.writeHead(200).end(gzipSync(JSON.stringify(made[path])));
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    const type = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' };
    if (extname(file) === '.ts') return res.writeHead(200, type).end(read(file));
    const part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || ''),
      from = part ? +part[1] : 0,
      to = Math.min(part ? +part[2] : Infinity, statSync(file).size - 1),
      body = Buffer.alloc(to - from + 1),
      f = openSync(file);
    readSync(f, body, 0, body.length, from);
    closeSync(f);
    res.writeHead(part ? 206 : 200, type).end(body);
  }),
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
await new Promise((done) => server.listen(0, '127.0.0.1', done));
test.after(async () => {
  await browser.close();
  server.close();
});
const errors = [];
async function visit(query, bad = () => false) {
  asked = [];
  errors.length = 0;
  broken = bad;
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    navigator.clipboard.writeText = (t) => ((window.copied = t), Promise.resolve());
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/${query}`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 40000 });
  // Rides without a stop, above the roofs. Notes when that fails, and when there is nothing below or ahead.
  await page.evaluate(() => {
    const me = ride.me,
      log = (window.log = { stops: 0, nothing: 0, deepest: 0, was: null });
    window.go = { v: 0 };
    const look = () => {
      const was = log.was;
      if (window.go.v) {
        Object.assign(me, { v: window.go.v, z: 40, held: true });
        if (was && Math.hypot(me.x - was.x, me.y - was.y) < 0.001) log.stops++;
        if (was && me.h !== null && was.h !== null) log.deepest = Math.max(log.deepest, Math.abs(me.h - was.h));
      }
      // While the squares around come and go, this land is laid again now and then: what counts is that it does not stay away.
      const ahead = [0, 200, 500, 900].map((d) => ride.ground(me.x + Math.sin(me.a) * d, me.y + Math.cos(me.a) * d));
      log.nothing = ahead.includes(null) ? log.nothing + 1 : 0;
      log.ahead = ahead;
      log.was = { x: me.x, y: me.y, h: me.h };
      requestAnimationFrame(look);
    };
    look();
  });
  return page;
}
const turn = (page, degrees, v) =>
    page.evaluate(
      ([a, v]) => {
        ride.me.a = (a * Math.PI) / 180;
        window.log.was = null;
        window.go.v = v;
      },
      [degrees, v],
    ),
  until = (page, what, arg) => page.waitForFunction(what, arg, { timeout: 60000 }),
  titled = (page, name) => until(page, (n) => document.title.includes(n), name),
  solid = (page) => until(page, () => window.log.nothing === 0 && window.log.ahead && !window.log.ahead.includes(null)),
  settled = (page) =>
    until(page, () => [...ride.tiles.values()].every((t) => t.g && !t.stale) && !ride.stats().missing),
  text = (page, id) => page.textContent('#' + id),
  // Buildings and named streets within 400 m of the rider, west and east of a line in metres of the page.
  around = (page, line) =>
    page.evaluate((line) => {
      const sides = { west: { homes: 0, streets: 0 }, east: { homes: 0, streets: 0 } },
        put = (x, y, what) => {
          if (Math.hypot(x - ride.me.x, y - ride.me.y) < 400) sides[x < line ? 'west' : 'east'][what]++;
        };
      for (const t of ride.tiles.values()) {
        for (const P of t.outlines ?? []) if (P?.length) put(t.i * 512 + P[0][0], t.j * 512 + P[0][1], 'homes');
        for (const [, P] of t.roads ?? []) put(t.i * 512 + P[0][0], t.j * 512 + P[0][1], 'streets');
      }
      return sides;
    }, line);

// Waits for them, for a slow machine takes its time.
async function both(page, line, what) {
  let sides = {};
  for (let n = 0; n < 200; n++) {
    sides = await around(page, line);
    if (Object.values(sides).every((s) => s.homes > 20 && s.streets > 2)) return;
    await page.waitForTimeout(300);
  }
  assert.fail(`${what}, one side is missing: ${JSON.stringify(sides)}`);
}

const DENVER = '?town=08031&spot=39.758500,-105.050000,270';
test('from Denver into Jefferson County and back, without a stop', async () => {
  const page = await visit(DENVER);
  await until(page, () => document.getElementById('ll').textContent.includes('zip'));
  await settled(page);
  // The line is Sheridan Boulevard.
  const line = (await page.evaluate(() => ride.me.x)) - 275,
    row = await page.evaluate(() => ride.me.y);
  await until(page, () =>
    [...ride.tiles.values()].some((t) => t.i * 512 + 512 < ride.me.x - 500 && t.outlines?.length),
  );
  await settled(page);
  await both(page, line, 'seen from Denver');
  assert.ok((await page.title()).includes('Denver'));
  await turn(page, 270, 25);
  await titled(page, 'Jefferson County');
  await turn(page, 270, 0);
  assert.equal(await page.evaluate(() => window.log.stops), 0, 'it went on');
  assert.ok((await page.evaluate(() => window.log.deepest)) < 1.5, 'over level ground');
  await settled(page);
  await both(page, line, 'seen from Jefferson County');
  // All that is said about the place is about this county now.
  await until(page, () => /\$\d/.test(document.getElementById('ph').textContent));
  assert.match(await text(page, 'll'), /zip 80(212|214|033)/);
  await page.click('#share');
  await until(page, () => window.copied);
  assert.match(await page.evaluate(() => window.copied), /\?town=08059&spot=39\.75/);
  // A place of this county is a ride, not another page.
  const from = await page.evaluate(() => ({ x: ride.me.x, y: ride.me.y }));
  await page.fill('#q', 'Wheat Ridge Library');
  await until(page, () => /Library/.test(document.querySelector('#results .opt b')?.textContent ?? ''));
  await page.keyboard.press('Enter');
  // The library is some 500 m away. The rider is still rolling to a stop, so a metre says nothing: this went on too early, and then the search
  // put the rider at the library after all, facing away from Denver.
  await until(page, ({ x, y }) => Math.hypot(ride.me.x - x, ride.me.y - y) > 100, from);
  assert.ok(
    (await page.evaluate(() => Math.hypot(ride.me.x, ride.me.y))) < 20000,
    'it lies here, in the metres of this page',
  );
  assert.ok(
    (await page.title()).includes('Jefferson'),
    `${await page.title()} ${await text(page, 'll')} ${await page.evaluate((l) => ride.me.x - l, line)}`,
  );
  // Back from near the line. From the library it is so far that a slow machine, which rides less in each second, would not get there in time.
  await page.evaluate(([x, y]) => Object.assign(ride.me, { x, y }), [line - 250, row]);
  await settled(page);
  await turn(page, 90, 25);
  await titled(page, 'Denver');
  await turn(page, 90, 0);
  assert.equal(await page.evaluate(() => window.log.stops), 0);
  await solid(page);
  assert.deepEqual(errors, []);
  await page.close();
});
test('the county line is drawn, says once that it was crossed, and has a switch', async () => {
  // The pieces of the counties come without their towns, so this is a made-up one around the start.
  const near = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'tests/fixtures/lines/08031.around.json.gz')))),
    { start } = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'tests/fixtures/lines/08031.json.gz')))),
    [x, y] = start.map(Math.round);
  near.map.cities = [['Acorn', [x, y], [[x - 200, y - 300, 600, 0, 0, 600, -600, 0, 0, -600]]]];
  made['/data/us/08031.around.json.gz'] = near;
  const page = await visit(DENVER),
    lines = () => page.evaluate(() => ride.borders?.() ?? null),
    sign = () => page.evaluate(() => [...document.querySelectorAll('#marks .end')].map((e) => e.textContent).join());
  await until(page, () => ride.borders?.()?.counties > 0);
  assert.deepEqual(Object.keys(await lines()), ['counties'], 'only that one is on at the start');
  // Up to the line: both names hang there.
  await page.evaluate(() => Object.assign(ride.me, { x: ride.me.x - 200, v: 0, h: null }));
  await until(page, () => /Jefferson County.*Denver County/.test(document.querySelector('.end')?.textContent ?? ''));
  await page.evaluate(() => {
    window.heard = [];
    new MutationObserver(() => {
      const t = document.getElementById('said').textContent;
      if (t) window.heard.push(t);
    }).observe(document.getElementById('said'), { childList: true });
  });
  await turn(page, 270, 25);
  await until(page, () => window.heard.length > 0);
  await titled(page, 'Jefferson County');
  await turn(page, 270, 0);
  await page.waitForTimeout(1500);
  assert.deepEqual(await page.evaluate(() => window.heard), ['Now in Jefferson County']);
  // Off: nothing is left of it, and the choice is kept.
  await page.click('#lay');
  await page.click('#lay-counties');
  await until(page, () => !Object.keys(ride.borders()).length);
  assert.equal(await sign(), '');
  const off = () => page.evaluate(() => JSON.parse(localStorage.getItem('city-ride-ui')).off);
  assert.deepEqual((await off()).sort(), ['cities', 'counties', 'districts', 'fire', 'flood', 'zips', 'zones']);
  for (const id of ['districts', 'cities', 'zips']) {
    await page.click(`#lay-${id}`);
    await until(page, (id) => Object.keys(ride.borders()).join() === id, id);
    await page.click(`#lay-${id}`);
    await until(page, () => !Object.keys(ride.borders()).length);
  }
  delete made['/data/us/08031.around.json.gz'];
  assert.deepEqual(errors, []);
  await page.close();
});
test('a click on a line or its sign shows both sides, each with its own facts', async () => {
  // Homes sold and a school for each county, in its own metres. West of the line they cost 800, east of it 400.
  const price = { '08031': 400, '08059': 800 };
  for (const code of Object.keys(price)) {
    const { start } = JSON.parse(gunzipSync(readFileSync(join(ROOT, `tests/fixtures/lines/${code}.json.gz`)))),
      // The start of each file is the same spot on the line.
      x = Math.round(start[0]) + (code === '08031' ? 120 : -120),
      y = Math.round(start[1]),
      at = [Math.floor(x / 512), Math.floor(y / 512)],
      sale = (k) => [x - at[0] * 512, y - at[1] * 512, k, '2026-05', 0, '1 Made Up Street'];
    made[`/data/us/${code}.sold.json.gz`] = {
      source: `Records of ${code}`,
      newest: '2026-06-30',
      squares: { [at.join('_')]: [sale(price[code]), sale(price[code] + 20), sale(price[code] - 20)] },
    };
    made[`/data/us/${code}.schools.json.gz`] = {
      source: 'A list',
      url: 'https://example.org/',
      licence: 'none',
      years: { public: '2025-26', private: '2023-24' },
      levels: ['', 'elementary'],
      districts: [[code === '08031' ? '0803360' : '0804800', `District of ${code}`]],
      schools: [[x, y, `School of ${code}`, 1, 'K-5', 300, 15, '', 0, '1']],
    };
  }
  const page = await visit(DENVER),
    line = (await page.evaluate(() => ride.me.x)) - 275;
  await settled(page);
  await until(page, () => ride.borders?.()?.counties > 0);
  await page.evaluate((x) => Object.assign(ride.me, { x, v: 0, h: null }), line + 60);
  await until(page, () => /Jefferson County/.test(document.querySelector('.end')?.textContent ?? ''));
  assert.ok(!asked.some((p) => /sides/.test(p)), 'nothing of it is fetched before the click');
  await page.click('.end');
  const cells = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('#sides tr')]
        .filter((r) => r.cells.length === 2)
        .map((r) => [...r.cells].map((c) => c.textContent)),
    );
  await until(page, () => document.querySelectorAll('#sides tbody tr').length > 4);
  let all = await cells();
  const first = all[0];
  assert.match(first[0], /Across the line.*Jefferson County/s);
  assert.match(first[1], /This side.*Denver County/s);
  const sold = all.find(([a]) => /middle of/.test(a));
  assert.match(sold[0], /\$800K.*middle of 3 homes.*Jul 2025 to Jun 2026/);
  assert.match(sold[1], /\$400K.*middle of 3 homes/);
  assert.ok(
    all.some(([a, b]) => /Jefferson County School District/.test(a) && /Denver County School District 1/.test(b)),
  );
  assert.ok(all.some(([a]) => /15 per teacher/.test(a)));
  const said = await text(page, 'sides');
  assert.match(said, /Zillow Research, \w+ 20\d\d/, 'with its date');
  assert.match(said, /Records of 08059.*Records of 08031/s);
  assert.match(said, /School districts: NCES, 2025-26/, 'a school year is no month');
  // Escape closes it. Then the line itself, where the street meets it.
  await page.keyboard.press('Escape');
  assert.ok(await page.evaluate(() => document.getElementById('sides').hidden));
  const spot = await page.evaluate((line) => {
    for (let y = innerHeight - 10; y > 0; y--) {
      const { from, way } = ride.sight(innerWidth / 2, y),
        t = (ride.me.h + 0.3 - from[2]) / way[2];
      if (t > 0 && from[0] + way[0] * t <= line) return [innerWidth / 2, y];
    }
    return null;
  }, line);
  await page.mouse.click(...spot);
  await until(
    page,
    () => !document.getElementById('sides').hidden && document.querySelectorAll('#sides tbody tr').length > 4,
  );
  // From the other side the two change places.
  await page.click('#sides .shut');
  await page.evaluate((x) => Object.assign(ride.me, { x, a: Math.PI / 2, v: 0, h: null }), line - 60);
  await until(page, () => /^Denver County/.test(document.querySelector('.end')?.textContent ?? ''));
  await page.click('.end');
  await until(page, () => /Across the line\s*Denver County/.test(document.getElementById('sides').textContent));
  all = await cells();
  assert.match(all.find(([a]) => /middle of/.test(a))[0], /\$400K/);
  for (const k of Object.keys(made)) delete made[k];
  assert.deepEqual(errors, []);
  await page.close();
});
// Tax records for every home on the page, each in the file and the metres of its own county.
async function taxed(page, year) {
  const spots = await page.evaluate(async () => {
    const { buildings } = await import('/src/homes.ts'),
      { toLatLon, toLocal } = await import('/src/geo.ts'),
      { countyAt } = await import('/src/county.ts'),
      { originOf } = await import('/src/files.ts'),
      out = {};
    for (const q of [...ride.tiles.values()].flatMap((t) => buildings(t))) {
      const code = countyAt(...q.at),
        origin = await originOf(code);
      if (!origin) continue;
      const [x, y] = toLocal(...toLatLon(...q.at), origin),
        [i, j] = [x, y].map((v) => Math.floor(v / 512));
      ((out[code] ??= {})[`${i}_${j}`] ??= []).push([x - i * 512, y - j * 512]);
    }
    return out;
  });
  for (const [code, squares] of Object.entries(spots)) {
    if (!year[code]) continue;
    const packs = [],
      index = {};
    let to = 0;
    for (const [k, list] of Object.entries(squares)) {
      const pack = gzipSync(
        JSON.stringify({
          x: list.map((p) => Math.round(p[0] * 10)),
          y: list.map((p) => Math.round(p[1] * 10)),
          year: list.map(() => year[code]),
          address: list.map(() => '1 Made Up Street'),
        }),
      );
      packs.push(pack);
      index[k] = [to, pack.length, list.length];
      to += pack.length;
    }
    made[`/data/us/${code}.facts.pack`] = Buffer.concat(packs);
    made[`/data/us/${code}.facts.json.gz`] = {
      source: {
        ...{ name: `Office of ${code}`, url: 'https://example.org/', licence: 'CC0' },
        ...{ licence_url: 'https://example.org/cc0', date: '2026' },
      },
      match: 'land',
      squares: index,
    };
  }
}
// How many buildings are dark blue, as homes from 2015 on, pale yellow, as those before 1940, or grey, on each side of the line.
const dyed = (page, line) =>
  page.evaluate(async (line) => {
    const { inkAt } = await import('/src/over-homes.ts'),
      { mPaint } = await import('/src/paint.ts'),
      sides = { west: { old: 0, young: 0, grey: 0 }, east: { old: 0, young: 0, grey: 0 } };
    for (const t of ride.tiles.values())
      for (const it of t.items ?? []) {
        const x = t.i * 512 + it.x,
          ink = inkAt(t, it.n);
        if ((it.mesh ?? t.far)?.material !== mPaint || Math.abs(x - line) < 30) continue;
        if (Math.hypot(x - ride.me.x, t.j * 512 + it.y - ride.me.y) > 450) continue;
        sides[x < line ? 'west' : 'east'][ink ? (ink[2] > ink[0] ? 'young' : 'old') : 'grey']++;
      }
    return sides;
  }, line);
async function dyedAs(page, line, fits, what) {
  let sides = {};
  for (let n = 0; n < 100; n++) {
    sides = await dyed(page, line);
    if (fits(sides)) return;
    await page.waitForTimeout(300);
  }
  assert.fail(`${what}: ${JSON.stringify(sides)}`);
}
test('what shows over homes goes on over the line, and a county without the records says so', async (t) => {
  t.after(() => {
    for (const k of Object.keys(made)) delete made[k];
  });
  const first = await visit(DENVER),
    line = (await first.evaluate(() => ride.me.x)) - 275;
  await until(first, () =>
    [...ride.tiles.values()].some((q) => q.i * 512 + 512 < ride.me.x - 500 && q.outlines?.length),
  );
  await settled(first);
  // Everything in Denver is from 1924, and in Jefferson County from 2016.
  await taxed(first, { '08031': 1924, '08059': 2016 });
  await first.close();
  const cross = async (page) => {
      await until(page, () => !document.getElementById('overkey')?.hidden);
      await settled(page);
      await turn(page, 270, 25);
      await titled(page, 'Jefferson County');
      await turn(page, 270, 0);
      await settled(page);
    },
    key = (page) => page.textContent('#overkey'),
    YEARS = /^Year built.*Before 1940.*2015 on.*Not known$/;
  const page = await visit(DENVER + '&show=year');
  await cross(page);
  await dyedAs(
    page,
    line,
    ({ west, east }) => west.young > 20 && !west.old && east.old > 20 && !east.young,
    'each side by the records of its own county',
  );
  assert.match(await key(page), YEARS);
  await page.click('#filt');
  await until(page, () => document.querySelector('#filter [value=year]')?.disabled === false);
  assert.deepEqual(errors, []);
  await page.close();
  // The same ride, but the next county has no such records.
  for (const k of Object.keys(made)) if (k.includes('08059')) delete made[k];
  const other = await visit(DENVER + '&show=year');
  await until(other, () => /Not known$/.test(document.getElementById('overkey')?.textContent ?? ''));
  await cross(other);
  await until(other, () => /No open tax records here yet$/.test(document.getElementById('overkey').textContent));
  await dyedAs(
    other,
    line,
    ({ west, east }) => west.grey > 20 && !west.old && !west.young && east.old > 20,
    'grey where nobody knows, and the homes behind keep their color',
  );
  await other.click('#filt');
  await until(other, () =>
    /No open tax records here yet/.test(
      document.querySelector('#filter .pick:has([value=year]) small')?.textContent ?? '',
    ),
  );
  await other.click('#filter .shut');
  // Back in Denver they are known again.
  await turn(other, 90, 25);
  await titled(other, 'Denver');
  await turn(other, 90, 0);
  await until(other, () => /Not known$/.test(document.getElementById('overkey').textContent));
  assert.deepEqual(errors, []);
  await other.close();
});
// The card of the home closest to this row, so many metres east of a line.
const openHome = (page, line, far) =>
    page.evaluate(
      async ([x, far]) => {
        const { buildings } = await import('/src/homes.ts'),
          all = [...ride.tiles.values()].flatMap((t) => buildings(t)).filter((q) => q.kind === 1),
          off = (q) => Math.hypot(q.at[0] - x - far, q.at[1] - ride.me.y);
        await (await ride.homes()).openAt(...all.sort((a, b) => off(a) - off(b))[0].at);
      },
      [line, far],
    ),
  // How high a part of the card is, and where all parts are.
  layoutOf = (page, id) =>
    page.evaluate((id) => {
      const part = document.getElementById(id);
      return [part.offsetHeight, ...[...part.parentElement.children].map((e) => e.offsetTop)];
    }, id);
test('school districts: their line, and what the card of a home near it says', async () => {
  const page = await visit(DENVER),
    line = (await page.evaluate(() => ride.me.x)) - 275;
  await settled(page);
  assert.ok(!asked.some((p) => p.includes('districts')), 'nothing is asked for before someone wants it');
  const card = (far) => openHome(page, line, far),
    places = () => layoutOf(page, 'homeschool');
  let go;
  await page.route('**/*districts.json.gz', async (route) => {
    await new Promise((ok) => (go = ok));
    await route.continue();
  });
  await card(60);
  await until(page, () => /Looking/.test(document.getElementById('homeschool')?.textContent ?? ''));
  await page.waitForTimeout(1500); // the rest of the card is here by then
  const before = await places();
  go();
  await until(page, () => /ask the district/.test(document.getElementById('homeschool')?.textContent ?? ''));
  assert.deepEqual(await places(), before, 'nothing moved');
  await page.unroute('**/*districts.json.gz');
  await page.click('#homeschool button');
  assert.match(
    await page.textContent('#homeschool .more-schools'),
    /Denver County School District 1 here.*\d+ ft (north|south)?west: Jefferson County School District/,
  );
  await card(500);
  await until(page, () => /School District 1/.test(document.querySelector('#homeschool button')?.textContent ?? ''));
  assert.match(await page.textContent('#homeschool button'), /School year 2025-26/);
  await page.keyboard.press('Escape');
  await page.click('#lay');
  await page.click('#lay-districts');
  await page.click('#layered .x');
  await until(page, () => ride.borders?.()?.counties > 0);
  // The county line is theirs too, and says so.
  await page.evaluate((x) => Object.assign(ride.me, { x, v: 0, h: null }), line + 60);
  await until(page, () => {
    const t = document.querySelector('.end')?.textContent ?? '';
    return (
      /Jefferson County\nJefferson County School District/.test(t) &&
      /Denver County\nDenver County School District 1/.test(t)
    );
  });
  assert.deepEqual(errors, []);
  await page.close();
});
test('school zones: the card names the schools, warns near a border, and the lines have a switch', async (t) => {
  // The file starts on the county line. Two zones in its metres, with their border 175 m east of the county line. High schools are by choice.
  const { start } = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'tests/fixtures/lines/08031.json.gz')))),
    [x, y] = start.map(Math.round),
    ring = (from, to) => [from, y - 2000, to - from, 0, 0, 4000, from - to, 0, 0, -4000],
    path = '/data/us/08031.zones.json.gz';
  made[path] = {
    ...{ source: 'Made-up Schools', url: 'https://example.org/', licence: 'CC0' },
    ...{ licence_url: 'https://example.org/terms', year: '2026-27', note: 'There are magnet schools too.' },
    must_say: 'Words they ask for.',
    zones: [
      [0, [['Oak School', 'K-8', null, null]], [0]],
      [0, [['Elm Elementary', 'K-5', null, null]], [1]],
      [1, [['Birch Middle', '6-8', null, null]], [1]],
      [2, [], [0, 1]],
    ],
    rings: [ring(x - 2000, x + 175), ring(x + 175, x + 3000)],
  };
  t.after(() => {
    delete made[path];
    online = null;
  });
  const files = Object.fromEntries(['map', 'find', 'water', 'around', 'districts'].map((k) => [k, 'mark']));
  online = { '08031': { ...files, zones: 'mark' }, '08059': files };
  const page = await visit(DENVER),
    line = (await page.evaluate(() => ride.me.x)) - 275;
  await settled(page);
  assert.ok(!asked.some((p) => /zones\.json/.test(p)), 'nothing is asked for before someone wants it');
  let go;
  await page.route('**/*zones.json.gz', async (route) => {
    await new Promise((ok) => (go = ok));
    await route.continue();
  });
  await openHome(page, line, 215);
  await until(page, () => /Looking/.test(document.getElementById('homeschool')?.textContent ?? ''));
  await page.waitForTimeout(1500); // the rest of the card is here by then
  const before = await layoutOf(page, 'homeschool');
  assert.ok(before[0] < 60, `two lines, not ${before[0]}`);
  go();
  await until(page, () => /Elm/.test(document.getElementById('homeschool').textContent));
  assert.deepEqual(await layoutOf(page, 'homeschool'), before, 'nothing moved');
  await page.unroute('**/*zones.json.gz');
  const button = page.getByRole('button', {
    name: /School District 1.*Zoned for Elm \u00b7 Birch \u00b7 high by choice/,
  });
  assert.match(await button.textContent(), /near a border/);
  assert.match(await text(page, 'credit'), /School zones: Made-up Schools.*Words they ask for\./);
  // By keyboard, and it says whether it is open.
  await button.press('Enter');
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  const more = page.locator('#homeschool .more-schools');
  assert.match(
    await more.innerText(),
    /Elm Elementary \(K.5\).*Birch Middle \(6.8\).*By choice, no zone.*2026-27\. Ask the district to be sure.*zone of Oak School starts about \d+ ft west.*ask the district.*not the whole story. There are magnet schools too\..*School zones: Made-up Schools, terms/s,
  );
  await button.press('Enter');
  assert.ok(!(await more.isVisible()));
  // Far from a border there is no other zone, and a school with all grades is named once.
  await openHome(page, line, 500);
  await until(page, () => /Elm/.test(document.querySelector('#homeschool button')?.textContent ?? ''));
  assert.ok(!(await page.isVisible('#homeschool .close')));
  await openHome(page, line, 60);
  await until(page, () =>
    /Zoned for Oak \u00b7 high by choice/.test(document.querySelector('#homeschool button')?.textContent ?? ''),
  );
  // Over the county line nobody publishes zones, and the card does not speak of them.
  await both(page, line, 'seen from Denver');
  await openHome(page, line, -300);
  await until(page, () =>
    /^Jefferson County School/.test(document.querySelector('#homeschool button')?.textContent ?? ''),
  );
  assert.doesNotMatch(await text(page, 'homeschool'), /zone/i);
  await page.keyboard.press('Escape');
  await page.click('#lay');
  await page.click('#lay-zones');
  await page.click('#layered .x');
  // The middle schools differ too, and there is one line for both.
  await until(page, () => ride.borders?.()?.middles > 0);
  await page.evaluate((x) => Object.assign(ride.me, { x, a: -Math.PI / 2, v: 0, h: null }), line + 235);
  await until(page, () => {
    const t = document.querySelector('.end')?.textContent ?? '';
    return /Oak School zone/.test(t) && /Elm Elementary zone/.test(t);
  });
  await page.click('.end');
  await until(page, () => /Oak School.*Elm Elementary/s.test(document.getElementById('sides')?.textContent ?? ''));
  await page.click('#sides .shut');
  await page.click('#lay');
  await page.click('#lay-zones');
  await until(page, () => !ride.borders()?.middles);
  assert.ok(!asked.some((p) => /08059\.zones/.test(p)), 'nobody asks for a file that is not there');
  assert.deepEqual(errors, []);
  await page.close();
});
test('flood and wildfire: one line on the card, what it means behind it, and two layers with a legend', async (t) => {
  // Made-up zones in the metres of Denver's file: AE from 15 m east of a house on, and west of that 100 m of zone X with moderate risk.
  // The squares of the fire map are medium, and very high from 700 m east of the county line on.
  const { start } = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'tests/fixtures/lines/08031.json.gz')))),
    [x, y] = start.map(Math.round),
    about = {
      source: 'Made-up maps',
      url: 'https://example.org/',
      licence: 'CC0',
      licence_url: 'https://example.org/cc0',
    },
    flood = '/data/us/08031.flood.json.gz',
    fire = '/data/us/08031.fire.json.gz';
  made[fire] = {
    ...about,
    ...{ made: '2024', land: '2022', cell: 240, x: x - 2400, y: y + 2400 },
    rows: Array(20).fill('2'.repeat(13) + '4'.repeat(7)),
  };
  const files = Object.fromEntries(['map', 'find', 'water', 'around', 'districts'].map((k) => [k, 'mark']));
  online = { '08031': { ...files, flood: 'mark', fire: 'mark' }, '08059': { ...files, flood: 'mark' } };
  t.after(() => {
    for (const k of [flood, fire, '/data/us/08059.flood.json.gz']) delete made[k];
    online = null;
  });
  const page = await visit(DENVER),
    line = (await page.evaluate(() => ride.me.x)) - 275,
    says = () => page.evaluate(() => document.querySelector('#homerisk button')?.textContent ?? ''),
    // Says what was there instead.
    opened = async (re) => {
      for (let n = 0; n < 100 && !re.test(await says()); n++) await page.waitForTimeout(100);
      assert.match(await says(), re);
    };
  await settled(page);
  const edge =
    Math.round(
      await page.evaluate(
        async ([x, y]) => {
          const { buildings } = await import('/src/homes.ts'),
            off = (q) => Math.hypot(q.at[0] - x, q.at[1] - y);
          return [...ride.tiles.values()]
            .flatMap((t) => buildings(t))
            .filter((q) => q.kind === 1)
            .sort((a, b) => off(a) - off(b))[0].at[0];
        },
        [line + 160, y],
      ),
    ) + 15;
  made[flood] = {
    ...about,
    published: '2026-03-04',
    mapped: 'all',
    error: 5,
    zones: [
      [1, 'AE', [0, 1]],
      [3, 'X', [0, 2]],
    ],
    lines: [
      [edge, y - 2000, 0, 4000],
      [edge, y + 2000, 2000, 0, 0, -4000, -2000, 0],
      [edge, y + 2000, -100, 0, 0, -4000, 100, 0],
    ],
  };
  made['/data/us/08059.flood.json.gz'] = { ...made[flood], mapped: 'none', zones: [], lines: [] };
  assert.ok(!asked.some((p) => /\.(flood|fire)\./.test(p)), 'nothing is asked for before someone wants it');
  let go;
  await page.route('**/*flood.json.gz', async (route) => {
    await new Promise((ok) => (go = ok));
    await route.continue();
  });
  await openHome(page, line, 300);
  await opened(/^Flood and wildfire/);
  await page.waitForTimeout(1500);
  const before = await layoutOf(page, 'homerisk');
  assert.ok(before[0] <= 28, `one line, not ${before[0]}`);
  go();
  await opened(/^Flood (zone )?AE/);
  assert.match(await says(), /, (wild)?fire (medium|up) to very high$/);
  assert.deepEqual(await layoutOf(page, 'homerisk'), before, 'nothing moved');
  const cut = await page.evaluate(() => {
    const e = document.querySelector('#homerisk .says');
    return e.scrollWidth > e.clientWidth;
  });
  assert.ok(!cut, 'no word is cut off');
  await page.unroute('**/*flood.json.gz');
  const button = page.locator('#homerisk button'),
    more = page.locator('#homerisk .more-risk');
  assert.ok(!(await more.isVisible()));
  await button.press('Enter');
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  assert.match(
    await more.innerText(),
    /1% chance.*Homes outside a flood zone flood too.*Made-up maps, as of Mar 4, 2026.*official map.*40th and the 70th percentile.*Within half a mile it is very high.*not made for single homes.*end of 2022.*not a promise and not advice/s,
  );
  assert.match(
    await more.locator('a', { hasText: 'official map' }).getAttribute('href'),
    /^https:\/\/msc\.fema\.gov\//,
  );
  await button.press('Enter');
  // Just outside AE, and then in a county without a digital map: neither may read as safe.
  await openHome(page, line, 160);
  await opened(/^Flood (zone X |X )?near AE, /);
  await both(page, line, 'seen from Denver');
  await openHome(page, line, -300);
  await opened(/^No digital flood map$/);
  await button.press('Enter');
  assert.match(await more.innerText(), /says nothing about the risk.*no wildfire map of this county yet/s);
  await page.keyboard.press('Escape');
  // The layers are off at first. Then they are on the ground and on the small map, with a legend below it.
  assert.equal(await page.evaluate(() => ride.risks?.() ?? null), null);
  await page.evaluate((x) => Object.assign(ride.me, { x, v: 0, h: null }), line + 300);
  await page.click('#lay');
  await page.click('#lay-flood');
  await until(page, () => ride.risks?.()?.corners > 0);
  const key = page.locator('#map .risk-key');
  // Only what is drawn near here, and in full beside the switches.
  await until(page, () => /moderate/.test(document.querySelector('#map .risk-key')?.textContent ?? ''));
  assert.match(await key.textContent(), /^Flood *high *moderate.*not \u201cno risk\u201d$/s);
  assert.match(await page.textContent('#layered .risk-key'), /High.*with waves.*Moderate.*Behind a levee.*not mapped/s);
  assert.doesNotMatch(await key.textContent(), /Wildfire/);
  await page.click('#lay-fire');
  await until(page, () => /Wildfire/.test(document.querySelector('#map .risk-key')?.textContent ?? ''));
  await until(page, () => ride.risks().painted === 'flood fire');
  // The small map grows with it, and still covers nothing of the readout: small and large, in two heights of a window.
  await page.click('#layered .x');
  for (const height of [800, 720]) {
    await page.setViewportSize({ width: 1280, height });
    for (let n = 0; n < 2; n++) {
      const [end, top, lines] = await page.evaluate(() => [
        document.getElementById('hud').getBoundingClientRect().bottom,
        document.getElementById('map').getBoundingClientRect().top,
        [...document.querySelectorAll('#map .risk-key > ul')].map((e) => e.offsetHeight),
      ]);
      assert.ok(top >= end, `the map begins at ${top}, the readout ends at ${end}, in ${height}`);
      assert.ok(lines.length === 2 && lines.every((l) => l <= 36), `at most two rows for a layer: ${lines}`);
      await page.click('#mapx');
    }
  }
  await page.setViewportSize({ width: 900, height: 600 });
  await page.click('#lay');
  await page.click('#lay-flood');
  await page.click('#lay-fire');
  await until(page, () => document.querySelector('#map .risk-key') === null && ride.risks().corners === 0);
  assert.deepEqual(errors, []);
  await page.close();
});
test('the card of a home, its label and what is nearby are those of the county it is in', async () => {
  // Each county has a store of its own, and one street with a number for every house, all in its own metres.
  for (const code of ['08031', '08059']) {
    const { start } = JSON.parse(gunzipSync(readFileSync(join(ROOT, `tests/fixtures/lines/${code}.json.gz`)))),
      [x, y] = start;
    made[`/data/us/${code}.near.json.gz`] = {
      updated: '2026-01-01',
      kinds: { grocery: [[x, y + 100, `Store of ${code}`]] },
    };
    made[`/data/us/${code}.schools.json.gz`] = {
      source: 'Made-up Center',
      url: 'https://example.org/',
      years: { public: '2025-26', private: '2023-24' },
      levels: ['', 'elementary'],
      districts: [[`${code}00`, `District of ${code}`]],
      schools: [[Math.round(x), Math.round(y) + 100, `School of ${code}`, 1, 'K-5', 300, 15, '', 0, '00001']],
    };
    made[`/data/us/${code}.addr.json.gz`] = [
      [`Street of ${code}`, '', [0, 1].flatMap((side) => [1 + side, 98, side, x - 500, y, x + 500, y])],
      ...(code === '08059'
        ? [['Stone Street', '80214', [0, 1].flatMap((side) => [2, 98, side, x - 500, y, x, y])]]
        : []),
    ];
  }
  const page = await visit(DENVER);
  await settled(page);
  const line = (await page.evaluate(() => ride.me.x)) - 275;
  await both(page, line, 'seen from Denver');
  const card = async (side) => {
    const found = await page.evaluate(
      async ([line, side]) => {
        const { buildings } = await import('/src/homes.ts'),
          all = [...ride.tiles.values()].flatMap((t) => buildings(t)).filter((q) => q.kind === 1),
          far = (q) => Math.hypot(q.at[0] - line - side * 60, q.at[1] - ride.me.y),
          home = all.filter((q) => side * (q.at[0] - line) > 30).sort((a, b) => far(a) - far(b))[0];
        await (await ride.homes()).openAt(...home.at);
        return home.at;
      },
      [line, side],
    );
    await until(page, () => /Store of/.test(document.getElementById('home').textContent));
    await until(page, () => /\d+ Street of/.test(document.getElementById('homelabel').textContent));
    return { text: await text(page, 'home'), label: await text(page, 'homelabel'), found };
  };
  // Standing in Denver: a house here, and one over there.
  let c = await card(1);
  assert.match(c.text, /Store of 08031/);
  assert.match(c.text, /School of 08031.*Run by District of 08031/);
  assert.match(c.label, /Street of 08031/);
  c = await card(-1);
  assert.match(c.text, /Store of 08059/);
  assert.match(c.text, /School of 08059.*Run by District of 08059/);
  assert.match(c.label, /Street of 08059/);
  // An address over there is a ride, and no other page.
  await page.keyboard.press('Escape');
  await page.fill('#q', '12 Stone Street, Lakewood, CO 80214');
  await until(page, () => /^12 Stone/.test(document.querySelector('#results .opt b')?.textContent ?? ''));
  await page.keyboard.press('Enter');
  await titled(page, 'Jefferson County');
  assert.ok(await page.evaluate(() => !!window.log), 'the page was not loaded again');
  assert.ok(await page.evaluate((line) => ride.me.x < line && ride.me.x > line - 600, line));
  await until(page, async () => (await import('/src/target.ts')).lookedUp()?.title.startsWith('12 Stone'));
  await page.evaluate((x) => Object.assign(ride.me, { x, v: 0 }), line + 275);
  await titled(page, 'Denver');
  // And once over the line, with the card open, and what is around the rider.
  await turn(page, 270, 25);
  await titled(page, 'Jefferson County');
  await turn(page, 270, 0);
  c = await card(-1);
  assert.match(c.text, /Store of 08059/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await until(page, () => /Store of 08059/.test(document.getElementById('home').textContent));
  // The store is a ride away, and it is where the county says it is.
  await page.click('#home button[title*="Store of 08059"]');
  await until(page, (line) => Math.abs(ride.me.x - line) < 150, line);
  for (const k of Object.keys(made)) delete made[k];
  assert.deepEqual(errors, []);
  await page.close();
});
test('over a line, homes sold count back from the newest month of the county they are in', async () => {
  // Denver's newest sale is of November 2026, that of Jefferson County of January 2025. Two sales near the line in each: a new and an old one.
  const sales = { '08031': ['2026-11', '2025-01'], '08059': ['2025-01', '2023-06'] };
  for (const [code, [fresh, old]] of Object.entries(sales)) {
    const { start, squares: all } = JSON.parse(
        gunzipSync(readFileSync(join(ROOT, `tests/fixtures/lines/${code}.json.gz`))),
      ),
      side = code === '08031' ? 1 : -1,
      squares = {};
    // Enough along the street that some find a house, each kind in a row of its own.
    for (const [month, off] of [
      [fresh, 40],
      [old, -40],
    ])
      for (let far = 40; far < 400; far += 30) {
        const x = Math.round(start[0]) + side * far,
          y = Math.round(start[1]) + off,
          k = `${Math.floor(x / 512)}_${Math.floor(y / 512)}`;
        if (Object.hasOwn(all, k))
          (squares[k] ??= []).push([
            x - Math.floor(x / 512) * 512,
            y - Math.floor(y / 512) * 512,
            300 + far,
            month,
            0,
            '1 Made Up Street',
          ]);
      }
    made[`/data/us/${code}.sold.json.gz`] = { source: `Records of ${code}`, newest: `${fresh}-23`, squares };
  }
  const page = await visit(DENVER),
    line = (await page.evaluate(() => ride.me.x)) - 275;
  // On each side of the line: how many homes of each month glow, and in which colors.
  const glows = () =>
      page.evaluate(async (line) => {
        const { lit } = await import('/src/sold.ts'),
          out = {};
        for (const t of ride.tiles.values()) {
          const how = t.soldMesh && lit.get(t.soldMesh);
          if (!how) continue;
          const c = t.soldMesh.geometry.attributes.color,
            p = t.soldMesh.geometry.attributes.position;
          for (const { records, from, count } of how.parts) {
            const at = Array.from({ length: count }, (_, n) => from + n).find((n) => c.getW(n) > 0),
              k = `${t.i * 512 + p.getX(from) < line ? 'west' : 'east'} ${records[0].month}`;
            out[k] ??= [];
            const color =
              at === undefined ? 'none' : [c.getX(at), c.getY(at), c.getZ(at)].map((v) => v.toFixed(2)).join();
            if (!out[k].includes(color)) out[k].push(color);
          }
        }
        return out;
      }, line),
    ALL = ['east 2025-01', 'east 2026-11', 'west 2023-06', 'west 2025-01'];
  await settled(page);
  for (let n = 0; n < 100 && Object.keys(await glows()).length < 4; n++) await page.waitForTimeout(300);
  let now = await glows();
  assert.deepEqual(Object.keys(now).sort(), ALL, 'both counties are in view');
  assert.deepEqual(now['west 2025-01'], now['east 2026-11'], 'the newest of each county has the brightest color');
  assert.deepEqual(now['west 2023-06'], now['east 2025-01']);
  assert.notDeepEqual(now['west 2023-06'], now['west 2025-01']);
  // The filter, chosen in Denver.
  await page.click('#filt');
  const panel = (what) => until(page, (w) => document.getElementById('filter')?.textContent.includes(w), what);
  await panel('Newest record: Nov 2026');
  await page.getByRole('button', { name: '12 months' }).click();
  const filtered = async () => {
    await page.waitForTimeout(500);
    now = await glows();
    assert.deepEqual(
      ALL.map((k) => now[k].includes('none')),
      [true, false, true, false],
      `the old ones of each county are hidden: ${JSON.stringify(now)}`,
    );
  };
  await filtered();
  await turn(page, 270, 25);
  await titled(page, 'Jefferson County');
  await turn(page, 270, 0);
  await settled(page);
  await panel('Jefferson County');
  await panel('Newest record: Jan 2025');
  const said = await page.evaluate(() => [
    document.querySelector('#filter .n').textContent,
    document.querySelector('#filter .ages').textContent,
  ]);
  const [, shown, of] = /^(\d+) of (\d+) sales/.exec(said[0]);
  assert.equal(shown * 2, +of, 'the new half of them');
  assert.match(said[1], /^Jan 2025/);
  await filtered();
  // And back.
  await turn(page, 90, 25);
  await titled(page, 'Denver');
  await turn(page, 90, 0);
  await panel('Newest record: Nov 2026');
  await settled(page);
  await filtered();
  for (const k of Object.keys(made)) delete made[k];
  assert.deepEqual(errors, []);
  await page.close();
});
test('a home saved after riding over a line belongs to the county it stands in', async () => {
  for (const code of ['08031', '08059']) {
    const { start } = JSON.parse(gunzipSync(readFileSync(join(ROOT, `tests/fixtures/lines/${code}.json.gz`))));
    made[`/data/us/${code}.near.json.gz`] = {
      updated: '2026-01-01',
      kinds: { [code === '08059' ? 'park' : 'cafe']: [[start[0], start[1] + 100, `Place of ${code}`]] },
    };
  }
  const page = await visit(DENVER);
  await settled(page);
  const line = (await page.evaluate(() => ride.me.x)) - 275;
  await both(page, line, 'seen from Denver');
  await turn(page, 270, 25);
  await titled(page, 'Jefferson County');
  await turn(page, 270, 0);
  await settled(page);
  const save = async (side) => {
      await page.evaluate(
        async ([line, side]) => {
          const { buildings } = await import('/src/homes.ts'),
            far = (q) => Math.hypot(q.at[0] - line - side * 60, q.at[1] - ride.me.y),
            home = [...ride.tiles.values()]
              .flatMap((t) => buildings(t))
              .filter((q) => q.kind === 1 && side * (q.at[0] - line) > 30)
              .sort((a, b) => far(a) - far(b))[0];
          await (await ride.homes()).openAt(...home.at);
        },
        [line, side],
      );
      await page.click('#home .save:not(.on):enabled');
      await page.waitForSelector('#home .save.on');
      return page.evaluate(() => JSON.parse(localStorage.getItem('cityhop-homes')).homes[0]);
    },
    going = (id) => page.click(`#saved li[data-id="${id}"] a`);
  const here = await save(-1),
    behind = await save(1);
  assert.deepEqual([here.town, here.county], ['08059', 'Jefferson County, CO']);
  assert.deepEqual(Object.keys(here.facts.near), ['park'], 'what is nearby is from that county too');
  assert.deepEqual([behind.town, behind.county], ['08031', 'Denver County, CO'], 'a home seen over the line');
  assert.deepEqual(Object.keys(behind.facts.near), ['cafe']);
  // Both are on this page, so going to either is a ride.
  for (const [h, name] of [
    [behind, 'Denver'],
    [here, 'Jefferson County'],
  ]) {
    await page.click('#saves');
    await going(h.id);
    await page.waitForSelector('#home:not([hidden]) .save.on', { timeout: 30000 });
    await titled(page, name);
  }
  assert.ok(await page.evaluate(() => !!window.log), 'the page was not loaded again');
  // From a page where that county is not, its link opens the county it is in.
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await until(page, () => window.ride?.stats?.().firstMs > 0);
  await page.click('#saves');
  await going(here.id);
  await page.waitForURL(/town=08059/);
  await page.waitForSelector('#home:not([hidden]) .save.on', { timeout: 60000 });
  await titled(page, 'Jefferson County');
  for (const k of Object.keys(made)) delete made[k];
  assert.deepEqual(errors, []);
  await page.close();
});
test('at the sea the ride ends, the water does not, and the screen says so once', async () => {
  const page = await visit('?town=06073&spot=32.993500,-117.275000,270');
  await settled(page);
  await turn(page, 270, 40);
  await until(page, () => document.getElementById('said').textContent.includes('The map ends here'));
  await page.waitForTimeout(1500);
  await solid(page);
  const at = await page.evaluate(() => ({
    ahead: window.log.ahead,
    h: ride.me.h,
    here: ride.ground(ride.me.x, ride.me.y),
  }));
  assert.equal(at.here, 'square', 'the rider stands on the map');
  assert.ok(at.ahead.includes('plain') && at.h < 1, 'and the sea goes on');
  assert.deepEqual(errors, []);
  await page.close();
});
test('a county that does not come leaves the one the rider is in as it is', async () => {
  const page = await visit(DENVER, (path) => path.includes('08059.json'));
  await until(page, () => window.log.ahead);
  for (let n = 0; n < 60 && asked.filter((p) => p.includes('08059.json')).length < 4; n++)
    await page.waitForTimeout(200);
  await settled(page);
  assert.equal(asked.filter((p) => p.includes('08059.json')).length, 4, 'asked for again, and then left alone');
  const line = (await page.evaluate(() => ride.me.x)) - 275;
  assert.ok((await around(page, line)).east.homes > 20);
  await turn(page, 270, 40);
  await page.waitForTimeout(9000);
  await solid(page);
  assert.equal(await page.evaluate(() => ride.ground(ride.me.x, ride.me.y)), 'square');
  assert.deepEqual(errors, []);
  await page.close();
});
test('one that comes on the second try is there', async () => {
  const bad = new Set(),
    page = await visit(DENVER, (path) => /08059\.(json|pack)/.test(path) && !bad.has(path) && !!bad.add(path));
  await until(page, () => {
    const west = [...ride.tiles.values()].filter((t) => t.i * 512 + 512 < ride.me.x - 300);
    return west.some((t) => t.outlines?.filter(Boolean).length > 20);
  });
  assert.deepEqual(errors, []);
  await page.close();
});
test('from Manhattan over the bridge into Brooklyn', async () => {
  // One made-up sale there, much older than those of Manhattan.
  const [square] = Object.keys(
    JSON.parse(gunzipSync(readFileSync(join(ROOT, 'tests/fixtures/lines/36047.json.gz')))).squares,
  );
  made['/data/us/36047.sold.json.gz'] = {
    newest: '2024-02-10',
    squares: { [square]: [[9, 9, 500, '2024-02', 0, '1 Made Up Street']] },
  };
  const page = await visit('?town=nyc&spot=40.715300,-73.977500,112'),
    newest = () =>
      page.evaluate(() => /Newest record: (\w+ \d+)/.exec(document.getElementById('filter').textContent)?.[1]);
  await settled(page);
  await page.click('#filt');
  await until(page, () => /Newest record: \w+ \d+/.test(document.getElementById('filter')?.textContent ?? ''));
  const manhattan = await newest();
  assert.notEqual(manhattan, 'Feb 2024');
  await turn(page, 112, 35);
  await titled(page, 'Kings County');
  await turn(page, 112, 0);
  assert.equal(await page.evaluate(() => window.log.stops), 0);
  await settled(page);
  await solid(page);
  const homes = await page.evaluate(() => {
    const t = ride.tiles.get(`${Math.floor(ride.me.x / 512)}_${Math.floor(ride.me.y / 512)}`);
    return t.outlines.length;
  });
  assert.ok(homes > 5, `${homes} buildings`);
  await until(page, () => document.getElementById('filter')?.textContent.includes('Newest record: Feb 2024'));
  await turn(page, 292, 35);
  await titled(page, 'Manhattan');
  await until(page, () => !document.getElementById('filter')?.textContent.includes('Feb 2024'));
  assert.equal(await newest(), manhattan);
  delete made['/data/us/36047.sold.json.gz'];
  assert.deepEqual(errors, []);
  await page.close();
});
test('where three counties meet, no square stands higher than the one beside it', async () => {
  const page = await visit('?town=42101&spot=39.999500,-75.053500,120');
  // Over the Delaware to where Burlington and Camden County meet.
  await turn(page, 120, 35);
  await until(page, () => ride.tiles.has('12_-2') && ride.tiles.has('11_-2'));
  await turn(page, 120, 0);
  await until(page, () => ride.tiles.size >= 12);
  await settled(page);
  const found = await page.evaluate(() => {
    const out = { spots: 0, steps: [] };
    for (const [k, t] of ride.tiles) {
      if (!t.H) continue;
      for (const [a, b, mine, theirs] of [
        [1, 0, (n) => n * 33 + 32, (n) => n * 33],
        [0, 1, (n) => 32 * 33 + n, (n) => n],
      ]) {
        const next = `${t.i + a}_${t.j + b}`,
          H = ride.tiles.get(next)?.H;
        for (let n = 0; H && n < 33; n++, out.spots++) {
          const step = Math.abs(t.H[mine(n)] - H[theirs(n)]);
          if (step > 0.15) out.steps.push(`${step.toFixed(1)} m between ${k} and ${next}`);
        }
      }
    }
    return out;
  });
  assert.ok(found.spots > 400, `${found.spots} spots`);
  assert.deepEqual(found.steps, []);
  assert.deepEqual(errors, []);
  await page.close();
});
test('New York ends in water where the county behind it does not come', async () => {
  const page = await visit('?town=nyc&spot=40.715300,-73.977500,112', (path) => path.includes('/us/'));
  await turn(page, 112, 60);
  await page.waitForTimeout(12000);
  await solid(page);
  const at = await page.evaluate(() => ({ here: ride.ground(ride.me.x, ride.me.y), ahead: window.log.ahead }));
  assert.equal(at.here, 'square');
  assert.ok(at.ahead.includes('plain'));
  assert.deepEqual(errors, []);
  await page.close();
});
test('far from a line nothing is asked for', async () => {
  const page = await visit('');
  await page.waitForTimeout(3000);
  assert.deepEqual(
    asked.filter((p) => /beside|\/lines\.ts|seam\.ts|\/us\//.test(p)),
    [],
  );
  await page.close();
});
