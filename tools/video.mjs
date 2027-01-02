// The video and the pictures of the README, made from the real game: make video.
// node tools/video.mjs                  about 30 seconds, to local/video/cityhop.mp4, with its first frame as start.jpg. Needs ffmpeg
// node tools/video.mjs --only=flight    some scenes, separated by commas, to try a change: see SCENES below
// node tools/video.mjs --sheet          two pictures a second instead of a video, to check it by eye
// node tools/video.mjs --pictures       the pictures in docs/images/ that the README shows
// The page gets a clock that only moves when this asks for the next frame. So a slow computer takes longer, and the video stays smooth.
// node tools/video.mjs --spots="-16140,26767,-2.66,2,19;?town=11001&spot=38.8899,-77.0150,90,60"
//     looks at places: in Clark County metres east and north, heading, height and hour of the day, or the end of a link to anywhere
//     With --bare there is nothing but the city in them
// node tools/video.mjs --extra=us       with the map files in that folder in place of those on the website, before they are uploaded
// New York comes from this repository, the other places from the website: their files are public, and stay in local/video/us/ after the first
// time. To have their newest files, take that folder away. The address typed is Las Vegas City Hall. Every sale and the address of every home
// is made up. Nobody walks about, or they would stand in front of the bunny. The small map and the readout are away: the view is the thing, and they would say where the home is.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { CHANNEL } from './chrome.mjs';
import { read } from './ts.mjs';

const ROOT = join(import.meta.dirname, '..'),
  OUT = join(ROOT, 'local/video'),
  FPS = 30,
  MOST = 10e6, // bytes: what GitHub takes
  sheet = process.argv.includes('--sheet'),
  pictures = process.argv.includes('--pictures'),
  only = process.argv
    .find((a) => a.startsWith('--only='))
    ?.slice(7)
    .split(',');
const CITY_HALL = '495 S Main St, Las Vegas, NV 89101',
  NEW_YORK = '?town=nyc&spot=40.742440,-73.988940,28',
  COUNTY = '32003',
  VEGAS = `?town=${COUNTY}&near=36.1665,-115.1485`,
  LIVE = 'https://cityhop.cityhop.workers.dev',
  EXTRA = 'e'.repeat(10),
  MADE = '0'.repeat(10), // stands for a version of a file, as the website has them
  spots = process.argv
    .find((a) => a.startsWith('--spots='))
    ?.slice(8)
    .split(';')
    .map((t) => (t.startsWith('?') ? t : t.split(',').map(Number))),
  extra = process.argv
    .find((a) => a.startsWith('--extra='))
    ?.slice(8)
    .split(',');
if (!sheet && !pictures && !spots && spawnSync('ffmpeg', ['-version']).error) {
  console.error('This needs ffmpeg: brew install ffmpeg. Without it, --sheet and --pictures work.');
  process.exit(1);
}

// What is made up: homes sold in the county, once it is known which home will be clicked.
const made = {};
// The versions of a state's counties, with what is made up and what is not on the website yet.
function versions(all) {
  if (made.sold && all[COUNTY]) all[COUNTY].sold = MADE;
  for (const dir of extra ?? [])
    for (const f of readdirSync(dir)) {
      const [, code, rest] = /^(\d{5})\.(.+)$/.exec(f) ?? [];
      if (all[code]) all[code][/^(pack|json\.gz)$/.test(rest) ? 'map' : rest.split('.')[0]] = EXTRA;
    }
  return all;
}
// The part of a file that was asked for.
function partOf(body, range) {
  const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range ?? '') ?? [];
  return from ? { status: 206, body: body.subarray(+from, +to + 1) } : { status: 200, body };
}
// A file of a county, or the part of it that was asked for, from the website or from the last time.
async function ofCounty(path, range) {
  const kind = /^\/us\/(\w+)\/\d{5}\/0{10}\./.exec(path)?.[1];
  if (kind) return made[kind] && { status: 200, body: gzipSync(JSON.stringify(made[kind])) };
  const [, code, end] = /^\/us\/\w+\/(\d{5})\/e{10}\.(.+)$/.exec(path) ?? [],
    own = code && extra.map((dir) => join(dir, `${code}.${end}`)).find((f) => existsSync(f));
  if (code) return own ? partOf(readFileSync(own), range) : null;
  const file = join(OUT, path + (range ? '.' + range.replace(/\W+/g, '_') : ''));
  if (!existsSync(file)) {
    const r = await fetch(LIVE + path, { headers: range ? { range } : {} });
    if (!r.ok) return null;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  let body = readFileSync(file);
  if (path.startsWith('/us/versions/')) body = Buffer.from(JSON.stringify(versions(JSON.parse(body))));
  return { status: range ? 206 : 200, body };
}
// The flats sold in New York: on the real buildings, so that it looks as it does, with other floors, prices and months.
function otherSales(square) {
  let seed = 7;
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (const [, , flats] of square.s ?? [])
    for (const flat of flats) {
      flat[0] = `${2 + next(9)}${'ABCDEF'[next(6)]}`;
      flat[1] = flat[1] && Math.max(2, flat[1] - 2 + next(5));
      flat[2] = 600 + next(48) * 50;
      flat[3] = `2026-${String(1 + next(11)).padStart(2, '0')}`;
    }
  for (const b of square.s ?? []) b[2].sort((p, q) => (p[3] < q[3] ? 1 : -1));
  return square;
}
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.webp': 'image/webp',
};
const server = createServer(async (req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname);
  if (path.startsWith('/us/')) {
    const r = await ofCounty(path, req.headers.range).catch((e) => console.error(path, e.message));
    return res.writeHead(r?.status ?? 404).end(r?.body);
  }
  const file =
    path === '/'
      ? join(ROOT, 'web/index.html')
      : path.startsWith('/data/')
        ? join(ROOT, 'public-data', path.slice(6))
        : join(ROOT, 'web', path);
  if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  let all = read(file);
  if (/^\/data\/nyc\/-?\d+_-?\d+\.json\.gz$/.test(path))
    all = gzipSync(JSON.stringify(otherSales(JSON.parse(gunzipSync(all)))));
  const part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
  res
    .writeHead(part ? 206 : 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
    .end(part ? all.subarray(+part[1], +part[2] + 1) : all);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const site = `http://127.0.0.1:${server.address().port}/`,
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  }),
  page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => {
  console.error(e.message);
  process.exitCode = 1;
});
await page.route(
  (u) => u.hostname !== '127.0.0.1',
  (r) => r.abort(),
);

// Runs in the page before its own code: time stands still until film.step(). Chance is the same each time.
await page.addInitScript(() => {
  let now = 1,
    id = 0,
    frames = new Map(),
    seed = 11;
  const timers = new Map(),
    began = Date.now(),
    later = (f, ms, every, args) => {
      timers.set(++id, { f: () => typeof f === 'function' && f(...args), at: now + (+ms || 0), every });
      return id;
    };
  Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  performance.now = () => now;
  Date.now = () => began + now;
  window.requestAnimationFrame = (f) => {
    frames.set(++id, f);
    return id;
  };
  window.cancelAnimationFrame = (n) => void frames.delete(n);
  window.setTimeout = (f, ms, ...args) => later(f, ms, 0, args);
  window.setInterval = (f, ms, ...args) => later(f, ms, Math.max(1, +ms || 0), args);
  window.clearTimeout = window.clearInterval = (n) => void timers.delete(n);
  // What slides or fades by itself goes by the same clock.
  const slide = (ms) => {
    for (const a of document.getAnimations()) {
      const end = a.effect?.getComputedTiming().endTime;
      a.pause();
      if (Number.isFinite(end) && +a.currentTime + ms >= end) a.finish();
      else a.currentTime = +a.currentTime + ms;
    }
  };
  window.film = {
    step(ms) {
      now += ms;
      const due = [...timers].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at);
      for (const [n, t] of due) {
        if (!timers.has(n)) continue; // one before it took it back
        if (t.every) t.at = now + t.every;
        else timers.delete(n);
        t.f();
      }
      const all = frames;
      frames = new Map();
      for (const f of all.values()) f(now);
      slide(ms);
    },
    // The words and the mouse pointer on top of the game.
    draw(x, y, down, words, big) {
      let box = document.getElementById('film');
      if (!box) {
        box = document.createElement('div');
        box.id = 'film';
        box.innerHTML = `<style>
#film{position:fixed;inset:0;z-index:2147483647;pointer-events:none}
#film p{position:absolute;left:50%;bottom:44px;transform:translateX(-50%);margin:0;padding:10px 20px;border-radius:8px;background:#0b0d10e0;color:#fff;font:600 26px/1.3 system-ui,sans-serif;white-space:nowrap}
#film p.big{bottom:auto;top:11%;font-size:46px;padding:18px 34px}
#film p:empty{display:none}
#film svg{position:absolute;width:30px;height:30px;transform-origin:4px 3px;filter:drop-shadow(0 1px 2px #0009)}
#hud,#map,#compass{visibility:hidden!important}
#help,#corner,.past #lay b{display:none!important}
.bare .p,.bare #marks,.bare #foot{display:none!important}
</style><p></p><svg viewBox="0 0 24 24"><path d="M4 2v17l4.500-4 3 7 3-1.300-3-6.700h6z" fill="#fff" stroke="#111" stroke-width="1.300"/></svg>`;
        document.documentElement.append(box);
      }
      const p = box.querySelector('p'),
        mouse = box.querySelector('svg');
      if (p.textContent !== words) p.textContent = words;
      p.className = big ? 'big' : '';
      mouse.style.cssText = `left:${x - 4}px;top:${y - 3}px;transform:scale(${down ? 0.8 : 1});display:${x < 0 ? 'none' : 'block'}`;
    },
  };
  localStorage.setItem(
    'city-ride-ui',
    JSON.stringify({
      v: 3,
      theme: 'terminal',
      data: false,
      real: false,
      pedestrians: false,
    }),
  );
});

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  mouse = { x: -50, y: -50, down: false };
let words = '',
  big = false,
  shots = 0,
  encoder = null;
const step = (ms = 1000 / FPS) => page.evaluate((ms) => window.film.step(ms), ms);
// Lets the page run, without filming, until something is so. Between two pages there is nothing to ask for a moment.
async function until(what, f, arg) {
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    try {
      await step();
      if (await page.evaluate(f, arg)) return;
    } catch (e) {
      if (!/context|navigat|film|undefined/i.test(e.message)) throw e;
    }
    await pause(10);
  }
  throw Error(`Waited too long for ${what}`);
}
const calm = async () => {
  await until('the squares', () => {
    const r = window.ride;
    // After a jump the squares of the new place are not even asked for yet.
    if (r?.stats && r.ground(r.me.x, r.me.y) !== 'square') return false;
    return r?.stats?.().firstMs > 0 && r.planted && !r.stats().missing && [...r.tiles.values()].every((q) => q.g);
  });
  // What comes last: lights on the street, sales, names.
  for (let k = 0; k < 40; k++) {
    await step();
    await pause(15);
  }
};
const draw = () => page.evaluate((a) => window.film.draw(...a), [mouse.x, mouse.y, mouse.down, words, big]);
async function shoot() {
  await draw();
  if (sheet && shots++ % (FPS / 2)) return;
  const jpeg = await page.screenshot({ type: 'jpeg', quality: sheet ? 70 : 96, caret: 'initial' });
  if (sheet) writeFileSync(join(OUT, `sheet-${((shots - 1) / FPS).toFixed(1).padStart(4, '0')}.jpg`), jpeg);
  else {
    if (!shots++) writeFileSync(join(OUT, 'start.jpg'), jpeg);
    if (!encoder.stdin.write(jpeg)) await once(encoder.stdin, 'drain');
  }
}
// Films for so many seconds. each(part) runs before every frame, from 0 to 1.
async function roll(seconds, each) {
  const n = Math.round(seconds * FPS);
  for (let k = 1; k <= n; k++) {
    await each?.(k / n);
    await step();
    await shoot();
  }
}
const ease = (t) => t * t * (3 - 2 * t);
async function glide(x, y, seconds = 0.6) {
  const from = { ...mouse };
  await roll(seconds, async (t) => {
    mouse.x = from.x + (x - from.x) * ease(t);
    mouse.y = from.y + (y - from.y) * ease(t);
    await page.mouse.move(mouse.x, mouse.y);
  });
}
async function press() {
  mouse.down = true;
  await page.mouse.down();
  await roll(0.1);
  mouse.down = false;
  await page.mouse.up();
}
async function click(what, seconds) {
  const b = await page.locator(what).first().boundingBox();
  if (!b) throw Error(`${what} is not on the screen`);
  await glide(b.x + b.width / 2, b.y + b.height / 2, seconds);
  await press();
}
const say = (text, large = false) => {
  words = text;
  big = large;
};
const at = (query) => page.url().includes(query.slice(0, 9)) && page.url() !== 'about:blank';
async function open(query) {
  await page.goto(site + query);
  await until('the page', () => document.readyState === 'complete');
  await calm();
  await page.evaluate(() => (document.getElementById('by').open = false));
}
// The time and the weather in the picture.
const sky = (hour, weather = 'clear') =>
  page.evaluate(
    async (to) => {
      const { setConfig } = await import('/src/config.ts');
      setConfig({ ...to, real: false });
    },
    { hour, weather },
  );
const stand = (x, y, a = 0, z = 0) =>
  page.evaluate((to) => Object.assign(window.ride.me, { v: 0, vz: 0, h: null, held: to.z > 0, ...to }), { x, y, a, z });
// Fremont Street, the Strip from above, and a neighborhood. Metres from the middle of the county, as its files count.
const FREMONT = [-15768, 27132, 2.065],
  DUSK = 18.2,
  NIGHTFALL = 19.5,
  EVENING = [-18309, 19560, 85, 0],
  OVER = [-18309, 19700, 95, 0],
  HOME = [-34048, 25856],
  PRICE = 715, // in $1000
  ADDRESS = '12 Maple St';
const vegas = async () => {
    if (!at(VEGAS)) await open(VEGAS);
  },
  newYork = async () => {
    if (!at(NEW_YORK)) await open(NEW_YORK);
  };

// Stands in front of a house near HOME, on a side from which nothing hides it, and close to a street.
const atHome = (near = HOME) =>
  page.evaluate(async ([hx, hy]) => {
    const { buildings, hit } = await import('/src/homes.ts'),
      { at } = await import('/src/world.ts'),
      AWAY = 24,
      EYES = 9; // how far behind the rider the camera is, and how high
    const far = (q) => Math.hypot(q.at[0] - hx, q.at[1] - hy),
      all = [...window.ride.tiles.values()]
        .flatMap((q) => buildings(q))
        .filter((q) => q.kind === 1 && q.x1 - q.x0 > 9 && q.x1 - q.x0 < 26)
        .sort((a, b) => far(a) - far(b));
    const onRoad = (x, y) =>
      [...window.ride.tiles.values()].some((t) =>
        (t.roads ?? []).some(([, P]) =>
          P.slice(1).some(([c, d], n) => {
            const [a, b] = P[n],
              [X, Y] = [x - t.i * 512 - a, y - t.j * 512 - b],
              [u, v] = [c - a, d - b],
              part = Math.max(0, Math.min(1, (X * u + Y * v) / (u * u + v * v || 1)));
            return Math.hypot(u * part - X, v * part - Y) < 5;
          }),
        ),
      );
    const seenFrom = (q, a) => {
      const [sin, cos] = [Math.sin(a), Math.cos(a)],
        [x, y] = [q.at[0] - AWAY * sin, q.at[1] - AWAY * cos],
        from = [x - EYES * sin, y - EYES * cos, (at(x, y) ?? 0) + EYES],
        v = [q.at[0] - from[0], q.at[1] - from[1], q.lo + (q.top - q.lo) / 2 - from[2]],
        l = Math.hypot(...v),
        taken = all.some((o) => x > o.x0 - 3 && x < o.x1 + 3 && y > o.y0 - 3 && y < o.y1 + 3),
        seen = hit(
          from,
          v.map((c) => c / l),
        );
      return !taken && seen?.id === q.id ? [x, y] : null;
    };
    for (const q of all.slice(0, 80))
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8,
          spot = seenFrom(q, a);
        if (!spot || !onRoad(...spot)) continue;
        const [x, y] = spot;
        Object.assign(window.ride.me, { x, y, a, v: 0, vz: 0, z: 4, h: null, held: true });
        window.house = q.id;
        return { square: `${q.t.i}_${q.t.j}`, at: q.at, x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2 };
      }
    throw Error('no house to look at');
  }, near);
const onScreen = () =>
  page.evaluate(async () => {
    const card = await window.ride.homes();
    for (let r = 0; r < 300; r += 12)
      for (let k = 0; k < 12; k++) {
        const x = innerWidth / 2 + r * Math.cos(k),
          y = innerHeight * 0.45 + r * Math.sin(k);
        if (
          document.elementFromPoint(x, y)?.tagName === 'CANVAS' &&
          card.under(window.ride.sight(x, y))?.id === window.house
        )
          return [x, y];
      }
    throw Error('the house is not on the screen');
  });
// Which house it will be has to be known before its made-up sale can be in the files.
async function makeUpSale() {
  await open(VEGAS);
  await stand(...HOME, 0, 5);
  await calm();
  const q = await atHome();
  made.sold = {
    source: 'Made-up records',
    newest: '2026-09',
    squares: { [q.square]: [[q.x, q.y, PRICE, '2026-09', 0, ADDRESS]] },
  };
}
// A page that was open before the sale was made up does not know it, and would name the real address. So it is loaded again, once.
let told = false;
async function openHome() {
  if (!told) await open(VEGAS);
  told = true;
  await sky(13);
  await stand(...HOME, 0, 5);
  await calm();
  await atHome();
  await calm();
}
// Nothing is filmed or kept while the card names anything but the made-up address.
async function cardOpen() {
  await until('the card', walked);
  const title = await page.textContent('#homet');
  if (title.trim() !== ADDRESS) throw Error('The card does not show the made-up address');
}
// Places over New York: metres east and north, height, heading. A park, and a tower where several flats were sold.
const PARK = [-353, -960, 108, 0.49],
  TOWER = [-125, -465, 124, 0.5],
  ABOVE = [-120, -455, 230, 0.5],
  BESIDE = [-114, -444, 120, 0.85];
// Puts the rider part of the way from one to the other.
const fly = (from, to = from, part = 0) =>
  page.evaluate(
    ([p, q, t]) => {
      const [x, y, z, a] = p.map((v, n) => v + (q[n] - v) * t);
      Object.assign(window.ride.me, { x, y, z, a, v: 40, vz: 0, held: true });
    },
    [from, to, part],
  );

const type = async (text, seconds) => {
  let n = 0;
  await roll(seconds, async (t) => {
    const to = Math.round(text.length * t);
    if (to > n) await page.keyboard.type(text.slice(n, to));
    n = to;
  });
};
// Shows or hides the list below the search box.
const listed = (yes) =>
  page.evaluate((yes) => {
    document.querySelector('#go [role=listbox]').style.visibility = yes ? '' : 'hidden';
  }, yes);
// The card is there, with a walk along real streets in place of the first guess.
const walked = () => {
  const time = document.querySelector('#home .quick .time');
  return !!time && !time.textContent.includes('~');
};
// Two seconds of another city: from a link to a spot, so many metres straight on.
async function past(query, name, far = 240) {
  await open(query);
  await sky(13);
  // Without the line of a county through the picture, nor the count of what is off.
  await page.evaluate(async () => {
    const { setConfig } = await import('/src/config.ts');
    setConfig({ off: ['counties', 'districts', 'cities', 'zips'] });
    document.body.classList.add('past');
  });
  await calm();
  Object.assign(mouse, { x: -50, y: -50 });
  say(name);
  const from = await page.evaluate(() => ['x', 'y', 'z', 'a'].map((k) => window.ride.me[k])),
    [x, y, z, a] = from;
  if (z < 10) throw Error(`${name}: that spot is not on this county's map`);
  await roll(2, (t) => fly(from, [x + far * Math.sin(a), y + far * Math.cos(a), z, a], t));
}
const SCENES = {
  // The Strip in the evening, when its hotels light up.
  async strip() {
    await vegas();
    await sky(DUSK);
    await fly(EVENING);
    await calm();
    Object.assign(mouse, { x: 860, y: 470 });
    say('See a place before you go.', true);
    await roll(2, (t) => fly(EVENING, OVER, t));
  },
  // Under the roof of light over Fremont Street, which is for feet.
  async hop() {
    await vegas();
    await sky(NIGHTFALL);
    await stand(...FREMONT);
    await calm();
    say('Hop down a street');
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.down('w');
    await roll(2.3);
    await page.keyboard.up('w');
    await page.evaluate(() => (window.ride.me.v = 0));
  },
  async address() {
    await vegas();
    say('Look up an address');
    await click('#q', 0.4);
    // The list waits until the whole address is there: what it guesses from half of one says nothing.
    await listed(false);
    await type(CITY_HALL, 1);
    await until('the address', () => /Main St/.test(document.querySelector('#go [role=listbox]')?.textContent ?? ''));
    await listed(true);
    await roll(0.6);
    await page.keyboard.press('Enter');
    await until('the place', ([x, y]) => Math.hypot(window.ride.me.x - x, window.ride.me.y - y) < 300, [-16150, 26750]);
    await sky(13);
    // First in the building, and a moment later on the street in front of it. Only that is filmed.
    await calm();
    await calm();
    await calm();
    mouse.x = -50;
    await roll(0.6);
  },
  async home() {
    await vegas();
    await sky(13);
    await openHome();
    Object.assign(mouse, { x: 300, y: 600 });
    say('Click a home');
    await glide(...(await onScreen()), 0.7);
    await press();
    await cardOpen();
    say('What it sold for, and how far you walk');
    await roll(1);
  },
  // Opening the schools scrolls the card, so the button to save comes first.
  async save() {
    await vegas();
    if (!(await page.isVisible('#home'))) {
      await openHome();
      await page.mouse.click(...(await onScreen()));
      await cardOpen();
    }
    say('Save it, and compare it with others');
    await click('#home .save', 0.5);
    await roll(0.3);
    // The first home saved brings a button with the count to the top bar. The pointer shows the way to it.
    const bar = await page.locator('#saves').boundingBox();
    if (bar) await glide(bar.x + bar.width / 2, bar.y + bar.height / 2, 0.45);
    await roll(0.4);
    say('The closest schools');
    await click('#home .near .fold', 0.4);
    await roll(0.9);
  },
  washington: () => past('?town=11001&spot=38.8899,-77.0150,90,70', 'Washington, DC'),
  stlouis: () => past('?town=29510&spot=38.6247,-90.1775,270,200', 'St. Louis', 90),
  chicago: () => past('?town=17031&spot=41.8840,-87.6170,255,90', 'Chicago'),
  sanfrancisco: () => past('?town=06075&spot=37.8080,-122.4740,328,150', 'San Francisco', 140),
  // Over a park in New York, where much of what is seen is a layer.
  async layers() {
    await newYork();
    await fly(PARK);
    await calm();
    Object.assign(mouse, { x: 760, y: 300 });
    say('Switch the map layers off and on');
    await click('#lay', 0.4);
    await until('the panel', () => !!document.querySelector('#layered:not([hidden]) .pick'));
    await click('#layered .pick button:first-child', 0.3);
    await roll(0.8);
    await click('#layered .pick button:last-child', 0.2);
    await roll(0.5);
    await page.click('#layered .x');
  },
  async weather() {
    await newYork();
    await fly(PARK);
    await calm();
    say('Change the weather and the time of day');
    await click('#sky', 0.4);
    await until('the panel', () => !!document.querySelector('#weather:not([hidden]) .kinds button'));
    await click('#weather .kinds button:nth-child(4)', 0.4); // snow
    await roll(0.8);
    // Takes the time by its handle, from one in the afternoon to eight in the evening.
    const bar = await page.locator('#weather input').boundingBox(),
      at = (hour) => bar.x + (bar.width * hour) / 24,
      y = bar.y + bar.height / 2;
    await glide(at(13), y, 0.3);
    mouse.down = true;
    await page.mouse.down();
    await glide(at(20), y, 0.8);
    mouse.down = false;
    await page.mouse.up();
    await roll(0.5);
    // Back to a clear day for what follows.
    await page.click('#weather .kinds button:nth-child(1)');
    await page.locator('#weather input').fill('13');
    await page.click('#weather .x');
    await calm();
  },
  async flight() {
    await newYork();
    mouse.x = -50;
    say('In New York, see which floor sold');
    await fly(PARK);
    await calm();
    await roll(2.2, (t) => fly(PARK, TOWER, t * (2 - t)));
    say('cityhop.org', true);
    await roll(1.5, (t) => fly(TOWER, ABOVE, ease(t)));
  },
};

// The README's pictures: without words, except the first, and with the same made-up sales.
const PICTURES = {
  // What stands in for the video until it is there: its first frame.
  async start() {
    await open(VEGAS);
    await sky(DUSK);
    await fly(EVENING);
    say('See a place before you go.', true);
  },
  async address() {
    await open(NEW_YORK);
    await page.click('#q');
    await page.keyboard.type(CITY_HALL);
    await until('the address', () => /Main St/.test(document.querySelector('#go [role=listbox]')?.textContent ?? ''));
  },
  async sold() {
    await open(NEW_YORK);
    await fly(BESIDE);
    await calm();
    await page.click('#filt');
    await until('the panel', () => !!document.querySelector('#filter:not([hidden])'));
  },
  async nearby() {
    await open(VEGAS);
    await openHome();
    await page.mouse.click(...(await onScreen()));
    await cardOpen();
  },
  async layers() {
    await open(NEW_YORK);
    await fly(PARK);
    await calm();
    await page.click('#lay');
    await until('the panel', () => !!document.querySelector('#layered:not([hidden]) .pick'));
  },
  async weather() {
    await open(NEW_YORK);
    await page.click('#sky');
    await until('the panel', () => !!document.querySelector('#weather:not([hidden]) .kinds button'));
    await page.click('#weather .kinds button:nth-child(3)'); // rain
  },
};
async function takePictures() {
  for (const [name, set] of Object.entries(PICTURES)) {
    if (only && !only.includes(name)) continue;
    say('');
    await set();
    await calm();
    await draw();
    const file = join(ROOT, 'docs/images', `${name}.jpg`);
    writeFileSync(file, await page.screenshot({ type: 'jpeg', quality: 70 }));
    console.log(`${file}  ${Math.round(statSync(file).size / 1000)} KB`);
  }
}
async function film() {
  const file = join(OUT, 'cityhop.mp4');
  mkdirSync(OUT, { recursive: true });
  // H.264 in the colours every player knows, and never more than 2.5 Mbit a second: 30 seconds stay under 10 MB.
  const how =
    `-y -loglevel error -f image2pipe -c:v mjpeg -framerate ${FPS} -i - -vf scale=out_range=tv,format=yuv420p ` +
    '-c:v libx264 -preset slow -crf 20 -maxrate 2500k -bufsize 5000k -movflags +faststart -an';
  if (!sheet) encoder = spawn('ffmpeg', [...how.split(' '), file], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (const name of only ?? Object.keys(SCENES)) {
    await SCENES[name]();
    console.log(`${name}: ${(shots / FPS).toFixed(1)} s`);
  }
  if (sheet) return;
  encoder.stdin.end();
  const [code] = await once(encoder, 'close');
  if (code) throw Error(`ffmpeg stopped with ${code}`);
  const { size } = statSync(file);
  console.log(`${file}  ${(size / 1e6).toFixed(1)} MB`);
  if (size > MOST) throw Error('More than 10 MB: GitHub will not take it');
}
async function lookAround() {
  mkdirSync(OUT, { recursive: true });
  for (const [n, spot] of spots.entries()) {
    if (typeof spot === 'string') await open(spot);
    else {
      await vegas();
      const [x, y, a, z, hour = 13] = spot;
      await sky(hour);
      await stand(x, y, a, z);
      await calm();
      if (spot.length === 2) await atHome(spot);
      await calm();
    }
    await draw();
    if (process.argv.includes('--bare')) await page.evaluate(() => document.body.classList.add('bare'));
    await step();
    writeFileSync(join(OUT, `spot-${n}.jpg`), await page.screenshot({ type: 'jpeg', quality: 70 }));
  }
}
try {
  const unknown = only?.filter((n) => !(n in (pictures ? PICTURES : SCENES)));
  if (unknown?.length) throw Error(`No scene called ${unknown.join(', ')}`);
  if (spots) await lookAround();
  else {
    if (!only || only.some((n) => ['home', 'save', 'nearby'].includes(n))) await makeUpSale();
    await (pictures ? takePictures() : film());
  }
} finally {
  await browser.close();
  server.close();
}
