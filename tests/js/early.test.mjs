// The files the page asks for before its code is there: index.html runs here with a made-up browser around it. Each has to be the very one the
// game asks for a moment later, or it is fetched twice.
import './fake-canvas.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { joined, part } from '../../web/src/net.ts';
import { S } from '../../web/src/tile-mesh.ts';
import { START } from '../../web/src/world.ts';
const ROOT = join(import.meta.dirname, '../..'),
  page = readFileSync(join(ROOT, 'web/index.html'), 'utf8'),
  script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('window.early')),
  MARK = '0123456789',
  hints = { 32003: { map: MARK, photo: MARK, water: MARK, squares: [[10, 100]], photos: [[5, 50]] } };
// Runs that script at an address, and returns what it asked for and what window got.
async function opened(search, { off, versions = { 32003: { map: MARK, photo: MARK, water: MARK } }, hash = '' } = {}) {
  const asked = [],
    window = {},
    json = { 'data/first/32.json': hints, 'us/versions/32.json': versions };
  new Function('window', 'location', 'localStorage', 'fetch', script)(
    window,
    { search, hash, hostname: 'cityhop.org' },
    { getItem: () => JSON.stringify({ off }) },
    async (u, how) => {
      asked.push(how ? `${u} ${how.headers.Range}` : u);
      return json[u] ? new Response(JSON.stringify(json[u])) : new Response('', { status: 404 });
    },
  );
  await window.earlyList;
  await new Promise((ok) => setTimeout(ok, 20));
  return { asked, window };
}
test('New York asks for the squares around its start', async () => {
  const { start, tiles } = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'public-data/nyc/index.json.gz')))),
    near = tiles.filter((k) => {
      const [x, y] = k.split('_').map((n, i) => Math.max(n * S - start[i], 0, start[i] - n * S - S));
      return Math.hypot(x, y) < START;
    }),
    squares = (all) => all.filter((u) => /\d_-?\d/.test(u)).sort(),
    { asked } = await opened('');
  assert.deepEqual(squares(asked), near.flatMap((k) => [`data/nyc/${k}.json.gz`, `data/nyc/${k}.webp`]).sort());
  assert.deepEqual(
    squares((await opened('', { off: ['photo'] })).asked),
    near.map((k) => `data/nyc/${k}.json.gz`).sort(),
  );
  for (const q of ['?spot=40.7,-74,0', '?at=1,2,3']) assert.deepEqual(squares((await opened(q)).asked), [], q);
  assert.deepEqual(squares((await opened('', { hash: '#saved=1' })).asked), []);
});
test('a county asks for its lists and first squares at once, each only one time', async () => {
  const { asked } = await opened('?town=32003'),
    pieces = [`us/map/32003/${MARK}.pack?10-109 bytes=10-109`, `us/photo/32003/${MARK}.photo.pack?5-54 bytes=5-54`];
  assert.equal(new Set(asked).size, asked.length, 'nothing twice');
  for (const u of [...pieces, `us/map/32003/${MARK}.json.gz`, `us/water/32003/${MARK}.water.json.gz`])
    assert.ok(asked.includes(u), u);
  const near = (await opened('?town=32003&near=36.1,-115.1')).asked;
  assert.ok(!near.some((u) => u.includes('.pack')), 'another spot has other squares');
  assert.ok(near.includes(`us/map/32003/${MARK}.json.gz`));
  assert.ok(!(await opened('?town=32003', { off: ['photo'] })).asked.some((u) => u.includes('photo')));
});
test('an old hint changes nothing: the lists that are live are asked for too', async () => {
  const { asked, window } = await opened('?town=32003', { versions: { 32003: { map: 'aaaaaaaaaa' } } });
  assert.ok(asked.includes('us/map/32003/aaaaaaaaaa.json.gz'));
  assert.ok(window.early['us/map/32003/aaaaaaaaaa.json.gz']);
});
test('the game takes such a piece only when it holds all it needs', async (t) => {
  const u = `us/map/32003/${MARK}.pack`,
    answer = (from, n) =>
      new Response(
        Uint8Array.from({ length: n }, (_, i) => (from + i) % 256),
        {
          status: 206,
          headers: { 'content-range': `bytes ${from}-${from + n - 1}/9999` },
        },
      );
  let fetched = 0;
  t.mock.method(globalThis, 'fetch', async (_, { headers }) => {
    fetched++;
    const [from, to] = /(\d+)-(\d+)/.exec(headers.Range).slice(1).map(Number);
    return answer(from, to - from + 1);
  });
  t.after(() => delete globalThis.earlyPieces);
  globalThis.earlyPieces = [{ u, at: 10, n: 100, p: Promise.resolve(answer(10, 100)) }];
  const got = await Promise.all([part(u, 10, 20), part(u, 40, 30)]);
  assert.deepEqual([got[0].byteLength, got[1].byteLength, new Uint8Array(got[1])[0]], [20, 30, 40]);
  assert.equal(fetched, 0, 'it was there');
  assert.equal((await part(u, 100, 20)).byteLength, 20);
  assert.equal(fetched, 1, 'this one goes on after its end');
  for (const early of [answer(10, 20), new Response('', { status: 404 })]) {
    globalThis.earlyPieces = [{ u, at: 10, n: 90, p: Promise.resolve(early) }];
    fetched = 0;
    assert.equal((await part(u, 10, 90)).byteLength, 90);
    assert.equal(fetched, 1, 'asked for again');
  }
});
test('what the first picture waits for does not come together with other squares', async (t) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (_, { headers }) => {
    const [from, to] = /(\d+)-(\d+)/.exec(headers.Range).slice(1).map(Number);
    asked.push([from, to]);
    return new Response(new Uint8Array(to - from + 1), { status: 206 });
  });
  const u = `us/map/32005/${MARK}.pack`;
  await Promise.all([part(u, 0, 10), part(u, 10, 10, true), part(u, 20, 10, true), part(u, 30, 10)]);
  assert.deepEqual(asked, [
    [10, 29],
    [0, 39],
  ]);
});
test('the hints join pieces as the game does', () => {
  const py = readFileSync(join(ROOT, 'pipeline/first.py'), 'utf8'),
    number = (name) => +new RegExp(`^${name} = ([\\d_]+)`, 'm').exec(py)[1].replaceAll('_', ''),
    gap = [number('GAP'), number('MOST')];
  assert.deepEqual([number('SIDE'), number('START')], [S, START]);
  for (const [second, pieces] of [
    [10 + gap[0], 1],
    [11 + gap[0], 2],
    [gap[1] - 5, 2],
  ])
    assert.equal(
      joined([
        { at: 0, n: 10 },
        { at: second, n: 10 },
      ]).length,
      pieces,
    );
  assert.equal(
    joined([
      { at: 0, n: gap[1] - 20 },
      { at: gap[1] - 10, n: 10 },
    ]).length,
    1,
  );
  assert.equal(
    joined([
      { at: 0, n: gap[1] - 20 },
      { at: gap[1] - 5, n: 10 },
    ]).length,
    2,
  );
});
