// What reaches over the edge of a square or of a county, on the real line between Denver and Jefferson County. A made-up bridge over a real
// street: whole from one end to the other, the street below it gone, and one can ride over it. And made-up trees: none on the roof of a building
// that belongs to the next square.
import './../js/fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { CHANNEL } from '../../tools/chrome.mjs';
import { read } from '../../tools/ts.mjs';
const { heights, hgt, un } = await import('../../web/src/tile-shape.ts');
const { inside } = await import('../../web/src/buildings/footprint.ts');
const { back, shiftOf } = await import('../../web/src/shift.ts');
const { sums } = await import('../../web/src/county.ts');
const ROOT = join(import.meta.dirname, '../..'),
  LINES = join(ROOT, 'tests/fixtures/lines'),
  TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.ts': 'text/javascript', '.css': 'text/css' },
  SIZE = 512,
  AT = [39.7585, -105.05],
  made = {}; // files that are made up here, by their address
const json = (file) => JSON.parse(gunzipSync(readFileSync(join(LINES, file)))),
  denver = json('08031.json.gz'),
  jefferson = json('08059.json.gz'),
  pack = readFileSync(join(LINES, '08031.pack')),
  squares = new Map(
    Object.entries(denver.squares).map(([k, [at, n]]) => [k, JSON.parse(gunzipSync(pack.subarray(at, at + n)))]),
  );
const local = ([lat, lon]) => {
  const a = sums([lat, lon]),
    b = sums(denver.origin);
  return [(a.x - b.x) * b.k, (a.y - b.y) * b.k];
};
const [X, Y] = local(AT);
const land = (x, y) => {
  const i = Math.floor(x / SIZE),
    j = Math.floor(y / SIZE),
    o = squares.get(`${i}_${j}`);
  return o ? hgt({ H: heights(o) }, x - i * SIZE, y - j * SIZE) : null;
};
// The bridge: 410 m to the west, over the county line, 12 m high, with a slope of 160 m at either end: a rider takes a
// step of up to 1.2 m, and each piece of a slope is one.
const LONG = 410,
  SLOPE = 160,
  HIGH = 12,
  FROM = X - 60,
  WIDE = 24;
const ends = [land(FROM, Y), land(FROM - LONG, Y) ?? land(X - 250, Y)],
  high = (s) => {
    const top = Math.max(...ends) + HIGH;
    if (s < SLOPE) return ends[0] + ((top - ends[0]) * s) / SLOPE;
    return s > LONG - SLOPE ? ends[1] + ((top - ends[1]) * (LONG - s)) / SLOPE : top;
  };
function bridge() {
  const shift = shiftOf(jefferson.origin, denver.origin),
    files = { '08031': {}, '08059': {} },
    stops = [];
  for (let s = 0; s < LONG; s += s < SLOPE || s >= LONG - SLOPE ? 10 : 90) stops.push(s);
  stops.forEach((s, n) => {
    const e = stops[n + 1] ?? LONG,
      code = s < 215 ? '08031' : '08059', // each county has its side
      to = (x, y) => (code === '08031' ? [x, y] : back(shift, x, y)),
      P = [
        [FROM - s, Y + WIDE / 2],
        [FROM - e, Y + WIDE / 2],
        [FROM - e, Y - WIDE / 2],
        [FROM - s, Y - WIDE / 2],
      ].map(([x, y]) => to(x, y)),
      i = Math.floor(P[0][0] / SIZE),
      j = Math.floor(P[0][1] / SIZE),
      dm = (v) => Math.round(v * 10),
      line = [];
    let a = 0,
      b = 0;
    for (const [x, y] of P) {
      const [u, v] = [dm(x - i * SIZE), dm(y - j * SIZE)];
      line.push(u - a, v - b);
      [a, b] = [u, v];
    }
    const [g, h] = [dm(high(s)), dm(high(e))],
      shape = g === h ? 0 : 6,
      turn = g > h ? 270 : 90; // the way it runs down
    const part = [Math.min(g, h) - 10, Math.min(g, h), Math.max(g, h), shape, turn, 0xbf4e3b, 0x777777, 0, line];
    (files[code][`${i}_${j}`] ??= [[0, 0, 0, [[0]], []]])[0][4].push(part);
  });
  for (const [code, list] of Object.entries(files))
    made[`/data/us/${code}.parts.json.gz`] = gzipSync(JSON.stringify({ source: 'OpenStreetMap', squares: list }));
  return stops.length;
}
// A tree on every square metre of a building that lies over the edge of its square, and a few in the open.
function trees() {
  const spots = new Map(),
    put = (k, x, y) => {
      if (!spots.has(k)) spots.set(k, new Set());
      spots.get(k).add(`${Math.floor(x)} ${Math.floor(y)}`);
    };
  let over = 0;
  for (const [k, o] of squares) {
    const [i, j] = k.split('_').map(Number);
    for (const b of o.b) {
      if (b[1] === 2) continue;
      const P = un(b[3]),
        xs = P.map((p) => p[0]),
        ys = P.map((p) => p[1]);
      for (let x = Math.floor(Math.min(...xs)) + 0.5; x < Math.max(...xs); x++)
        for (let y = Math.floor(Math.min(...ys)) + 0.5; y < Math.max(...ys); y++) {
          const [a, c] = [Math.floor(x / SIZE), Math.floor(y / SIZE)],
            to = `${i + a}_${j + c}`;
          if ((!a && !c) || !squares.has(to) || !inside(P, x, y)) continue;
          put(to, x - a * SIZE, y - c * SIZE);
          over++;
        }
    }
    for (let n = 0; n < 20; n++) put(k, 20 + n * 23, 250);
  }
  const packed = [],
    index = {};
  let at = 0;
  for (const [k, set] of spots) {
    const list = [...set].map((s) => s.split(' ').map(Number)).sort((a, b) => a[0] - b[0]),
      xs = list.map(([x], n) => x - (n ? list[n - 1][0] : 0)),
      body = gzipSync(JSON.stringify([xs, list.map((p) => p[1]), list.map(() => 8), list.map(() => 3)]));
    index[k] = [at, body.length, list.length];
    at += body.length;
    packed.push(body);
  }
  made['/data/us/08031.trees.pack'] = Buffer.concat(packed);
  made['/data/us/08031.trees.json.gz'] = gzipSync(
    JSON.stringify({ source: 'USGS 3DEP', flown: '2020', squares: index }),
  );
  return over;
}
const places = (path) => {
  if (path === '/') return 'web/index.html';
  if (path.startsWith('/data/us/')) return 'tests/fixtures/lines/' + path.slice(9);
  return path.startsWith('/data/') ? 'public-data/' + path.slice(6) : 'web' + path;
};
const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      file = join(ROOT, places(path));
    if (!made[path] && (!existsSync(file) || !statSync(file).isFile())) return res.writeHead(404).end();
    const all = made[path] ?? read(file),
      part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    res
      .writeHead(part ? 206 : 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
      .end(part ? all.subarray(+part[1], +part[2] + 1) : all);
  }),
  browser = await chromium.launch({
    channel: CHANNEL,
    headless: true,
    args:
      process.platform === 'darwin'
        ? ['--use-angle=metal']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
await new Promise((done) => server.listen(0, '127.0.0.1', done));
test.after(async () => {
  await browser.close();
  server.close();
});
async function visit() {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/?town=08031&spot=${AT.join()},270`);
  await page.waitForFunction(() => window.ride?.stats?.().firstMs > 0, null, { timeout: 60000 });
  return page;
}
const settled = (page) =>
  page.waitForFunction(() => [...ride.tiles.values()].every((t) => t.g && !t.stale) && !ride.stats().missing, null, {
    timeout: 60000,
  });
test('a bridge over the county line is whole, without the street below it, and rideable', async () => {
  const pieces = bridge(),
    page = await visit();
  // The county next door comes when one is close to it.
  const here = () => page.evaluate(() => import('/src/deck.ts').then((m) => m.decks.length));
  for (let n = 0; (await here()) < pieces; n++) {
    assert.ok(n < 200, `${await here()} of ${pieces} pieces came`);
    await page.waitForTimeout(200);
  }
  await settled(page);
  const seen = await page.evaluate(
    async ([from, y, long]) => {
      const { decks, road } = await import('/src/deck.ts'),
        { mRoad } = await import('/src/materials.ts'),
        { inside } = await import('/src/buildings/footprint.ts'),
        heights = [],
        bare = [];
      for (let s = 1; s < long; s += 3) {
        const x = from - s,
          t = ride.tiles.get(`${Math.floor(x / 512)}_${Math.floor(y / 512)}`),
          solid = [...ride.tiles.values()].flatMap((q) => q.parts?.alone ?? []).some((w) => inside(w.P, x, y));
        heights.push(road(t, x - t.i * 512, y - t.j * 512));
        if (!solid) bare.push(s);
      }
      let painted = 0;
      for (const t of ride.tiles.values())
        for (const o of t.g.children) {
          if (o.material !== mRoad) continue;
          const p = o.geometry.attributes.position;
          for (let i = 0; i < p.count; i += 3) {
            const x = t.i * 512 + (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3,
              v = t.j * 512 - (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3,
              d = decks.find((q) => inside(q.P, x, v));
            if (!d || d.at(x, v) < p.getY(i) + 1.5) continue;
            painted += Math.abs(
              (p.getX(i + 1) - p.getX(i)) * (p.getZ(i + 2) - p.getZ(i)) -
                (p.getX(i + 2) - p.getX(i)) * (p.getZ(i + 1) - p.getZ(i)),
            );
          }
        }
      return { heights, bare, painted };
    },
    [FROM, Y, LONG],
  );
  assert.deepEqual(seen.bare, [], 'no gap');
  seen.heights.forEach((h, n) => assert.ok(Math.abs(h - high(1 + n * 3)) < 0.3, `${h} m after ${1 + n * 3} m`));
  assert.equal(Math.round(seen.painted), 0, 'the street on the ground is gone');
  const trip = await page.evaluate(
    async ([x, y, to]) => {
      const { setConfig } = await import('/src/config.ts'),
        { me } = ride;
      setConfig({ walls: true, gravity: true });
      Object.assign(me, { x, y, a: -Math.PI / 2, z: 0, vz: 0, held: false });
      let most = 0;
      const end = performance.now() + 50000;
      while (me.x > to && performance.now() < end) {
        Object.assign(me, { v: 20, a: -Math.PI / 2 });
        await new Promise(requestAnimationFrame);
        most = Math.max(most, me.floor);
      }
      return { left: Math.round(me.x - to), most, floor: me.floor, z: me.z };
    },
    [FROM + 15, Y, FROM - LONG - 15],
  );
  assert.ok(trip.left <= 0, `it was not stopped: ${JSON.stringify(trip)}`);
  assert.ok(trip.most > HIGH - 2, `it went over and not under: ${JSON.stringify(trip)}`);
  assert.ok(trip.floor < 1, 'and came down on the other side');
  await page.close();
});
test('no tree stands on a roof that reaches over from the next square', async () => {
  assert.ok(trees() > 20, 'there are such roofs here');
  const page = await visit();
  await settled(page);
  await page.waitForFunction(() => ride.parts !== null, null, { timeout: 60000 });
  const count = () =>
    page.evaluate(async () => {
      const { inside } = await import('/src/buildings/footprint.ts'),
        roofs = [...ride.tiles.values()].flatMap((t) =>
          (t.outlines ?? []).flatMap((P) => (P ? [P.map(([x, y]) => [x + t.i * 512, y + t.j * 512])] : [])),
        );
      let all = 0,
        on = 0;
      for (const t of ride.tiles.values())
        for (const o of t.trees.group.children) {
          const m = o.instanceMatrix.array;
          for (let n = 0; n < o.count; n++) {
            const x = m[n * 16 + 12] + t.i * 512,
              y = t.j * 512 - m[n * 16 + 14];
            all++;
            if (roofs.some((P) => inside(P, x, y))) on++;
          }
        }
      return { all, on };
    });
  const now = await count();
  assert.ok(now.all > 20, 'the others are still there');
  assert.equal(now.on, 0);
  await page.close();
});
