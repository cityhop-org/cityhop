// Does the first picture come, anywhere in the US? Opens about 220 places with the code of this checkout and the map files of the live site, and
// says for each whether it came, how long it took, what went wrong, and whether a square is still missing after 20 seconds.
// node tools/places-check.mjs [--line=fast|slow|shuffled] [--seed=1] [--every=1] [--from=0] [--count=999] [--pages=3] [--only=06037]
//   --line   fast: as it comes. slow: like a poor phone line. shuffled: every answer waits a random moment, so that squares and lists come in
//            an order that nobody planned. That found a start that never came.
//   --seed   another order. --every=4 takes one place of four, --from and --count a part of the list.
// The places are in spots.json: 200 that are as close together as people are, which is the middle of random Census tracts of some 4,000
// people each, and 20 of the emptiest. Those in places.json come first. Needs the network, so GitHub does not run it.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from './chrome.mjs';
import { read } from './ts.mjs';

const ROOT = join(import.meta.dirname, '..'),
  LIVE = process.env.SITE ?? 'https://cityhop.cityhop.workers.dev/',
  arg = (n, or) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? or,
  line = arg('line', 'fast'),
  only = arg('only', ''),
  PICTURE = 15000, // ms until the first picture, at most
  ALL = 20000, // and until every square near the start stands
  SLOW = { wait: 300, bytes: 200 }; // ms for each answer, and bytes for each ms more
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
};
const json = (name) => JSON.parse(readFileSync(join(import.meta.dirname, name), 'utf8')),
  { people, wild } = json('spots.json');
const places = [
  ...Object.entries(json('places.json')),
  ...people.map((p) => ['people', p]),
  ...wild.map((p) => ['wild', p]),
]
  .filter(([, p]) => p[0].startsWith(only))
  .filter((_, n) => n % +arg('every', 1) === 0)
  .slice(+arg('from', 0))
  .slice(0, +arg('count', 999));

// The same random order each time it is asked for with the same seed.
let seed = +arg('seed', 1) * 7919;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647,
  pause = (ms) => new Promise((done) => setTimeout(done, ms));
const late = (bytes) => {
  if (line === 'slow') return SLOW.wait + bytes / SLOW.bytes;
  return line === 'shuffled' ? random() ** 2 * 2500 : 0;
};
// What the live site said, so that a place that is tried again costs it nothing. Pieces of packs are small.
const said = new Map();
async function fromLive(path, range) {
  const key = `${path} ${range ?? ''}`,
    known = said.get(key);
  if (known) return known;
  const r = await fetch(LIVE + path, { headers: range ? { range } : {} }),
    answer = { status: r.status, body: Buffer.from(await r.arrayBuffer()) };
  if (r.ok) said.set(key, answer);
  return answer;
}
const server = createServer(async (req, res) => {
  const { pathname: path, search } = new URL(req.url, 'http://x'),
    map = path.startsWith('/us/');
  try {
    if (map) {
      const { status, body } = await fromLive(path.slice(1) + search, req.headers.range);
      await pause(late(body.length));
      return res.writeHead(status, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
    }
    const file = path === '/' ? join(ROOT, 'web/index.html') : join(ROOT, 'web', path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    return res
      .writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
      .end(read(file, true));
  } catch (e) {
    console.error(`${path}: ${e.message}`);
    return res.writeHead(502).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const site = `http://127.0.0.1:${server.address().port}/`,
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args: process.platform === 'darwin' ? ['--use-angle=metal'] : [],
  });

const standing = () => {
  const all = [...(window.ride?.tiles?.values() ?? [])];
  return {
    first: window.ride?.stats?.().firstMs ?? 0,
    squares: all.length,
    left: all.filter((q) => !q.g).length,
    missing: window.ride?.stats?.().missing ?? 0,
  };
};
async function open([kind, [code, lat, lon]]) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } }),
    page = await context.newPage(),
    errors = [],
    t0 = Date.now();
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(`${site}?town=${code}&near=${lat},${lon}`);
    const came = await page
      .waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: PICTURE, polling: 50 })
      .then(() => true)
      .catch(() => false);
    if (came)
      await page
        .waitForFunction(() => ride.tiles.size > 0 && [...ride.tiles.values()].every((q) => q.g), null, {
          timeout: Math.max(1, ALL - (Date.now() - t0)),
          polling: 100,
        })
        .catch(() => {});
    return { kind, code, lat, lon, came, ...(await page.evaluate(standing)), errors };
  } catch (e) {
    return {
      kind,
      code,
      lat,
      lon,
      came: false,
      first: 0,
      squares: 0,
      left: 0,
      missing: 0,
      errors: [...errors, e.message],
    };
  } finally {
    await context.close();
  }
}
const results = [];
async function work() {
  for (let p = places.shift(); p; p = places.shift()) {
    let r = await open(p);
    // A machine that was busy for a moment is no fault of the game. One that fails twice is.
    if (!r.came) r = { ...(await open(p)), again: true };
    results.push(r);
    if (!r.came || r.errors.length || r.left || r.again)
      console.log(
        `${r.came ? (r.again ? 'second try' : 'look at') : 'NO PICTURE'}  ${r.kind} ?town=${r.code}&near=${r.lat},${r.lon}  ` +
          `${r.first} ms, ${r.left} of ${r.squares} squares left${r.missing ? `, ${r.missing} did not come` : ''}${r.errors.length ? `, ${r.errors.join('; ').slice(0, 200)}` : ''}`,
      );
  }
}
console.log(`${places.length} places, a ${line} line, ${arg('pages', 3)} at a time`);
await Promise.all(Array.from({ length: +arg('pages', 3) }, work));
await browser.close();
server.close();
const times = results.flatMap((r) => (r.came ? [r.first] : [])).sort((a, b) => a - b),
  part = (f) => times[Math.min(times.length - 1, Math.floor(times.length * f))] ?? 0,
  bad = results.filter((r) => !r.came);
console.log(
  `${results.length - bad.length} of ${results.length} drew the first picture: half within ${part(0.5)} ms, 9 of 10 within ${part(0.9)} ms, the slowest after ${part(1)} ms. ` +
    `${results.filter((r) => r.came && r.left).length} had squares left after ${ALL / 1000} s, ${results.filter((r) => r.errors.length).length} had errors.`,
);
if (bad.length) process.exitCode = 1;
