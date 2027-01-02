// The sea ends at a bay, and a bay that the map does not count as sea keeps its deep floor: there one sees the sheet of water that goes on to
// the horizon. Both have to be the same water, or a strip with a hard edge lies under the Golden Gate Bridge. Here a made-up county: the sea
// west of the rider, a bay 40 m deep east of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { read } from '../../tools/ts.mjs';
const ROOT = join(import.meta.dirname, '../..'),
  LAND = join(ROOT, 'tests/fixtures/counties/20135'),
  TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.ts': 'text/javascript', '.css': 'text/css' },
  SIZE = 512,
  COLUMN = 1, // the square with the line between the two, and the rider
  ROW = -6,
  EARTH = 6378137;
const index = JSON.parse(gunzipSync(readFileSync(`${LAND}.json.gz`))),
  pack = readFileSync(`${LAND}.pack`),
  box = (x0, x1) => [x0, 0, x1, 0, x1, SIZE, x0, SIZE],
  water = {},
  pieces = [];
let at = 0;
for (const [k, [from, shapes, painted]] of Object.entries(index.squares)) {
  const o = JSON.parse(gunzipSync(pack.subarray(from, from + shapes))),
    i = Number(k.split('_')[0]);
  Object.assign(o, { base: -400, h: o.h.map(() => 0), b: [], t: [], p: [] });
  for (const list of ['w', 'c', 'y', 's', 'v', 'g']) delete o[list];
  const body = gzipSync(JSON.stringify(o));
  pieces.push(body, pack.subarray(from + shapes, from + shapes + painted));
  index.squares[k] = [at, body.length, painted];
  at += body.length + painted;
  if (i === COLUMN)
    water[k] = [
      [2, box(0, SIZE / 2)],
      [0, box(SIZE / 2, SIZE)],
    ];
  else water[k] = [[i < COLUMN ? 2 : 0, box(0, SIZE)]];
}
const made = {
  '/data/us/20135.json.gz': gzipSync(JSON.stringify({ ...index, bytes: at })),
  '/data/us/20135.pack': Buffer.concat(pieces),
  '/data/us/20135.water.json.gz': gzipSync(JSON.stringify({ squares: water })),
};
// Where a spot of this county is in the world, as in pipeline/geo.py.
function world(x, y) {
  const [lat, lon] = index.origin.map((v) => (v * Math.PI) / 180),
    k = Math.cos(lat),
    up = Math.asinh(Math.tan(lat)) + y / k / EARTH;
  return [Math.atan(Math.sinh(up)), lon + x / k / EARTH].map((v) => ((v * 180) / Math.PI).toFixed(6));
}
test('the sea and the bay beside it look the same', async (t) => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file = path.startsWith('/data/') ? '' : join(ROOT, 'web', path === '/' ? 'index.html' : path);
    if (!made[path] && (!existsSync(file) || !statSync(file).isFile())) return res.writeHead(404).end();
    const all = made[path] ?? read(file),
      part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    res
      .writeHead(part ? 206 : 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
      .end(part ? all.subarray(+part[1], +part[2] + 1) : all);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  t.after(async () => {
    await browser.close();
    server.close();
  });
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } }),
    spot = world((COLUMN + 0.5) * SIZE, (ROW + 0.5) * SIZE);
  await page.goto(`http://127.0.0.1:${server.address().port}/?town=20135&spot=${spot.join()},0,60`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  await page.waitForFunction(() => [...ride.tiles.values()].every((q) => q.g) && !ride.stats().missing, null, {
    timeout: 60000,
  });
  await page.waitForTimeout(1500);
  assert.equal(
    await page.evaluate(() => [...ride.tiles.values()].some((q) => Math.min(...q.H) < -30)),
    true,
    'the bay is deep',
  );
  await page.addStyleTag({ content: 'body>:not(canvas){visibility:hidden!important}' });
  const shot = await page.screenshot(process.env.PICTURES ? { path: join(process.env.PICTURES, 'bay.png') } : {}),
    // The average colour left and right of the rider, as far from the middle and as far down.
    [sea, bay] = await page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()),
        g = new OffscreenCanvas(900, 600).getContext('2d');
      g.drawImage(image, 0, 0);
      return [100, 650].map((x) => {
        const { data: d } = g.getImageData(x, 400, 150, 120);
        return [0, 1, 2].map((c) => d.filter((_, i) => i % 4 === c).reduce((a, b) => a + b, 0) / (d.length / 4));
      });
    }, shot.toString('base64')),
    off = Math.max(...sea.map((v, c) => Math.abs(v - bay[c])));
  assert.ok(sea[2] > sea[0] + 20, `this is no water: ${sea.map(Math.round)}`);
  assert.ok(off < 12, `the sea is ${sea.map(Math.round)}, the bay ${bay.map(Math.round)}`);
});
