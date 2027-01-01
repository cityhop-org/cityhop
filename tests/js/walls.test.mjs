import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { around, slide, roofUnder, solids, WIDE } from '../../web/src/walls.ts';
import { inside } from '../../web/src/buildings/footprint.ts';
import { fall } from '../../web/src/physics.ts';
const box = (x0, y0, x1, y1, top = 20) => ({
    P: [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    top,
  }),
  house = box(10, -10, 30, 10),
  near = (a, b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02, `${a} is not ${b}`);
test('a wall stops you, also at 2,000 mph', () => {
  near(slide([0, 0], [12, 0], [house], 0), [10 - WIDE, 0]);
  near(slide([0, 0], [400, 0], [house], 0), [10 - WIDE, 0]);
  near(slide([0, 0], [-50, 0], [house], 0), [-50, 0]);
});
test('at an angle you go along it', () => {
  const [x, y] = slide([9, 0], [14, 5], [house], 0);
  assert.ok(Math.abs(x - (10 - WIDE)) < 0.02 && Math.abs(y - 5) < 0.02);
});
test('over the roof, and up a low step, nothing is in the way', () => {
  near(slide([0, 0], [20, 0], [house], 19.5), [20, 0]);
  near(slide([0, 0], [20, 0], [box(10, -10, 30, 10, 0.5)], 0), [20, 0]);
});
test('someone inside can walk out, and then not back in', () => {
  near(slide([20, 0], [0, 0], [house], 0), [0, 0]);
  near(slide([0, 0], [20, 0], [house], 0), [10 - WIDE, 0]);
});
test('no way through, whatever the angle, speed and corner', () => {
  const L = {
      P: [
        [0, 0],
        [20, 0],
        [20, 8],
        [8, 8],
        [8, 20],
        [0, 20],
      ],
      top: 30,
    },
    list = [L, box(24, -5, 40, 30), box(-30, -20, 50, -16)];
  let s = 5;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 400; n++) {
    let p = [22, 12],
      a = r() * 6.283;
    for (let i = 0; i < 60; i++) {
      a += (r() - 0.5) * 0.8;
      const v = [0.1, 2, 15][n % 3];
      p = slide(p, [p[0] + Math.sin(a) * v, p[1] + Math.cos(a) * v], list, 0);
      for (const b of list) assert.ok(!inside(b.P, ...p), `got into a building at ${p}`);
    }
  }
});
test('you land on a roof, stand there, and can hop from it', () => {
  const s = { z: 30, vz: 0 };
  for (let i = 0; i < 300; i++) fall(s, 1 / 60, { kind: 'bunny', pull: 2.5, floor: 12 });
  assert.equal(s.z, 12);
  assert.ok(Math.abs(s.vz) < 1);
  fall(s, 1 / 60, { kind: 'bunny', pull: 2.5, floor: 12, up: true });
  assert.ok(s.z > 12);
  for (let i = 0; i < 300; i++) fall(s, 1 / 60, { kind: 'bunny', pull: 2.5, floor: 0 });
  assert.equal(s.z, 0);
  assert.equal(roofUnder(20, 0, [house], 25), 20);
  assert.equal(roofUnder(20, 0, [house], 5), null, 'a roof above you is not a floor');
  assert.equal(roofUnder(0, 0, [house], 25), null);
});
test('a building is found from the next square, and you can ride under a pump roof', () => {
  const P = [
      [500, 100],
      [530, 100],
      [530, 120],
      [500, 120],
    ],
    tile = (i, entries, outlines) => ({ i, j: 0, H: new Float32Array(1089).fill(5), entries, outlines }),
    tiles = new Map([
      [
        '0_0',
        tile(
          0,
          [
            [100, 0, 0, []],
            [50, 4, 0, [], 'canopy'],
          ],
          [
            P,
            [
              [300, 300],
              [320, 300],
              [320, 320],
              [300, 320],
            ],
          ],
        ),
      ],
      ['1_0', tile(1, [], [])],
    ]);
  const [b, ...more] = around(tiles, 535, 110, 529, 110);
  assert.ok(b && !more.length);
  assert.equal(b.top, 15);
  assert.equal(around(tiles, 310, 310, 311, 310).length, 0);
  assert.equal(solids({ i: 0, j: 0 }), undefined);
});
