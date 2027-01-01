import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { activity, route, position, pedestrians } from '../../web/src/pedestrians.ts';

test('walks follow bends, skip duplicate points and turn back at endpoints', () => {
  const p = route([
    [0, 0],
    [0, 0],
    [0, 20],
    [30, 20],
  ]);
  assert.equal(position(route([]), 0), null);
  assert.deepEqual(position(p, 15).slice(0, 2), [0, 15]);
  assert.deepEqual(position(p, 45).slice(0, 2), [25, 20]);
  assert.deepEqual(position(p, 55).slice(0, 2), [25, 20]);
  assert.deepEqual(position(p, 100).slice(0, 2), [0, 0]);
});
test('hourly activity wraps at midnight and peaks in daylight', () => {
  assert.equal(activity(24), activity(0));
  for (const h of [8, 12, 15, 18]) assert.ok(activity(h) > activity(2));
});
test('walkers animate, disappear when disabled or high up, and leave with their tile', () => {
  const tiles = new Map([
    [
      '0_0',
      {
        i: 0,
        j: 0,
        H: new Float32Array(1089),
        walks: [
          [
            [0, 0],
            [180, 0],
          ],
        ],
      },
    ],
  ]);
  const me = { x: 90, y: 0, z: 0 },
    sim = pedestrians({ add() {} }, tiles);
  sim.sync(me);
  sim.step(0, me, 12, true);
  assert.equal(sim.mesh.count, 44);
  const x = sim.mesh.instanceMatrix.array[12];
  sim.step(0.1, me, 12, true);
  assert.notEqual(sim.mesh.instanceMatrix.array[12], x);
  sim.step(0, me, 12, false);
  assert.equal(sim.mesh.count, 0);
  sim.step(0, { ...me, z: 400 }, 12, true);
  assert.equal(sim.mesh.count, 0);
  tiles.clear();
  sim.sync(me);
  sim.step(0, me, 12, true);
  assert.equal(sim.mesh.count, 0);
});
