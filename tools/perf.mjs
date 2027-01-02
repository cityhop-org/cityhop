// How heavy the game is, against the limits in tools/perf-limits.json. Exit code 1 when one is passed.
// node tools/perf.mjs [--update]   --update writes new limits, a little above what was just measured.
// Sizes, requests and triangles are the same on every machine, so they decide. Times depend on the machine and are only shown.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from './chrome.mjs';
import { TRUST, publish } from './published.mjs';

const ROOT = join(import.meta.dirname, '..'),
  LIMITS = join(import.meta.dirname, 'perf-limits.json');
const site = await publish(ROOT),
  sent = site.sent; // the website as it goes online, with New York and no counties
const gl =
  process.platform === 'darwin'
    ? ['--use-angle=metal']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args: [...gl, TRUST, '--enable-precise-memory-info'],
  }),
  measured = {},
  shown = {};

async function ride(name, query) {
  sent.bytes = sent.code = sent.requests = 0;
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }),
    page = await context.newPage(),
    t0 = Date.now();
  await page.addInitScript(() => {
    Math.random = ((s) => () => (
      (s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0),
      (s >>> 0) / 4294967296
    ))(7);
  });
  await page.goto(`${site.url}?town=${query}`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  shown[`${name}: ready, ms`] = Date.now() - t0;
  await page.waitForTimeout(2500);
  // What was asked for before the first picture stood, but for the squares: how many of those far away are on their way by then depends on the
  // machine. A file that the worker asks for too counts once.
  const early = await page.evaluate(() => {
    const before = performance
        .getEntriesByType('resource')
        .filter((e) => e.startTime < ride.stats().firstMs - 1 && !/-?\d+_-?\d+(\.json\.gz|\.webp)$/.test(e.name)),
      files = new Map(before.map((e) => [e.name.split('?')[0], e.encodedBodySize])),
      kb = (is) => [...files].reduce((sum, [n, size]) => sum + (is.test(n) ? size : 0), 0) / 1e3;
    return { files: files.size, code: kb(/\.js$/), all: kb(/./) };
  });
  Object.assign(measured, {
    [`${name}, before the first picture: files`]: early.files,
    [`${name}, before the first picture: code, KB`]: early.code,
    [`${name}, before the first picture: all but squares, KB`]: early.all,
    [`${name}: first load, KB`]: sent.bytes / 1e3,
    [`${name}: code, KB`]: sent.code / 1e3,
    [`${name}: requests`]: sent.requests,
  });
  const look = async (where, set) => {
    await page.evaluate((o) => Object.assign(ride.me, { v: 0, vz: 0, ...o }), set);
    await page.waitForTimeout(4500);
    const s = await page.evaluate(async () => {
      const t = [];
      let last = performance.now();
      for (let i = 0; i < 60; i++) {
        await new Promise(requestAnimationFrame);
        const n = performance.now();
        t.push(n - last);
        last = n;
      }
      t.sort((a, b) => a - b);
      const s = ride.stats();
      return { tris: s.tris, calls: s.calls, slow: t[57], heap: performance.memory?.usedJSHeapSize / 1e6 };
    });
    measured[`${name}, ${where}: triangles, thousands`] = s.tris / 1e3;
    measured[`${name}, ${where}: draw calls`] = s.calls;
    shown[`${name}, ${where}: slowest frames, ms`] = s.slow;
    shown[`${name}, ${where}: page memory, MB`] = s.heap;
  };
  await look('street', { z: 0 });
  await page.keyboard.press('6');
  await page.keyboard.press('f');
  await look('high up', { z: 200 });
  measured[`${name}: whole visit, KB`] = sent.bytes / 1e3;
  await context.close();
}
// How many times in a row the first picture waits for an answer. Far from our servers each costs a quarter of a second, and in a place where nobody
// was lately a file of a county can take longer than that. Code, lists and the first squares count. What comes after them is not waited for.
async function inARow(name, query) {
  const slow = await publish(ROOT, { us: join(ROOT, 'tests/fixtures/counties'), quiet: 700 }),
    context = await browser.newContext({ viewport: { width: 1280, height: 720 } }),
    visit = async () => {
      const page = await context.newPage();
      await page.goto(`${slow.url}${query}`);
      await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
      await page.waitForTimeout(3000); // what comes after it
      await page.close();
    },
    squares = (rounds) => rounds.flat().filter((u) => /\.pack/.test(u));
  await visit();
  const before = new Set(squares(slow.rounds)),
    visits = slow.rounds.length;
  await visit();
  slow.close();
  // A browser only keeps a piece of a file that has a tag, see worker/index.ts.
  if (before.size)
    measured[`${name}, second visit: squares asked for again`] = squares(slow.rounds.slice(visits)).filter((u) =>
      before.has(u),
    ).length;
  const first = (is) => slow.rounds.findIndex((all) => all.some((u) => is.test(u))) + 1,
    needed = [
      /\/main\.js$/,
      /\/start-[^/]+\.js$/,
      /three\.module/,
      /\/index\.json|\/us\/map\/.*json\.gz$/,
      /\.pack|\d_-?\d+\.json/,
    ];
  const at = needed.map(first);
  if (at.includes(0)) throw Error(`${name}: not all of the start was asked for: ${at}`);
  measured[`${name}, before the first picture: answers in a row`] = Math.max(...at);
}
await ride('New York', 'nyc');
await inARow('New York', '');
await inARow('A county', '?town=08031');
await browser.close();
site.close();

const limits = existsSync(LIMITS) ? JSON.parse(readFileSync(LIMITS)) : {},
  n = (v) => (v == null ? '' : Math.round(v).toLocaleString('en-US'));
if (process.argv.includes('--update')) {
  writeFileSync(
    LIMITS,
    JSON.stringify(
      Object.fromEntries(
        Object.entries(measured).map(([k, v]) => [k, /in a row|again$/.test(k) ? v : Math.ceil(v * 1.15)]),
      ),
      null,
      1,
    ) + '\n',
  );
  console.log('new limits written');
  process.exit();
}
const over = Object.entries(measured).filter(([k, v]) => !(v <= limits[k]));
const table = [
  '| Measure | Now | Limit | |',
  '|---|---:|---:|---|',
  ...Object.entries(measured).map(
    ([k, v]) => `| ${k} | ${n(v)} | ${n(limits[k])} | ${v <= limits[k] ? 'ok' : '**over**'} |`,
  ),
  '',
  '| Only shown, depends on the machine | |',
  '|---|---:|',
  ...Object.entries(shown).map(([k, v]) => `| ${k} | ${n(v)} |`),
].join('\n');
console.log(table);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Speed and size\n\n${table}\n`);
if (over.length) {
  console.log(
    `\nOver the limit: ${over.map(([k]) => k).join(', ')}. If that is worth it, run "make perf-limits" and say why in the pull request.`,
  );
  process.exitCode = 1;
}
