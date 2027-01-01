// How fast a place opens and how smooth it is to fly through. Times depend on the machine and the network, so compare runs made together.
// It fails when the first picture takes longer than the goal, or, with --against, clearly longer than in the other checkout.
// node tools/bench.mjs [--live] [--against=../other-checkout] [--runs=3] [--wait=50] [--only=Denver] [--open] [--goal=1000]
// --pieces uses those pieces even when us/ is there, as GitHub does.
// --open only opens each place and does not fly. --goal=0 switches the goal off, for machines slower than a player's.
// Without --live it serves this checkout, so the network takes no time and only our own work shows; --wait adds that many ms to each
// answer. New York comes from public-data/. The other places come from us/, or from the small
// pieces in tests/fixtures/counties/ when this computer has not built the counties.
import {createServer} from 'node:http';
import {appendFileSync, closeSync, existsSync, openSync, readFileSync, readSync, statSync} from 'node:fs';
import {extname, join, normalize, resolve} from 'node:path';
import {chromium} from 'playwright-core';

const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.split('=')[1], live = process.argv.includes('--live'), runs = +(arg('runs') || 3), wait = +(arg('wait') || 0), FLY = 5000, STILL = 1000, GOAL = +(arg('goal') ?? 1000), opens = process.argv.includes('--open');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.css': 'text/css', '.webp': 'image/webp'};
const servers = [], here = join(import.meta.dirname, '..');
// In a worktree us/ is in the main checkout, three folders up.
const US = [...(process.argv.includes('--pieces') ? [] : [join(here, 'us'), join(here, '../../../us')]), join(here, 'tests/fixtures/counties')].find(f => existsSync(join(f, '06073.pack')));
async function serve(root) {
  const server = createServer((req, res) => {
    const path = normalize(new URL(req.url, 'http://x').pathname), file = path === '/' ? join(root, 'web/index.html') : US && path.startsWith('/data/us/') ? join(US, path.slice(9)) : path.startsWith('/data/') ? join(root, 'public-data', path.slice(6)) : join(root, 'web', path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    // A county is one large file, asked for in pieces.
    const size = statSync(file).size, part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || ''), from = part ? +part[1] : 0, to = part ? Math.min(+part[2], size - 1) : size - 1, body = Buffer.alloc(Math.max(0, to - from + 1)), f = openSync(file);
    readSync(f, body, 0, body.length, from); closeSync(f);
    setTimeout(() => res.writeHead(part ? 206 : 200, {'content-type': TYPES[extname(file)] ?? 'application/octet-stream'}).end(body), wait);
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); servers.push(server);
  return `http://127.0.0.1:${server.address().port}/`;
}
const sites = live ? {live: 'https://cityhop.cityhop.workers.dev/'} : {now: await serve(here)};
if (!live && arg('against')) sites.before = await serve(resolve(arg('against')));
// Different kinds of place: dense, suburb, two skylines and open country.
const PLACES = {'New York': 'nyc', ...Object.fromEntries(Object.entries(JSON.parse(readFileSync(join(here, 'tools/places.json')))).map(([n, [code, lat, lon]]) => [n, `${code}&near=${lat},${lon}`]))};

// Chrome sometimes hangs as it starts on a fresh machine. That says nothing about the game, so try again.
async function launch(tries = 3) {
  try { return await chromium.launch({channel: 'chrome', headless: true, timeout: 45000, args: process.platform === 'darwin' ? ['--use-angle=metal'] : []}); } catch (e) { if (tries < 2) throw e; console.log('Chrome did not start, trying again'); return launch(tries - 1); }
}
// One new browser a time, so nothing is left over from the run before.
async function measure(site, place) {
  const browser = await launch();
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
    const around = Date.now() - t0 - STILL, kb = await page.evaluate(() => ride.stats().bytes / 1e3), open = {'first picture, ms': first, 'everything around you, ms': around, 'downloaded by then, KB': kb};
    if (opens) return open;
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
    return {...open, 'flying: wait for a file, ms': mid(flight.waits), 'flying: squares built': flight.built,
      'flying: build one square, ms': flight.build, 'slowest square, ms': flight.worst, 'flying: late frames, of 100': flight.gaps.filter(g => g > 25).length / flight.gaps.length * 100, 'flying: worst frame, ms': Math.max(...flight.gaps)};
  } finally { await browser.close(); }
}
const slow = [];
const say = t => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, t + '\n'); };
const show = v => v == null ? '–' : v < 20 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US');
for (const [name, place] of Object.entries(PLACES).filter(([n]) => !arg('only') || n.includes(arg('only')))) {
  const got = Object.fromEntries(Object.keys(sites).map(s => [s, []]));
  const more = async () => { for (let n = 0; n < runs; n++) for (const s of n % 2 ? Object.keys(sites).reverse() : Object.keys(sites)) got[s].push(await measure(sites[s], place)); };     // taking turns, so a busy moment hits both
  await more();
  const middle = (s, k) => { const v = got[s].map(r => r[k]).filter(x => x != null).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : null; }, names = Object.keys(sites);
  let now = middle(names[0], 'first picture, ms'), was = sites.before && middle('before', 'first picture, ms');
  const worse = () => was && now > was * 1.3 && now > was + 250;
  // A shared machine has slow moments. Measure again before blaming the code, and judge all runs together.
  if (worse()) { console.log(`${name} looks slower, measuring again`); await more(); now = middle(names[0], 'first picture, ms'); was = middle('before', 'first picture, ms'); }
  if (GOAL && now > GOAL) slow.push(`${name} is over the goal of ${GOAL} ms`);
  if (worse()) slow.push(`${name} went from ${Math.round(was)} to ${Math.round(now)} ms`);
  say(`\n${name}, middle of ${got[names[0]].length} runs\n\n| | ${names.join(' | ')} |\n|---|${names.map(() => '---:|').join('')}`);
  for (const k of Object.keys(got[names[0]][0])) say(`| ${k} | ${names.map(s => show(middle(s, k))).join(' | ')} |`);
}
servers.forEach(s => s.close());
if (slow.length) { say(`\nToo slow to the first picture: ${slow.join(', ')}`); process.exitCode = 1; }
