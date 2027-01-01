import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fly, testRide, verdict, SPEED, HEIGHT, SECONDS } from '../../web/src/testride.ts';
const square = (x, y) => Math.floor(x / 512) + '_' + Math.floor(y / 512),
  map = new Set();
for (let i = -3; i < 4; i++) for (let j = -3; j < 4; j++) map.add(i + '_' + j);
test('straight while the map goes on, and never off it', () => {
  const p = fly({ x: 0, y: 0, a: 0 }, 0.1, () => true);
  assert.equal(p.a, 0);
  assert.equal(Math.round(p.y), SPEED / 10);
  let q = { x: 200, y: 200, a: 0.5 };
  for (let n = 0; n < 60 * 120; n++) {
    q = fly(q, 1 / 60, (k) => map.has(k));
    assert.ok(map.has(square(q.x, q.y)), `left the map after ${n} frames`);
  }
});
test('it waits for the map, flies for its time, tells once and hands over', () => {
  const me = { x: 0, y: 0, a: 0, z: 0 },
    world = { firstMs: 0, idx: { set: map } },
    said = [],
    go = testRide(me, world, (t) => said.push(t));
  assert.equal(go(0.02, 16), false);
  assert.equal(me.y, 0);
  world.firstMs = 640;
  let n = 0;
  while (go(0.02, n === 5 ? 80 : 16)) n++;
  assert.ok(Math.abs(n - SECONDS * 50) < 3);
  assert.equal(me.z, HEIGHT);
  assert.equal(me.v, 0);
  assert.equal(said.length, 1);
  assert.match(said[0], /^Opened in 0\.6 s\..*worst took 80 ms/);
  assert.equal(go(0.02, 16), false);
});
test('the verdict is a plain sentence', () =>
  assert.equal(verdict(3, 900, 54.4, 296), 'Opened in 0.3 s. 3 of 900 frames were late, the worst took 54 ms.'));
