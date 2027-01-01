// How fast a place opens and how smooth it is to fly through. Times depend on the machine and the network, so compare runs made together.
// node tools/bench.mjs [--live] [--against=../other-checkout] [--runs=3]
// Without --live it serves this checkout and New York from public-data/, so the network takes no time and only our own work shows.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, normalize, resolve} from 'node:path';
import {chromium} from 'playwright-core';

const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.split('=')[1], live = process.argv.includes('--live'), runs = +(arg('runs') || 3), FLY = 8000, STILL = 1000;
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.css': 'text/css', '.webp': 'image/webp'};
const servers = [];
async function serve(root) {
  const server = createServer((req, res) => {
    const path = normalize(new URL(req.url, 'http://x').pathname), file = path === '/' ? join(root, 'web/index.html') : path.startsWith('/data/') ? join(root, 'public-data', path.slice(6)) : join(root, 'web', path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, {'content-type': TYPES[extname(file)] ?? 'application/octet-stream'}).end(readFileSync(file));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); servers.push(server);
  return `http://127.0.0.1:${server.address().port}/`;
}
const here = join(import.meta.dirname, '..'), sites = live ? {live: 'https://cityhop.cityhop.workers.dev/'} : {now: await serve(here)};
if (!live && arg('against')) sites.before = await serve(resolve(arg('against')));
const PLACES = {'New York': 'nyc', ...(live && {'Solana Beach': '06073&near=32.9935,-117.2600', Chicago: '17031&near=41.8827,-87.6278'})};

// One new browser a time, so nothing is left over from the run before.
async function measure(site, place) {
  const browser = await chromium.launch({channel: 'chrome', headless: true, args: process.platform === 'darwin' ? ['--use-angle=metal'] : []});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 720}}), t0 = Date.now();
    await page.goto(`${site}?town=${place}`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, {timeout: 60000});
    const first = Date.now() - t0;
    await page.waitForFunction(still => {        // nothing new asked for or built for a while
      const t = [...ride.tiles.values()], key = t.length + ',' + t.filter(q => q.g).length, w = window.settled ??= {};
      if (w.key !== key || !t.every(q => q.g)) Object.assign(w, {key, at: performance.now()});
      return performance.now() - w.at > still;
    }, STILL, {timeout: 60000, polling: 50});
    const around = Date.now() - t0 - STILL, kb = await page.evaluate(() => ride.stats().bytes / 1e3);
    const flight = await page.evaluate(async ms => {
      const files = new Set(ride.stats().log), before = files.size, jobs = ride.frames.jobs && structuredClone(ride.frames.jobs), gaps = [], waits = [];
      Object.assign(ride.me, {z: 60, v: 0, a: 0}); ride.keys.f = true;
      for (let t = performance.now(), end = t + ms; t < end;) {
        await new Promise(requestAnimationFrame); const now = performance.now(); gaps.push(now - t); t = now;
        for (const f of ride.stats().log) if (!files.has(f)) { files.add(f); waits.push(f.ms); }
      }
      const name = 'building a new square', a = jobs?.[name] ?? {n: 0, ms: 0}, b = ride.frames.jobs?.[name];
      return {gaps, waits, built: b && b.n - a.n, build: b && b.n > a.n ? (b.ms - a.ms) / (b.n - a.n) : null, worst: b?.worst ?? null};
    }, FLY);
    const mid = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null;
    return {'first picture, ms': first, 'everything around you, ms': around, 'downloaded by then, KB': kb, 'flying: wait for a file, ms': mid(flight.waits), 'flying: squares built': flight.built,
      'flying: build one square, ms': flight.build, 'slowest square, ms': flight.worst, 'flying: late frames, of 100': flight.gaps.filter(g => g > 25).length / flight.gaps.length * 100, 'flying: worst frame, ms': Math.max(...flight.gaps)};
  } finally { await browser.close(); }
}
const show = v => v == null ? '–' : v < 20 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US');
for (const [name, place] of Object.entries(PLACES)) {
  const got = Object.fromEntries(Object.keys(sites).map(s => [s, []]));
  for (let n = 0; n < runs; n++) for (const s of n % 2 ? Object.keys(sites).reverse() : Object.keys(sites)) got[s].push(await measure(sites[s], place));     // taking turns, so a busy moment hits both
  const middle = (s, k) => { const v = got[s].map(r => r[k]).filter(x => x != null).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : null; }, names = Object.keys(sites);
  console.log(`\n${name}, middle of ${runs} runs\n| | ${names.join(' | ')} |\n|---|${names.map(() => '---:|').join('')}`);
  for (const k of Object.keys(got[names[0]][0])) console.log(`| ${k} | ${names.map(s => show(middle(s, k))).join(' | ')} |`);
}
servers.forEach(s => s.close());
