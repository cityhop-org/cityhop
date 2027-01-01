import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.ts';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { measured, printOf, recolour } from '../../web/src/square.ts';
import { plan, scanned } from '../../web/src/buildings/house.ts';
test('measured heights go into the buildings, and not sure keeps the estimate', () => {
  const o = {
    b: [
      [56, 1],
      [56, 1],
      [90, 0],
    ],
  };
  measured(o, [3, [31, 0, 120], [392, 0, 1]]);
  assert.deepEqual(
    o.b.map((b) => b[0]),
    [31, 56, 120],
  );
  assert.deepEqual(o.roofs, [392, 0, 1]);
});
test('a list for another version of the map, or none, changes nothing', () => {
  for (const list of [undefined, [2, [1, 1], [0, 0]]]) {
    const o = { b: [[56, 1]] };
    measured(o, list);
    assert.equal(o.b[0][0], 56);
    assert.equal(o.roofs, undefined);
  }
});
test('the roof numbers mean what laser.py says', () => {
  assert.equal(scanned(0), null);
  assert.deepEqual(scanned(24 * 16 + 8 + 4), { rise: 2.4, hip: true, ridge: Math.PI / 2 });
  assert.equal(scanned(24 * 16).hip, false);
  assert.equal(scanned(1).ridge, null);
});
const P = [
    [0, 0],
    [20, 0],
    [20, 12],
    [0, 12],
  ],
  tile = (roof) => ({
    ground: () => 0,
    streets: [{ x: -50, y: -8, dx: 120, dy: 0, l2: 14400, w: 8 }],
    lanes: [],
    drives: [],
    lawns: [],
    solid: () => false,
    blocked: () => false,
    roofs: roof && [roof],
  });
test('a house gets the ridge that was measured, whichever side the street is on', () => {
  const along = plan(P, [30, 1, 0x777777], 0, tile(24 * 16)).R[0],
    away = plan(P, [30, 1, 0x777777], 0, tile(24 * 16 + 4)).R[0];
  assert.equal(along.along, 'x');
  assert.ok(Math.abs(along.rise - 2.4) < 0.01);
  assert.deepEqual(along.ends, ['gable', 'gable']);
  assert.equal(away.along, 'y');
  assert.ok(Math.abs(away.rise - 2.4) < 0.01);
  assert.deepEqual(plan(P, [30, 1, 0x777777], 0, tile(24 * 16 + 8)).R[0].ends, ['hip', 'hip']);
  assert.ok(plan(P, [30, 1, 0x777777], 0, tile(1)).R[0].rise < 0.5, 'flat stays nearly flat');
  assert.ok(plan(P, [56, 1, 0x777777], 0, tile(0)).R[0].rise > 1, 'no measurement: as before');
});
test('laser heights are map files too', async () => {
  const key = 'roofs/06073/0123456789.roofs.json.gz',
    env = { MAPS: { get: async (k) => (k === key ? { body: 'x' } : null) } };
  assert.equal((await worker.fetch(new Request('https://x.test/us/' + key), env)).status, 200);
});
// A county is built again and its buildings come in another order: the old heights and colours would be those of the neighbours.
test('heights and colours for another order of the buildings are left out', () => {
  const A = [56, 1, 7, [10, 20, 30, 0, 0, 40]],
    B = [56, 0, 7, [200, 20, 30, 0, 0, 40]],
    made = printOf([A, B]),
    run = (b, print) => {
      const o = { b: b.map((q) => [...q]) };
      measured(o, [2, [31, 90], [0, 1], print]);
      recolour(o.b, new Uint8Array([255, 0, 0, 0, 255, 0]), print);
      return o;
    };
  const good = run([A, B], made);
  assert.deepEqual(
    good.b.map((b) => [b[0], b[2]]),
    [
      [31, 0xff0000],
      [90, 0x00ff00],
    ],
  );
  assert.ok(good.roofs);
  const other = run([B, A], made);
  assert.deepEqual(other.b, [B, A]);
  assert.equal(other.roofs, undefined);
  assert.equal(run([B, A]).b[0][0], 31, 'a file without a fingerprint still goes by the number');
});
test('the page and the builder make the same fingerprint', () => {
  const file = (n) => readFileSync(new URL('../fixtures/counties/06073.' + n, import.meta.url)),
    json = (b) => JSON.parse(gunzipSync(b)),
    ix = json(file('json.gz')).squares,
    pack = file('pack'),
    tops = json(file('roofs.json.gz')).squares;
  let n = 0;
  for (const [k, [count, , , print]] of Object.entries(tops)) {
    const [at, size] = ix[k],
      b = json(pack.subarray(at, at + size)).b;
    assert.equal(b.length, count);
    assert.equal(printOf(b), print, k);
    n += b.some((q) => q[1] === 2);
  }
  assert.ok(n, 'rows of townhouses are among them');
});
