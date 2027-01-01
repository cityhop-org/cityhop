import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { besides, level } from '../../web/src/level.ts';
import { shape } from '../../web/src/tile-shape.ts';
import { paved } from '../../web/src/materials.ts';
const SEA = 2,
  LAKE = 0,
  at = (i, j) => j * 33 + i,
  land = (h = 3) => new Float32Array(1089).fill(h),
  ring = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1];
test('a hill in the sea goes, and the shore comes down to it', () => {
  // To the far corner of the last cell with water. Otherwise that water would slope.
  const H = land();
  H[at(5, 10)] = 25; // a ship in the survey
  level(H, [[SEA, ring(0, 0, 200, 512)]]);
  for (let j = 0; j < 33; j++) for (let i = 0; i <= 13; i++) assert.equal(H[at(i, j)], 0);
  assert.equal(H[at(14, 10)], 3, 'land stays');
});
test('an island stays', () => {
  const H = land(8);
  level(H, [[SEA, ring(0, 0, 512, 512), ring(160, 160, 320, 320)]]);
  assert.equal(H[at(15, 15)], 8);
  assert.equal(H[at(4, 4)], 0);
});
test('a lake lies as high as most of it does. A river that runs down stays as it is', () => {
  const H = land(30);
  H[at(10, 10)] = 41;
  H[at(11, 10)] = 22;
  level(H, [[LAKE, ring(100, 100, 300, 300)]]);
  assert.ok(H.every((h) => h === 30));
  const R = land().map((_, n) => Math.floor(n / 33)),
    was = R.slice();
  level(R, [[LAKE, ring(100, 0, 200, 512)]]);
  assert.deepEqual(R, was);
});
test('high ground beside the water rises to its height step by step, a low quay stays', () => {
  const H = land(12);
  level(H, [[SEA, ring(0, 0, 160, 512)]]);
  const row = [...H.slice(at(9, 16), at(18, 16))];
  assert.deepEqual(row, [0, 0, 3, 3.75, 6.75, 9.75, 12, 12, 12]);
  const Q = land(2);
  level(Q, [[SEA, ring(0, 0, 160, 512)]]);
  assert.equal(Q[at(11, 16)], 2);
});
test('two squares agree about the ground on the edge between them', () => {
  // A shore that crosses the edge at a slant, a pond of sea that ends just before the edge, and a river that runs along it on one side only.
  const all = {
    '0_0': [
      [SEA, [0, 0, 512, 0, 512, 203, 0, 131]],
      [SEA, ring(490, 300, 507, 330)],
    ],
    '1_0': [
      [SEA, [0, 0, 512, 0, 512, 290, 0, 203]],
      [SEA, ring(6, 400, 40, 512)],
    ],
    '1_1': [[SEA, ring(6, 0, 40, 100)]],
  };
  const made = {};
  for (const k of ['0_0', '1_0', '0_1', '1_1']) {
    made[k] = land(9);
    level(made[k], all[k] ?? [], besides(all, k));
  }
  for (let n = 0; n < 33; n++) {
    assert.equal(made['0_0'][at(32, n)], made['1_0'][at(0, n)], `east ${n}`);
    assert.equal(made['0_1'][at(32, n)], made['1_1'][at(0, n)], `north-east ${n}`);
    assert.equal(made['0_0'][at(n, 32)], made['0_1'][at(n, 0)], `north ${n}`);
  }
  assert.equal(made['0_0'][at(32, 27)], 0, 'the water on the other side counts');
});
const NYC = new URL('../../public-data/nyc/', import.meta.url),
  read = (name) => JSON.parse(gunzipSync(readFileSync(new URL(`${name}.json.gz`, NYC)))),
  inside = (rings, x, y) => {
    let yes = false;
    for (const r of rings)
      for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2)
        if (r[i + 1] > y !== r[k + 1] > y && x < ((r[k] - r[i]) * (y - r[i + 1])) / (r[k + 1] - r[i + 1]) + r[i])
          yes = !yes;
    return yes;
  };
test('New York: rivers are flat and no squares come apart', { skip: !existsSync(NYC) }, () => {
  paved.value = 1;
  const water = read('water').squares,
    // By the Hudson, both sides of the Manhattan Bridge, where there was a hill of 50 m, and the Harlem River.
    keys = ['-5_0', '-5_1', '-4_0', '-4_1', '2_-5', '3_-5', '2_-4', '3_-4', '3_-3', '10_27', '11_27', '10_28', '11_28'],
    all = new Map(keys.map((k) => [k, shape({ ...read(k), b: [], water: water[k], beside: besides(water, k) }).H]));
  let wet = 0;
  for (const [k, H] of all) {
    for (let j = 1; j < 32; j++)
      for (let i = 1; i < 32; i++) {
        if (!water[k]?.some(([kind, ...rings]) => kind === SEA && inside(rings, i * 16, j * 16))) continue;
        wet++;
        assert.equal(H[at(i, j)], 0, `${k} ${i} ${j}`);
      }
    const [i, j] = k.split('_').map(Number),
      east = all.get(`${i + 1}_${j}`),
      north = all.get(`${i}_${j + 1}`);
    for (let n = 0; n < 33; n++) {
      if (east) assert.equal(east[at(0, n)], H[at(32, n)], `${k} east ${n}`);
      if (north) assert.equal(north[at(n, 0)], H[at(n, 32)], `${k} north ${n}`);
    }
  }
  assert.ok(wet > 1000);
  paved.value = 0;
});
