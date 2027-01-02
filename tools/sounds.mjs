// Examples of the sounds to listen to, made by the game's own code faster than real time and without playing anything: local/sounds/*.wav.
// For each it says how loud it is, how loud its highest peak, and how much of it lies in which octave, and fails when one is too loud.
// node tools/sounds.mjs [--only=street]
import { createServer } from 'node:http';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { CHANNEL } from './chrome.mjs';
import { read } from './ts.mjs';
const ROOT = join(import.meta.dirname, '..'),
  OUT = join(ROOT, 'local/sounds'),
  RATE = 48000,
  only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
// at: where the page opens. ride: which one. keys: from which second on a key is held, or let go. hour and weather as in the game.
const SCENES = {
  street: {
    what: 'A busy street in New York at 5 in the afternoon: standing, then hopping along',
    at: '?town=nyc&spot=40.740929,-73.988288,118',
    hour: 17,
    keys: [
      [18, 'f', true],
      [20.5, 'f', false],
      [30, 'f', true],
      [32, 'f', false],
    ],
  },
  suburb: {
    from: 'lines',
    what: 'A quiet street with trees in Edgewater near Denver at 9 in the morning, on foot',
    at: '?town=08031&near=39.7573,-105.0492',
    hour: 9,
    ride: 'feet',
    keys: [
      [12, 'f', true],
      [24, 'f', false],
    ],
  },
  shore: {
    what: 'Beside the water of New York harbor at noon, then a hop along it',
    at: '?town=nyc&spot=40.702900,-74.016500,200',
    hour: 12,
    keys: [
      [30, 'f', true],
      [31.5, 'f', false],
    ],
  },
  flight: {
    what: 'The falcon goes up over New York, glides, dives and lands; then the bunny flies fast',
    at: '?town=nyc&spot=40.740929,-73.988288,118',
    hour: 13,
    ride: 'bird',
    keys: [
      [3, 'f', true],
      [3, 'u', true],
      [14, 'u', false],
      [22, 'n', true],
      [25, 'n', false],
      [30, 'f', false],
      [32, 'ride', 'bunny'],
      [33, 'u', true],
      [33.2, 'u', false],
      [34, 'ride', 'rocket'],
      [34, 'f', true],
      [34, 'u', true],
      [40, 'u', false],
      [43, 'f', false],
    ],
  },
  night: {
    from: 'lines',
    what: 'The same quiet street at 11 at night: crickets, and after 20 seconds rain',
    at: '?town=08031&near=39.7573,-105.0492',
    hour: 23,
    rain: 20,
    keys: [],
  },
  drive: {
    what: 'The car, the motorbike and the e-bike, each from standing to fast and back',
    at: '?town=nyc&spot=40.740929,-73.988288,118',
    hour: 3,
    ride: 'car',
    keys: [
      [3, 'f', true],
      [13, 'f', false],
      [17, 'ride', 'moto'],
      [18, 'f', true],
      [28, 'f', false],
      [32, 'ride', 'ebike'],
      [33, 'f', true],
      [41, 'f', false],
    ],
  },
  interface: { what: 'Twelve clicks and, three times, a home that is saved', at: '?town=nyc', face: true, keys: [] },
};
const SECONDS = 46;
let from = 'counties'; // which pieces of counties are served
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
};
const server = createServer((req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname),
    file =
      path === '/'
        ? join(ROOT, 'web/index.html')
        : path.startsWith('/data/us/')
          ? join(ROOT, 'tests/fixtures', from, path.slice(9))
          : path.startsWith('/data/')
            ? join(ROOT, 'public-data', path.slice(6))
            : join(ROOT, 'web', path);
  if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  let body = read(file),
    status = 200;
  const part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
  if (part) {
    body = Buffer.from(body).subarray(+part[1], +part[2] + 1);
    status = 206;
  }
  res.writeHead(status, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({
  channel: CHANNEL,
  headless: true,
  args: ['--mute-audio', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
});
// Runs in the page. The frame loop is stopped, and the rider, the cars and the sounds go on by hand, in steps of a 60th of a second.
async function make({ scene, rate, seconds }) {
  const [{ sound }, rider, { darkness }, { activity }, { PerspectiveCamera }, world] = await Promise.all([
    import('/src/sound/sound.ts'),
    import('/src/rider.ts'),
    import('/src/traffic-model.ts'),
    import('/src/pedestrians.ts'),
    import('/vendor/three.module.min.js'),
    import('/src/world.ts'),
  ]);
  window.halted = true;
  await new Promise((ok) => setTimeout(ok, 100));
  let seed = 7;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
    dt = 1 / 60,
    cam = new PerspectiveCamera(),
    { cars, tiles, me, keys } = ride,
    pick = (name) =>
      rider.pick(
        rider.RIDES.findIndex((r) =>
          name === 'ebike' ? r.name === 'E-bike' : name === 'moto' ? r.name === 'Moto' : r.kind === name,
        ),
      ),
    shown = { hour: scene.hour ?? 13, sun: scene.hour ?? 13, weather: 'clear' },
    ctx = new OfflineAudioContext(2, rate * seconds, rate);
  pick(scene.ride ?? 'bunny');
  const from = performance.now(),
    s = sound(
      ctx,
      {
        me,
        tiles,
        kind: rider.kind,
        gait: rider.gait,
        mph: rider.topMph,
        cars: () => cars.cars,
        shown: () => shown,
        dark: () => darkness(shown.sun),
        people: () => activity(shown.hour),
        city: () => !!world.index().city,
      },
      rand,
    ),
    made = performance.now() - from;
  cars.setHour(shown.hour);
  for (let i = 0; i < 3600; i++) cars.step(dt, me);
  s.open(0.6);
  const todo = [...scene.keys],
    seen = [];
  let took = 0,
    worst = 0,
    steps = 0;
  const frame = (t) => {
    while (todo.length && todo[0][0] <= t) {
      const [, key, on] = todo.shift();
      if (key === 'ride') pick(on);
      else keys[key] = on;
    }
    if (scene.rain && t > scene.rain) shown.weather = 'rain';
    rider.step(dt, cam);
    cars.step(dt, me);
    const a = performance.now();
    s.step(dt);
    const ms = performance.now() - a;
    took += ms;
    worst = Math.max(worst, ms);
    if (steps++ % 300 === 299)
      seen.push({
        t: Math.round(t),
        v: Math.round(me.v),
        z: Math.round(me.z),
        ...s.levels(),
        near: structuredClone(s.near),
      });
  };
  const face = [1, 2, 3, 3.3, 3.6, 6, 11, 12, 13, 14, 20, 21].map((t) => [t, 'tick']);
  face.push([8, 'saved'], [16, 'saved'], [24, 'saved']);
  if (scene.face) for (const [t, what] of face) void ctx.suspend(t).then(() => (s[what](), ctx.resume()));
  else
    for (let n = 1; n * dt < seconds; n++)
      void ctx.suspend(n * dt).then(() => {
        frame(n * dt);
        return ctx.resume();
      });
  const t0 = performance.now(),
    buffer = await ctx.startRendering(),
    all = performance.now() - t0,
    L = buffer.getChannelData(0),
    R = buffer.getChannelData(1),
    both = new Float32Array(L.length * 2);
  for (let i = 0; i < L.length; i++) {
    both[i * 2] = L[i];
    both[i * 2 + 1] = R[i];
  }
  const bytes = new Uint8Array(both.buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { text: btoa(text), made, mean: took / steps, worst, load: (all - took) / 1000 / seconds, seen };
}
function wav(both) {
  const b = Buffer.alloc(44 + both.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + both.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 4, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(both.length * 2, 40);
  both.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
}
const db = (v) => (v > 0 ? 20 * Math.log10(v) : -99);
// One octave of it: a band pass of the second order, run over both sides together.
function octave(x, hz) {
  const w = (2 * Math.PI * hz) / RATE,
    a = Math.sin(w) / (2 * 1.414),
    k = 1 / (1 + a),
    c = -2 * Math.cos(w);
  let sum = 0,
    x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (const v of x) {
    const y = k * (a * v - a * x2 - c * y1 - (1 - a) * y2);
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = y;
    sum += y * y;
  }
  return db(Math.sqrt(sum / x.length));
}
mkdirSync(OUT, { recursive: true });
let bad = 0;
for (const [name, scene] of Object.entries(SCENES)) {
  if (only && !only.split(',').includes(name)) continue;
  from = scene.from ?? 'counties';
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  page.on('pageerror', (e) => console.error(name, e.message));
  await page.addInitScript(() => {
    const real = requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => (window.halted ? 0 : real(f));
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/${scene.at}`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0 && ride.cars, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  const r = await page.evaluate(make, { scene, rate: RATE, seconds: scene.face ? 30 : SECONDS }),
    raw = Buffer.from(r.text, 'base64'),
    both = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  await page.close();
  writeFileSync(join(OUT, `${name}.wav`), wav(both));
  const mono = Float32Array.from({ length: both.length / 2 }, (_, i) => (both[i * 2] + both[i * 2 + 1]) / 2);
  let peak = 0,
    sum = 0,
    jump = 0;
  for (let i = 0; i < both.length; i++) {
    peak = Math.max(peak, Math.abs(both[i]));
    sum += both[i] ** 2;
    if (i > 1) jump = Math.max(jump, Math.abs(both[i] - both[i - 2]));
  }
  // How loud each second is, and the quickest rise from one tenth of a second to the next.
  const parts = (n) =>
      Array.from({ length: Math.floor(mono.length / n) }, (_, i) => {
        let q = 0;
        for (let j = i * n; j < i * n + n; j++) q += mono[j] ** 2;
        return db(Math.sqrt(q / n));
      }),
    seconds = parts(RATE);
  console.log(`\n${name}: ${scene.what}`);
  console.log(
    `  loud ${db(Math.sqrt(sum / both.length)).toFixed(1)} dB, peak ${db(peak).toFixed(1)} dB, largest step between two samples ${jump.toFixed(3)}`,
  );
  console.log(`  each second: ${seconds.map((v) => v.toFixed(0)).join(' ')}`);
  console.log(
    `  octaves: ${[63, 125, 250, 500, 1000, 2000, 4000, 8000].map((hz) => `${hz} ${octave(mono, hz).toFixed(0)}`).join(', ')}`,
  );
  console.log(
    `  made in ${r.made.toFixed(0)} ms, ${r.mean.toFixed(3)} ms a frame (at most ${r.worst.toFixed(1)}), audio thread ${(r.load * 100).toFixed(1)} % of a core`,
  );
  if (process.argv.includes('--seen'))
    for (const s of r.seen)
      console.log(
        '  ' + JSON.stringify(s, (k, v) => (k === 'perches' ? undefined : typeof v === 'number' ? +v.toFixed(3) : v)),
      );
  if (peak > 0.7 || Math.max(...seconds) > -14) {
    bad++;
    console.log('  TOO LOUD');
  }
}
await browser.close();
server.close();
process.exitCode = bad ? 1 : 0;
