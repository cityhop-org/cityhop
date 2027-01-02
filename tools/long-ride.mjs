// A long ride, fast, through dense places: does memory stay the same, and is it still smooth after minutes?
// node tools/long-ride.mjs [--phone] [--only=Chicago] [--minutes=2] [--speed=250] [--data=<folder>,<folder>] [--of=<checkout>] [--json=<file>]
// It rides away from the start in a straight line and back again, a lap, until the time is up and at least three times. At the start of each lap
// it stands still and waits for everything around it, so the same squares are there every time. What is kept then must be the same too: the
// first lap may fill caches, every later one may add nothing. Exit code 1 when it does, or with --phone when a limit in tools/phone-limits.json
// is passed.
// --phone imitates one: a small screen, a processor four times slower than this one and the network of a phone. The graphics chip stays ours,
// and Chrome slows long work four times but the short work of a frame less than twice: a real phone is slower than the frames shown here.
// --data: folders with counties, in the order in which they are searched. Without it us/. New York's own map is in the repository.
// --of: rides through the code of another checkout, to compare with.
// Counts and bytes say the most: they are nearly the same on every machine. Times are only shown.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from './chrome.mjs';
import { countGpu } from './gpu-count.mjs';
import { TRUST, publish } from './published.mjs';

const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3),
  phone = process.argv.includes('--phone'),
  minutes = +(arg('minutes') ?? 2),
  speed = +(arg('speed') ?? 250), // metres a second, as in testride.ts
  HEIGHT = 120, // metres up, as there
  LAPS = 3, // fewer say nothing about growth
  GROWTH = 1.03, // how much more may be kept after the last lap than after the first one
  LATE = 25; // ms: a frame that took longer missed its turn on a screen of 60 a second
const ROOT = join(import.meta.dirname, '..'),
  LIMITS = join(import.meta.dirname, 'phone-limits.json');
// In a worktree us/ is in the main checkout, three folders up.
const folders = (
  arg('data')
    ?.split(',')
    .map((f) => resolve(f)) ?? [join(ROOT, 'us'), join(ROOT, '../../../us')]
).filter((f) => existsSync(f));
// code: the county whose file has to be there. turn: the way out, in degrees from north. far: how long that is, in metres.
const PLACES = {
  'New York': { query: 'nyc&spot=40.754900,-73.984000,29', far: 6000 },
  'Las Vegas': { code: '32003', query: '32003&spot=36.102700,-115.172800,15', far: 7000 },
  Chicago: { code: '17031', query: '17031&spot=41.882700,-87.627800,340', far: 7000 },
  'Denver and over the county line': { code: '08059', query: '08031&spot=39.739200,-104.990300,270', far: 12000 },
};
// A telephone in the middle of the range, and 4G as it mostly is. Against an M5 a processor that is four times slower is such a phone.
const PHONE = {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  },
  SLOWER = 4,
  NETWORK = { offline: false, latency: 70, downloadThroughput: 10e6 / 8, uploadThroughput: 3e6 / 8 };

const gl =
  process.platform === 'darwin'
    ? ['--use-angle=metal']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

// In the page: rides the lap, and keeps the time each frame took.
function driver({ speed, far, HEIGHT }) {
  const { me } = ride,
    from = { x: me.x, y: me.y, a: me.a },
    tour = (window.tour = { gone: 0, until: 0, turn: 0, gaps: [], peak: {} });
  let last = performance.now();
  const most = (name, v) => (tour.peak[name] = Math.max(tour.peak[name] ?? 0, v));
  const go = () => {
    const now = performance.now(),
      gap = now - last;
    last = now;
    const on = tour.gone < tour.until;
    if (on) {
      tour.gaps.push(gap);
      tour.gone = Math.min(tour.until, tour.gone + (speed * Math.min(gap, 100)) / 1000);
    }
    const s = tour.gone % (2 * far),
      back = s > far,
      d = back ? 2 * far - s : s;
    Object.assign(me, {
      x: from.x + Math.sin(from.a) * d,
      y: from.y + Math.cos(from.a) * d,
      a: from.a + (back ? Math.PI : 0) + (on ? 0 : tour.turn),
      z: HEIGHT,
      v: on ? speed : 0,
      vz: 0,
      h: null,
      held: true,
    });
    requestAnimationFrame(go);
  };
  go();
  setInterval(() => {
    const s = ride.stats();
    most('squares', s.loaded);
    most('gpu', window.gpu.bytes);
    most('tris', s.tris);
    most('calls', s.calls);
  }, 500);
}

const MB = 1e6,
  mid = (a, p = 0.5) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0;
// What a process holds, by the system's own count, which on a Mac has the memory it uses on the graphics chip in it.
function footprint(pid) {
  try {
    if (process.platform !== 'darwin')
      return +execFileSync('ps', ['-o', 'rss=', '-p', pid], { encoding: 'utf8' }) / 1e3;
    const m = /Footprint: ([\d.]+) (KB|MB|GB)/.exec(
      execFileSync('footprint', ['-p', String(pid)], { encoding: 'utf8' }),
    );
    return m ? +m[1] * { KB: 1e-3, MB: 1, GB: 1e3 }[m[2]] : 0;
  } catch {
    return 0; // it is only shown
  }
}

async function measure(name, { query, far }) {
  const site = await publish(resolve(arg('of') ?? ROOT), { us: folders }),
    browser = await chromium.launch({
      channel: CHANNEL,
      headless: true,
      args: [...gl, TRUST, '--enable-precise-memory-info'],
    });
  try {
    const page = await browser.newPage(phone ? PHONE : { viewport: { width: 1280, height: 720 } }),
      cdp = await page.context().newCDPSession(page),
      whole = await browser.newBrowserCDPSession(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (phone) {
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', NETWORK);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER });
    }
    await page.addInitScript(countGpu);
    await page.addInitScript(() => {
      Math.random = ((s) => () => (
        (s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0),
        (s >>> 0) / 4294967296
      ))(7);
    });
    const t0 = Date.now();
    await page.goto(`${site.url}?town=${query}`);
    await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 120000 });
    const first = Date.now() - t0;
    await page.waitForTimeout(5000); // what comes some seconds after the start
    await page.evaluate(driver, { speed, far, HEIGHT });
    // Until everything around is there and nothing has changed for two seconds.
    const settle = () =>
      page.waitForFunction(
        () => {
          const t = [...ride.tiles.values()],
            key = [t.length, ride.stats().shapes, window.gpu.bytes].join(),
            w = (window.settled ??= {});
          if (w.key !== key || !t.every((q) => q.g && !q.stale)) Object.assign(w, { key, at: performance.now() });
          return performance.now() - w.at > 2000;
        },
        null,
        { timeout: 90000, polling: 200 },
      );
    const rest = async () => {
      await settle();
      // Only what was in view once is on the graphics chip, so it looks around.
      for (let i = 1; i <= 6; i++) {
        await page.evaluate((a) => (window.tour.turn = a), (i * Math.PI) / 3);
        await page.waitForTimeout(250);
      }
      await settle();
      for (let i = 0; i < 2; i++) {
        await cdp.send('HeapProfiler.collectGarbage');
        await page.waitForTimeout(300);
      }
      const heap = await cdp.send('Runtime.getHeapUsage'),
        { metrics } = await cdp.send('Performance.getMetrics'),
        { processInfo } = await whole.send('SystemInfo.getProcessInfo'),
        of = (type) => processInfo.filter((p) => p.type === type).reduce((n, p) => n + footprint(p.id), 0);
      return {
        ...(await page.evaluate(() => {
          const s = ride.stats();
          return {
            squares: s.loaded,
            geometries: s.shapes,
            pictures: s.pictures,
            buffers: window.gpu.buffers,
            textures: window.gpu.textures,
            gpu: window.gpu.bytes / 1e6,
            forgotten: window.gpu.forgotten,
            forgottenMB: window.gpu.forgottenBytes / 1e6,
            sizes: window.gpu.sizes,
            kinds: { ...window.gpu.forgottenKinds },
          };
        })),
        heap: heap.usedSize / MB,
        arrays: (heap.backingStorageSize ?? 0) / MB,
        nodes: metrics.find((m) => m.name === 'Nodes')?.value ?? 0,
        listeners: metrics.find((m) => m.name === 'JSEventListeners')?.value ?? 0,
        page: of('renderer'),
        chip: of('GPU'),
        sent: site.sent.bytes / MB,
      };
    };
    await cdp.send('Performance.enable');
    const rests = [await rest()],
      began = Date.now();
    let peak = 0,
      riding = 0;
    while (rests.length <= LAPS || riding < minutes * 60e3) {
      const t = Date.now();
      await page.evaluate((m) => (window.tour.until += m), 2 * far);
      for (;;) {
        const h = await cdp.send('Runtime.getHeapUsage');
        peak = Math.max(peak, (h.usedSize + (h.backingStorageSize ?? 0)) / MB);
        if (await page.evaluate(() => window.tour.gone >= window.tour.until)) break;
        await page.waitForTimeout(1000);
      }
      riding += Date.now() - t;
      rests.push(await rest());
      if (Date.now() - began > 9 * 60e3) break;
    }
    const { gaps, top, jobs } = await page.evaluate(() => ({
      gaps: window.tour.gaps,
      top: window.tour.peak,
      jobs: ride.frames.jobs,
    }));
    const slowest = [...gaps].sort((a, b) => b - a).slice(0, Math.ceil(gaps.length / 100)),
      laps = rests.length - 1,
      km = (laps * 2 * far) / 1000;
    return {
      name,
      rests,
      jobs,
      errors,
      numbers: {
        'first picture, ms': first,
        'minutes of riding': riding / 60e3,
        kilometers: km,
        'squares at most': top.squares,
        'triangles at most, thousands': top.tris / 1e3,
        'draw calls at most': top.calls,
        'graphics memory at most, MB': top.gpu / MB,
        'page memory at most, MB': peak,
        'downloaded on the first lap, MB': rests[1].sent - rests[0].sent,
        'downloaded in all, MB': rests.at(-1).sent,
        'typical frame, ms': mid(gaps),
        '99 of 100 frames are faster than, ms': mid(gaps, 0.99),
        'the slowest 1%, ms on average': slowest.reduce((a, b) => a + b, 0) / slowest.length,
        'worst frame, ms': slowest[0],
        'late frames, of 100': (gaps.filter((g) => g > LATE).length / gaps.length) * 100,
      },
    };
  } finally {
    await browser.close();
    site.close();
  }
}

const say = (t) => {
    console.log(t);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, t + '\n');
  },
  show = (v) => (v < 20 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US'));
// What may not grow, and how much of it is noise: a few buttons or labels more say nothing.
const KEPT = {
  squares: ['squares', 0],
  geometries: ['shapes', 10],
  pictures: ['pictures', 3],
  buffers: ['buffers on the chip', 40],
  textures: ['pictures on the chip', 3],
  gpu: ['graphics memory, MB', 3],
  forgotten: ['left to the browser to delete', 3],
  heap: ['page memory, MB', 4],
  arrays: ['page memory in arrays, MB', 6],
  nodes: ['pieces of the page', 60],
  listeners: ['listeners', 20],
  page: ['process of the page, MB (system)', Infinity],
  chip: ['process of the chip, MB (system)', Infinity],
};
const bad = [],
  all = [],
  limits = phone && existsSync(LIMITS) ? JSON.parse(readFileSync(LIMITS)) : {};
for (const [name, place] of Object.entries(PLACES).filter(([n]) => !arg('only') || n.includes(arg('only')))) {
  if (place.code && !folders.some((f) => existsSync(join(f, `${place.code}.pack`)))) {
    console.log(`\n${name} is left out: no ${place.code}.pack here. Build it, or name the folder with --data=`);
    continue;
  }
  const r = await measure(name, place);
  all.push(r);
  say(`\n## ${name}${phone ? ', as on a phone' : ''}\n\n| | | Limit |\n|---|---:|---:|`);
  for (const [k, v] of Object.entries(r.numbers)) {
    const most = limits[k];
    say(`| ${k} | ${show(v)} | ${most === undefined ? '' : show(most)}${v > most ? ' **over**' : ''} |`);
    if (v > most) bad.push(`${name}: ${k} is ${show(v)}, the limit is ${show(most)}`);
  }
  say(
    `\nStanding at the start again after each lap:\n\n| | ${r.rests.map((_, i) => (i ? `lap ${i}` : 'before')).join(' | ')} |`,
  );
  say(`|---|${r.rests.map(() => '---:|').join('')}`);
  for (const [k, [what, noise]] of Object.entries(KEPT)) {
    const was = r.rests[1][k],
      now = r.rests.at(-1)[k],
      more = now > was * GROWTH && now > was + noise;
    say(`| ${what}${more ? ' **grows**' : ''} | ${r.rests.map((q) => show(q[k])).join(' | ')} |`);
    if (more) bad.push(`${name}: ${what} went from ${show(was)} to ${show(now)} in ${r.rests.length - 2} laps`);
  }
  const jobs = Object.entries(r.jobs).sort((a, b) => b[1].ms - a[1].ms);
  say('\n| Our own work | times | ms each | worst, ms |\n|---|---:|---:|---:|');
  for (const [what, j] of jobs) say(`| ${what} | ${show(j.n)} | ${(j.ms / j.n).toFixed(2)} | ${show(j.worst)} |`);
  for (const e of new Set(r.errors)) bad.push(`${name}: ${e}`);
}
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(all, null, 1));
if (bad.length) {
  say(`\nNot good:\n- ${bad.join('\n- ')}`);
  process.exitCode = 1;
}
