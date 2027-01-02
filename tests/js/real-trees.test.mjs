// Trees from laser scans: where their trunks stand, that they take the place of the estimated ones and only there, and across a county line.
import './fake-canvas.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { listed } from '../../web/src/square.ts';
import { looked, stood, trunk } from '../../web/src/real-trees.ts';
import { grow } from '../../web/src/buildings/trees.ts';
import { merge } from '../../web/src/seam.ts';
import { plans, heights, shape, un } from '../../web/src/tile-shape.ts';
import { offWays, pieces } from '../../web/src/planting.ts';

const ALL = [[0, 0, 512, 512]];
// A tree every 12 m, over streets and roofs too.
function wood() {
  const trees = [];
  for (let x = 6; x < 512; x += 12) for (let y = 6; y < 512; y += 12) trees.push(x + 0.5, y + 0.5, 18, 8);
  return { boxes: ALL, trees };
}
const real = () => JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/houses.json.gz', import.meta.url))));
const spots = (shape) =>
  shape.trees.flatMap((s) => Array.from({ length: s.n }, (_, i) => [s.xy[i * 2], s.xy[i * 2 + 1]]));

test('a square of the pack becomes one tree after another, each in the middle of its square metre', () => {
  assert.deepEqual(
    listed([
      [3, 0, 10],
      [5, 9, 1],
      [20, 8, 4],
      [7, 6, 3],
    ]),
    [3.5, 5.5, 20, 7, 3.5, 9.5, 8, 6, 13.5, 1.5, 4, 3],
  );
  assert.deepEqual(listed([[], [], [], []]), []);
});
test('a trunk goes to the closest free spot below its crown, or the tree is left out', () => {
  assert.deepEqual(
    trunk(5, 5, 6, () => true),
    { x: 5, y: 5 },
  );
  const moved = trunk(5, 5, 10, (x) => x > 7);
  assert.ok(moved.x > 7 && moved.x < 8 && Math.abs(moved.y - 5) < 1);
  assert.equal(
    trunk(5, 5, 6, (x) => x > 11),
    null,
  );
});
test('no trunk stands on a street, a path or a driveway, or in a building, and nearly all find a place', () => {
  const o = { ...real(), t: [], scan: wood() },
    made = shape(o),
    { ctx } = plans({ H: heights(o) }, o);
  // Driveways are laid by the plans of the houses.
  const full = plans({ H: heights(o) }, o);
  o.b.forEach((_, n) => full.plan(n));
  const off = offWays({ ...full.ctx, paths: pieces(o.r.filter((r) => r[2] === 1).map((r) => [un(r[3]), r[0] / 10])) }),
    all = spots(made);
  assert.ok(full.ctx.drives.length > 10, 'there are driveways');
  assert.ok(all.length > (wood().trees.length / 4) * 0.85, `${all.length} trees`);
  for (const [x, y] of all) {
    assert.ok(off(x, y, 0.5), `${x}, ${y} is on a way`);
    assert.ok(!ctx.solid(x, y), `${x}, ${y} is in a building`);
  }
});
test('where the scan looked there are no guessed trees, also no pines or flowering ones, and the rest stays', () => {
  const before = shape(real()),
    after = shape({ ...real(), t: [], scan: { boxes: ALL, trees: [] } }),
    count = (d, k) => (d.planted[k]?.length ?? 0) / 6;
  assert.ok(count(before, 'bloom') + count(before, 'pine') > 0);
  assert.equal(count(after, 'bloom') + count(after, 'pine') + spots(after).length, 0);
  assert.ok(count(after, 'streetlight') > 10);
  assert.deepEqual(after.planted.streetlight, before.planted.streetlight);
});
test('without a scan everything is as it was', () => {
  assert.deepEqual(shape({ ...real(), scan: undefined }).trees, shape(real()).trees);
});
test('real trees are as tall and as wide as measured, and the slender ones are drawn as pines', () => {
  const [oak, pine] = grow(
    [],
    () => 5,
    () => false,
    [10, 10, 12, 12, 30, 30, 30, 8],
  );
  assert.equal(oak.kind, 'crown');
  assert.equal(pine.kind, 'slender');
  assert.equal(Math.round(oak.mat[5]), 12);
  assert.equal(Math.round(pine.mat[5]), 30);
  const radius = Math.hypot(pine.mat[0], pine.mat[2]);
  assert.ok(Math.abs(radius - 4) < 0.1);
});
test('rows of the whole metres in the file do not show', () => {
  const at = stood(wood(), () => true),
    xs = new Set();
  for (let i = 0; i < at.length; i += 4) xs.add(at[i].toFixed(2));
  assert.ok(xs.size > 90);
});
test('over a county line: real trees wherever a scan looked, once, and estimates elsewhere', () => {
  const flat = (more) => ({ base: 0, h: Array(1089).fill(0), b: [], r: [], names: [], p: [], t: [], ...more }),
    half = (x) => [
      [
        [x, -1e4],
        [x + 1e4, -1e4],
        [x + 1e4, 1e4],
        [x, 1e4],
      ],
    ],
    here = { s: 1, x: 0, y: 0 },
    // The county next door counts 100 m further east, so its squares reach into this one from there.
    there = { s: 1, x: 100, y: 0 },
    guessed = [10, 10, 40, 10, 100, 10, 200, 10], // x = 21, 81, 201, 401
    west = (o) => ({ by: here, border: half(-1e4 + 300), parts: [{ i: 0, j: 0, o }] }),
    east = (o) => ({ by: there, border: half(300), parts: [{ i: 0, j: 0, o }] });
  const a = merge(0, 0, [
    west(flat({ t: guessed })),
    east(flat({ scan: { boxes: ALL, trees: [50.5, 20.5, 20, 8, 450.5, 20.5, 20, 8] } })),
  ]);
  assert.deepEqual(a.scan.trees, [150.5, 20.5, 20, 8], 'the one beyond this square is in the next');
  assert.deepEqual(a.t, [10, 10, 40, 10], 'guesses only where nobody looked');
  const both = merge(0, 0, [
    west(flat({ scan: { boxes: ALL, trees: [150.5, 20.5, 20, 8] } })),
    east(flat({ scan: { boxes: ALL, trees: [50.5, 20.5, 20, 8] } })),
  ]);
  assert.deepEqual(both.scan.trees, [150.5, 20.5, 20, 8], 'two scans of one tree are one tree');
  const years = (one, two) =>
    merge(0, 0, [
      west(flat({ scan: { boxes: ALL, trees: [], flown: one } })),
      east(flat({ scan: { boxes: ALL, trees: [], flown: two } })),
    ]).scan.flown;
  assert.equal(years('2019', '2019'), '2019');
  assert.equal(years('2019', '2014'), undefined, 'nobody can say which of the two a tree is from');
  assert.ok(looked(both.scan, 400, 400) && !looked(a.scan, 50, 50) && !looked(undefined, 1, 1));
});
