// What each graphics setting looks like and costs: pictures at the same spots, how long a frame takes, graphics memory and download.
// node tools/graphics.mjs [--only=street,strip] [--looks=normal,high,ultra] [--size=1440x932] [--out=look/graphics] [--data=<folder>,<folder>] [--laps=2] [--speed=12] [--seconds=5] [--weather=rain]
// --looks also takes single parts of them: pixels, shadows, corners, mirror, sky, detail, glow, farther. Each is then tried alone on Normal.
// The screen has two dots for each point, as a MacBook has. Each look rides the same way for some seconds. Frames are not
// held back to 60 a second, so that one sees how much room is left. With --held they are, as for people, and then the chip slows itself down and
// its own time says little. Times are of this machine, and of what else it does: laps repeats all of them.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from './chrome.mjs';
import { countGpu } from './gpu-count.mjs';
import { TRUST, publish } from './published.mjs';
import { LOOKS } from '../web/src/fine/looks.ts';
const ROOT = join(import.meta.dirname, '..'),
  arg = (n, or) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? or,
  [width, height] = arg('size', '1440x932').split('x').map(Number),
  out = resolve(arg('out', join(ROOT, 'look/graphics'))),
  folders = (
    arg('data')
      ?.split(',')
      .map((f) => resolve(f)) ?? [join(ROOT, 'us'), join(ROOT, '../../../us')]
  ).filter((f) => existsSync(f)),
  held = process.argv.includes('--held');
const PLACES = {
  street: { at: 'nyc&spot=40.740929,-73.988288,118', hour: 13 },
  skyline: { at: 'nyc&spot=40.698500,-74.016500,15,90', hour: 15, still: true },
  avenue: { at: 'nyc&spot=40.754900,-73.984000,29', hour: 15.5 },
  strip: { at: '32003&spot=36.112600,-115.172800,10', hour: 14, code: '32003' },
  dusk: { at: '32003&spot=36.112600,-115.172800,10', hour: 18.1, code: '32003' },
  suburb: { at: '08031&spot=39.698900,-104.955400,0', hour: 9, code: '08031' },
};
const NONE = {
  pixels: 1.75,
  over: 1,
  shadows: 0,
  reach: [],
  corners: 0,
  mirror: 0,
  sky: false,
  detail: false,
  glow: false,
  extra: [],
  farther: 0,
};
const { high, ultra, max } = LOOKS,
  ALL = {
    normal: 'normal',
    bare: NONE,
    pixels: { ...NONE, pixels: 2 },
    pixels3: { ...NONE, pixels: 2.5, over: 1.25 },
    shadows: { ...NONE, shadows: high.shadows, reach: high.reach },
    corners: { ...NONE, corners: 1 },
    mirror: { ...NONE, mirror: 256 },
    sky: { ...NONE, sky: true },
    detail: { ...NONE, detail: true },
    glow: { ...NONE, glow: true },
    farther: { ...NONE, farther: ultra.farther },
    high,
    picked: 'high', // as someone who picks it gets it: with fewer dots when it is too slow
    ultra,
    max,
    // What only Max has, each alone on Ultra, and then what only Ultra has, each alone on High.
    ...Object.fromEntries(
      ['soft', 'bounce', 'haze', 'grass'].map((e) => [
        e,
        { ...ultra, extra: [...ultra.extra, ...(e === 'haze' ? ['soft'] : []), e] },
      ]),
    ),
    ...Object.fromEntries(ultra.extra.map((e) => [e, { ...high, extra: [e] }])),
    far: { ...ultra, farther: 1700 },
    dots: { ...ultra, pixels: 3, over: 1.5 },
  },
  looks = arg('looks', 'normal,high,ultra').split(',');
mkdirSync(out, { recursive: true });
const mid = (a, p = 0.5) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0,
  rows = [];
for (const [name, place] of Object.entries(PLACES).filter(
  ([n]) => !arg('only') || arg('only').split(',').includes(n),
)) {
  if (place.code && !folders.some((f) => existsSync(join(f, `${place.code}.pack`)))) {
    console.log(`${name} is left out: no ${place.code}.pack here`);
    continue;
  }
  const site = await publish(ROOT, { us: folders }),
    browser = await chromium.launch({
      channel: CHANNEL,
      headless: true,
      args: [
        ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
        TRUST,
        ...(held ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit']),
      ],
    }),
    page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.log(`${name}: ${e.message}`));
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type()) && !/useProgram|404/.test(m.text()))
      console.log(
        `${name}: ${m
          .text()
          .replace(/[^]*FRAGMENT\n/, '')
          .slice(0, 500)}`,
      );
  });
  await page.addInitScript(countGpu);
  await page.addInitScript(
    ([hour, weather]) => {
      Math.random = ((s) => () => (
        (s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0),
        (s >>> 0) / 4294967296
      ))(7);
      localStorage.setItem('city-ride-ui', JSON.stringify({ v: 6, real: false, hour, weather, graph: true }));
    },
    [place.hour, arg('weather', 'clear')],
  );
  await page.goto(`${site.url}?town=${place.at}`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 90000 });
  await page.evaluate(() => document.body.classList.add('bare'));
  await page.waitForTimeout(5000);
  const settle = () =>
    page.waitForFunction(
      () => {
        const t = [...ride.tiles.values()],
          key = [t.length, ride.stats().shapes].join(),
          w = (window.settled ??= {});
        if (w.key !== key || !t.every((q) => q.g && !q.stale)) Object.assign(w, { key, at: performance.now() });
        return performance.now() - w.at > 1500;
      },
      null,
      { timeout: 60000, polling: 200 },
    );
  await settle();
  const start = await page.evaluate(() => ({ ...ride.me }));
  // Only what was in view once is on the graphics chip, and shadows and reflections look behind you: so it looks around first.
  for (let i = 1; i <= 8; i++) {
    await page.evaluate((a) => Object.assign(ride.me, { a }), start.a + (i * Math.PI) / 4);
    await page.waitForTimeout(150);
  }
  for (let lap = 0; lap < +arg('laps', 1); lap++)
    for (const look of looks) {
      const { code, bytes } = site.sent,
        load = loadavg()[0];
      await page.evaluate(async (look) => {
        await ride.picture.go(look);
      }, ALL[look]);
      await page.evaluate((me) => Object.assign(ride.me, me, { v: 0, vz: 0, held: me.z > 0 }), start);
      await page.waitForTimeout(600);
      await settle();
      if (!lap)
        await page.screenshot({ path: join(out, `${name}-${look}.jpg`), type: 'jpeg', quality: 92, scale: 'device' });
      const r = await page.evaluate(
        async ([start, still, speed, ms]) => {
          const gaps = [],
            chip = [];
          let last = performance.now();
          const from = last;
          while (last - from < ms) {
            await new Promise(requestAnimationFrame);
            const now = performance.now(),
              d = still ? 0 : ((now - from) / 1000) * speed;
            gaps.push(now - last);
            last = now;
            chip.push(ride.frames.chip[ride.frames.at]);
            Object.assign(ride.me, {
              x: start.x + Math.sin(start.a) * d,
              y: start.y + Math.cos(start.a) * d,
              v: still ? 0 : speed,
            });
          }
          const s = ride.stats();
          return {
            gaps: gaps.slice(5),
            chip: [...ride.frames.chip].filter((c) => c > 0),
            work: [...ride.frames.work].filter((c) => c > 0),
            memory: window.gpu.bytes / 1e6,
            calls: s.calls,
            tris: s.tris / 1e6,
            dots: Math.max(...[...document.querySelectorAll('canvas')].map((c) => c.width * c.height)),
          };
        },
        [start, place.still, +arg('speed', 12), 1000 * arg('seconds', 5)],
      );
      const row = {
        place: name,
        look,
        lap,
        load, // what else this computer did, in the minute before
        middle: mid(r.gaps),
        slow: mid(r.gaps, 0.99),
        end: mid(r.gaps.slice(r.gaps.length >> 1)), // the second half alone, after it may have gone down a step
        chip: mid(r.chip),
        chipSlow: mid(r.chip, 0.95),
        code: mid(r.work),
        memory: r.memory,
        calls: r.calls,
        tris: r.tris,
        Mdots: r.dots / 1e6,
        KB: (site.sent.code - code) / 1e3,
        MB: (site.sent.bytes - bytes) / 1e6,
      };
      rows.push(row);
      console.log(
        Object.entries(row)
          .map(([k, x]) => (typeof x === 'number' ? `${k} ${x.toFixed(1)}` : x))
          .join(' | '),
      );
    }
  await browser.close();
  site.close();
}
writeFileSync(join(out, `numbers-${Date.now()}.json`), JSON.stringify(rows, null, 1));
