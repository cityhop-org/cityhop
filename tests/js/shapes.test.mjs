import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { shape, hgt, plans, buffers, pack, unpack } from '../../web/src/tile-shape.ts';
import { build } from '../../web/src/tile-mesh.ts';
import { desk } from '../../web/src/shapes.ts';
import { measured } from '../../web/src/square.ts';
import { solids } from '../../web/src/walls.ts';
import { buildings } from '../../web/src/homes.ts';
import { edges } from '../../web/src/hover.ts';
import * as T from '../../web/vendor/three.module.min.js';
const sample = (name) => JSON.parse(gunzipSync(readFileSync(new URL(`../fixtures/${name}.json.gz`, import.meta.url)))),
  plain = (x) => JSON.parse(JSON.stringify(x, (k, v) => (ArrayBuffer.isView(v) ? [...v] : v)));
const shown = (g) => {
  const out = [];
  g.traverse((o) => {
    if (!o.geometry) return;
    const a = o.geometry.attributes;
    out.push([
      o.type,
      o.renderOrder,
      o.count ?? 0,
      ...Object.keys(a).map((k) => k + ':' + a[k].count + ':' + a[k].array.reduce((s, v) => s + v, 0).toFixed(2)),
      o.geometry.index?.count,
    ]);
  });
  return out;
};
for (const name of ['houses', 'town-houses', 'blocks'])
  test(`${name}: what comes back from a worker builds the same square`, () => {
    const o = sample(name),
      d = shape(o),
      moved = structuredClone(d, { transfer: [...buffers(d)] });
    assert.equal(d.H.length, 0, 'handed over, not copied');
    const here = { i: 0, j: 0 },
      there = { i: 0, j: 0 };
    assert.deepEqual(shown(build(there, o, new T.Texture(), moved)), shown(build(here, o, new T.Texture())));
    assert.deepEqual(plain(there.items.map(({ mesh, ...q }) => q)), plain(here.items.map(({ mesh, ...q }) => q)));
    for (const k of ['walks', 'lines', 'roads', 'doors', 'places', 'outlines'])
      assert.deepEqual(plain(there[k]), plain(here[k]), k);
  });
test('a building planned alone is the one planned with all the others', () => {
  for (const name of ['houses', 'town-houses', 'blocks']) {
    const o = sample(name),
      t = { H: shape(o).H },
      all = plans(t, o),
      list = o.b.map((_, n) => all.plan(n));
    for (let n = o.b.length - 1; n >= 0; n -= 7)
      assert.deepEqual(plain(plans(t, o).plan(n)?.spec ?? null), plain(list[n]?.spec ?? null), `${name} ${n}`);
  }
});
test('a geometry survives the trip', () => {
  const g = new T.BoxGeometry(1, 2, 3);
  g.computeBoundingSphere();
  const b = unpack(structuredClone(pack(g)));
  assert.deepEqual([...b.attributes.position.array], [...g.attributes.position.array]);
  assert.equal(b.index.count, 36);
  assert.equal(b.boundingSphere.radius, g.boundingSphere.radius);
  assert.equal(pack(null), null);
});
const o = { base: 0, h: [], b: [], w: '', r: [], names: [], t: [], p: [1], v: [2], homes: {} },
  fake = () => {
    const w = {
      sent: [],
      postMessage: (m) => w.sent.push(m),
      terminate() {
        w.ended = true;
      },
    };
    return w;
  };
test('the desk sends only what is needed, closest first, two at a time, and gives each answer to who asked', async () => {
  const w = fake(),
    d = desk(() => w),
    answer = (n, v) => w.onmessage({ data: { id: w.sent[n].id, d: v } });
  assert.equal(await d.shape(o, null, () => 0, false), null, 'not ready, and not worth the wait');
  const got = [900, 300, 100, 500].map((far) => d.shape({ ...o, base: far }, null, () => far));
  assert.equal(w.sent.length, 0);
  w.onmessage({ data: { ready: true } });
  assert.ok(d.ready);
  assert.deepEqual(
    w.sent.map((m) => m.o.base),
    [100],
    'one at a time while the game helps',
  );
  d.alone();
  assert.deepEqual(
    w.sent.map((m) => m.o.base),
    [100, 300],
  );
  assert.ok(!('p' in w.sent[0].o) && !('homes' in w.sent[0].o));
  const close = d.shape({ ...o, base: 5 }, null, () => 5, false);
  answer(1, 'b');
  assert.equal(w.sent[2].o.base, 5, 'a close one goes before those that waited longer');
  answer(0, 'a');
  answer(2, 'c');
  assert.deepEqual([await got[2], await got[1], await close], ['a', 'b', 'c']);
  assert.deepEqual(
    w.sent.slice(3).map((m) => m.o.base),
    [500, 900],
  );
  answer(3, 1);
  answer(4, 2);
  assert.deepEqual([await got[3], await got[0]], [1, 2]);
});
test('until the first picture the game takes squares from the line that the picture waits for, and no others', async () => {
  const w = fake(),
    d = desk(() => w);
  w.onmessage({ data: { ready: true } });
  const first = d.shape({ ...o, base: 1 }, null, () => 0, false),
    far = d.shape({ ...o, base: 2 }, null, () => 900),
    second = d.shape({ ...o, base: 3 }, null, () => 100, false);
  assert.equal(d.help(), true);
  assert.equal(await second, null, 'no shape: the game makes it when it builds the square');
  assert.equal(d.help(), false, 'the far one can wait for the worker');
  w.onmessage({ data: { id: w.sent[0].id, d: 'a' } });
  w.onmessage({ data: { id: w.sent[1].id, d: 'b' } });
  assert.deepEqual([await first, await far], ['a', 'b']);
});
test('a worker that fails, is silent or cannot be made leaves the work to the game', async () => {
  const w = fake(),
    d = desk(() => w),
    a = d.shape(o, null);
  w.onerror();
  assert.equal(await a, null);
  assert.ok(w.ended);
  assert.equal(await d.shape(o, null), null);
  const silent = fake(),
    slow = desk(() => silent, 20);
  silent.onmessage({ data: { ready: true } });
  const left = [slow.shape(o, null), slow.shape(o, null), slow.shape(o, null)];
  assert.deepEqual(await Promise.all(left), [null, null, null]);
  const never = desk(fake, 20),
    b = never.shape(o, null);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(await b, null);
  assert.equal(
    await desk(() => {
      throw Error('no workers');
    }).shape(o, null),
    null,
  );
});
// Solana Beach, where lasers measured the roofs: see pipeline/laser.py.
const lasered = () => {
  const file = (n) => readFileSync(new URL(`../fixtures/counties/06073.${n}`, import.meta.url)),
    index = JSON.parse(gunzipSync(file('json.gz'))),
    tops = JSON.parse(gunzipSync(file('roofs.json.gz'))).squares;
  const k = Object.keys(tops)
      .filter((k) => index.squares[k])
      .sort((a, b) => tops[b][0] - tops[a][0])[0],
    [at, size] = index.squares[k];
  return [() => JSON.parse(gunzipSync(file('pack').subarray(at, at + size))), tops[k]];
};
test('measured heights and roof shapes are the same from the worker as without it, and for everything that reads them', async () => {
  const [read, list] = lasered(),
    guessed = read(),
    o = read();
  measured(o, list);
  assert.ok(o.roofs.some(Boolean) && o.b.some((b, n) => b[0] !== guessed.b[n][0]), 'this square has no measured roof');
  // Through the desk, as the game sends it.
  let heard;
  const d = desk(() => ({
    postMessage(m) {
      const q = structuredClone(m),
        got = shape(q.o, q.wet);
      queueMicrotask(() => heard({ data: { id: q.id, d: structuredClone(got, { transfer: [...buffers(got)] }) } }));
    },
    set onmessage(f) {
      heard = f;
    },
    terminate() {},
  }));
  heard({ data: { ready: true } });
  const moved = await d.shape(o, null),
    t = { i: 0, j: 0 },
    u = { i: 0, j: 0 },
    g = { i: 0, j: 0 };
  build(t, o, new T.Texture(), moved);
  assert.deepEqual(shown(t.g), shown(build(u, o, new T.Texture())));
  assert.notDeepEqual(
    shown(t.g),
    shown(build(g, guessed, new T.Texture())),
    'the measured square looks like the guessed one',
  );
  const n = o.b.findIndex((b, n) => b[1] === 1 && o.roofs[n] && Math.abs(b[0] - guessed.b[n][0]) > 10),
    H = o.b[n][0] / 10,
    near = (a, b) => assert.ok(Math.abs(a - b) < 0.2, `${a} is not ${b}`);
  const clicked = buildings(t).find((q) => q.n === n),
    solid = new Set([...solids(t).values()].flat()),
    wall = [...solid].find(
      (b) =>
        b.P.length === clicked.P.length && Math.hypot(b.P[0][0] - clicked.P[0][0], b.P[0][1] - clicked.P[0][1]) < 0.01,
    );
  const ground = clicked.P.map(([x, y]) => hgt(t, x, y));
  near(clicked.top, (Math.min(...ground) + Math.max(...ground)) / 2 + H);
  near(wall.top, clicked.top);
  near(Math.max(...edges(clicked).filter((_, i) => i % 3 === 1)), clicked.top + 0.1);
  const far = t.items.find((q) => q.n === n),
    spec = t.design(n).spec,
    alone = plans(u, o).plan(n).spec;
  assert.ok(far);
  assert.deepEqual(plain(spec), plain(alone));
  near(spec.H ?? H, H);
});
