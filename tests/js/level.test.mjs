import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { level } from '../../web/src/level.ts';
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
test('two squares agree about the ground on the edge between them', () => {
  // A shore that crosses the edge at a slant, as the pipeline cuts it: to the same whole metre on both sides.
  const A = land(),
    B = land();
  level(A, [[SEA, [0, 0, 512, 0, 512, 203, 0, 131]]]);
  level(B, [[SEA, [0, 0, 512, 0, 512, 290, 0, 203]]]);
  for (let j = 0; j < 33; j++) assert.equal(A[at(32, j)], B[at(0, j)], `corner ${j}`);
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
    all = new Map(keys.map((k) => [k, shape({ ...read(k), b: [], water: water[k] }).H]));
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
      if (east) assert.ok(Math.abs(east[at(0, n)] - H[at(32, n)]) < 0.3, `${k} east ${n}`);
      if (north) assert.ok(Math.abs(north[at(n, 0)] - H[at(n, 32)]) < 0.3, `${k} north ${n}`);
    }
  }
  assert.ok(wet > 1000);
  paved.value = 0;
});
