// How heavy the game is, against the limits in tools/perf-limits.json. Exit code 1 when one is passed.
// node tools/perf.mjs [--update]   --update writes new limits, a little above what was just measured.
// Sizes, requests and triangles are the same on every machine, so they decide. Times depend on the machine and are only shown.
import {createServer} from 'node:http';
import {gzipSync} from 'node:zlib';
import {appendFileSync, existsSync, readFileSync, writeFileSync} from 'node:fs';
import {extname, join, normalize} from 'node:path';
import {chromium} from 'playwright-core';

const ROOT = join(import.meta.dirname, '..'), WEB = join(ROOT, 'web'), DATA = join(ROOT, 'public-data'), LIMITS = join(import.meta.dirname, 'perf-limits.json');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.css': 'text/css', '.webp': 'image/webp'};
const sent = {bytes: 0, code: 0, requests: 0};
const server = createServer((req, res) => {     // public maps only, code gzipped as a host would
  const path = normalize(new URL(req.url, 'http://x').pathname), file = path === '/' ? join(WEB, 'index.html') : path.startsWith('/data/') ? join(DATA, path.slice(6)) : join(WEB, path);
  sent.requests++;
  if (!existsSync(file)) return res.writeHead(404).end();
  const text = /\.(html|js|css|json|svg)$/.test(file), body = text ? gzipSync(readFileSync(file)) : readFileSync(file);
  sent.bytes += body.length; if (text) sent.code += body.length;
  res.writeHead(200, {'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600', ...(text && {'content-encoding': 'gzip'})}).end(body);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const gl = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({channel: 'chrome', headless: true, args: [...gl, '--enable-precise-memory-info']}), measured = {}, shown = {};

async function ride(name, query) {
  sent.bytes = sent.code = sent.requests = 0;
  const context = await browser.newContext({viewport: {width: 1280, height: 720}}), page = await context.newPage(), t0 = Date.now();
  await page.addInitScript(() => { Math.random = (s => () => (s = Math.imul(s ^ s >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (s >>> 0) / 4294967296))(7); });
  await page.goto(`http://127.0.0.1:${server.address().port}/?town=${query}`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, {timeout: 60000});
  shown[`${name}: ready, ms`] = Date.now() - t0;
  await page.waitForTimeout(2500);
  Object.assign(measured, {[`${name}: first load, KB`]: sent.bytes / 1e3, [`${name}: code, KB`]: sent.code / 1e3, [`${name}: requests`]: sent.requests});
  const look = async (where, set) => {
    await page.evaluate(o => Object.assign(ride.me, {v: 0, vz: 0, ...o}), set); await page.waitForTimeout(4500);
    const s = await page.evaluate(async () => { const t = []; let last = performance.now(); for (let i = 0; i < 60; i++) { await new Promise(requestAnimationFrame); const n = performance.now(); t.push(n - last); last = n; } t.sort((a, b) => a - b); const s = ride.stats(); return {tris: s.tris, calls: s.calls, slow: t[57], heap: performance.memory?.usedJSHeapSize / 1e6}; });
    measured[`${name}, ${where}: triangles, thousands`] = s.tris / 1e3; measured[`${name}, ${where}: draw calls`] = s.calls;
    shown[`${name}, ${where}: slowest frames, ms`] = s.slow; shown[`${name}, ${where}: page memory, MB`] = s.heap;
  };
  await look('street', {z: 0});
  await page.keyboard.press('6'); await page.keyboard.press('f');
  await look('high up', {z: 200});
  measured[`${name}: whole visit, KB`] = sent.bytes / 1e3;
  await context.close();
}
await ride('New York', 'nyc'); await ride('Dunwoody', 'dunwoody');
await browser.close(); server.close();

const limits = existsSync(LIMITS) ? JSON.parse(readFileSync(LIMITS)) : {}, n = v => v == null ? '' : Math.round(v).toLocaleString('en-US');
if (process.argv.includes('--update')) { writeFileSync(LIMITS, JSON.stringify(Object.fromEntries(Object.entries(measured).map(([k, v]) => [k, Math.ceil(v * 1.15)])), null, 1) + '\n'); console.log('new limits written'); process.exit(); }
const over = Object.entries(measured).filter(([k, v]) => !(v <= limits[k]));
const table = ['| Measure | Now | Limit | |', '|---|---:|---:|---|', ...Object.entries(measured).map(([k, v]) => `| ${k} | ${n(v)} | ${n(limits[k])} | ${v <= limits[k] ? 'ok' : '**over**'} |`), '', '| Only shown, depends on the machine | |', '|---|---:|', ...Object.entries(shown).map(([k, v]) => `| ${k} | ${n(v)} |`)].join('\n');
console.log(table);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Speed and size\n\n${table}\n`);
if (over.length) { console.log(`\nOver the limit: ${over.map(([k]) => k).join(', ')}. If that is worth it, run "make perf-limits" and say why in the pull request.`); process.exitCode = 1; }
