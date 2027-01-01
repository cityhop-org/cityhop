import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { overlap, setBack, withSigns } from '../../web/src/buildings/overlap.ts';
import { shape } from '../../web/src/tile-shape.ts';
import { build } from '../../web/src/tile-mesh.ts';
import { buildings, hit } from '../../web/src/homes.ts';
import { tiles } from '../../web/src/world.ts';
import { paved } from '../../web/src/materials.ts';
import * as T from '../../web/vendor/three.module.min.js';
import { onePlane } from '../one-plane.mjs';
const flat = () => 0,
  box = (x, y, w, d) => [
    [x, y],
    [x + w, y],
    [x + w, y + d],
    [x, y + d],
  ],
  steps = (P) =>
    P.flatMap(([x, y], i) => [x - (P[i - 1]?.[0] ?? 0), y - (P[i - 1]?.[1] ?? 0)].map((v) => Math.round(v * 10))),
  made = (list) => list.map(([height, P, kind = 0, ...rest]) => [height * 10, kind, 0x808080, steps(P), ...rest]),
  of = (list) =>
    overlap(
      made(list),
      list.map((q) => q[1]),
      flat,
    ),
  square = (list, more = {}) => ({
    base: 0,
    h: Array(1089).fill(0),
    b: made(list),
    r: [],
    names: [],
    p: [],
    t: [],
    ...more,
  }),
  // Each building of a square as it is drawn: its own triangles in the far mesh.
  drawn = ({ far, items }) => {
    const position = far.parts.find((p) => p[0] === 'position')[1],
      out = [];
    for (let i = 0; i < items.length; i += 6)
      out.push({ n: items[i], position, index: far.index.subarray(items[i + 4], items[i + 4] + items[i + 5]) });
    return out;
  };
const TOWER = [60, box(20, 20, 20, 20)],
  BASE = [20, box(10, 10, 60, 40)];
test('a building inside another is left out, unless it is taller', () => {
  assert.deepEqual([...of([BASE, [15, TOWER[1]]]).buried], [1]);
  assert.deepEqual([...of([[15, TOWER[1]], BASE]).buried], [0], 'in either order');
  assert.equal(of([BASE, TOWER]).buried.size, 0, 'a tower on its base');
  assert.equal(of([BASE, [15, box(60, 20, 20, 20)]]).buried.size, 0, 'half of it stands outside');
  assert.deepEqual([...of([BASE, BASE, BASE]).buried].sort(), [1, 2], 'one of several copies stays');
  assert.equal(
    of([
      [20, BASE[1], 4, 'church', '', []],
      [15, TOWER[1]],
    ]).buried.size,
    0,
    'a church is not as wide as its outline',
  );
});
test('a building in the courtyard of another can be seen', () => {
  const yard = [...box(0, 0, 60, 60), [0, 0], [20, 20], [20, 40], [40, 40], [40, 20], [20, 20]];
  assert.equal(
    of([
      [20, yard],
      [10, box(25, 25, 10, 10)],
    ]).buried.size,
    0,
  );
  assert.equal(
    of([
      [20, yard],
      [10, box(15, 15, 30, 30)],
    ]).buried.size,
    0,
    'and so can one that covers the courtyard',
  );
});
test('of two walls in one plane the taller building stands back, all of its other sides stay', () => {
  const { outline } = of([BASE, [60, box(20, 10, 20, 20)]]);
  assert.deepEqual([...outline.keys()], [1]);
  assert.deepEqual(outline.get(1), [
    [20, 10.4],
    [40, 10.4],
    [40, 30],
    [20, 30],
  ]);
  assert.equal(of([BASE, [60, box(20, 50, 20, 20)]]).outline.size, 0, 'neighbours back to back share no plane');
  assert.equal(of([BASE, [60, box(70, 10, 20, 20)]]).outline.size, 0, 'nor do neighbours side by side');
});
test('three in one plane stand behind each other', () => {
  const { outline } = of([[60, box(20, 10, 20, 20)], BASE, [90, box(25, 10, 10, 10)]]);
  assert.equal(outline.get(0)[0][1], 10.4);
  assert.equal(outline.get(2)[0][1], 10.8);
});
test('a side that runs on in the same direction gets a step, not a spike', () =>
  assert.deepEqual(
    setBack(
      [
        [0, 0],
        [10, 0],
        [20, 0],
        [20, 9],
        [0, 9],
      ],
      [0, 1],
    ),
    [
      [0, 0],
      [10, 0],
      [10, 1],
      [20, 1],
      [20, 9],
      [0, 9],
    ],
  ));
test('the signs of a shop that is not drawn go to the building around it', () => {
  const sign = [30, 12, 'Corner Shop', 'shop'],
    { signs } = of([BASE, [5, box(20, 10, 20, 20), 3, [sign]], [15, TOWER[1]]]);
  assert.deepEqual([...signs], [[0, [sign]]]);
  assert.equal(
    of([
      [...BASE, 3, [sign]],
      [5, box(20, 10, 20, 20), 3, [sign]],
    ]).signs.size,
    0,
    'not twice',
  );
  assert.deepEqual(withSigns(made([BASE])[0], [sign])[4], [sign]);
  const o = square([BASE, [5, box(20, 10, 20, 20), 3, [sign]]], {
    r: [[100, 0, 0, [0, 0, 5000, 0]]],
    names: ['Main Street'],
  });
  assert.deepEqual(
    shape(o).signs.map((s) => s.name),
    ['Corner Shop'],
  );
});
test('the signs of a tower that stands back hang on the building in front', () => {
  const street = [30, 11, 'Bank', 'bank'],
    back = [30, 29, 'Club', 'bar'],
    { signs } = of([BASE, [60, box(20, 10, 20, 20), 0, [street, back]]]);
  assert.deepEqual(signs.get(0), [street]);
  assert.deepEqual(signs.get(1), [back], 'the one on a side that stays is kept');
});
test('everybody keeps their place in the list, and a click finds what can be seen', () => {
  const o = square([[15, box(20, 10, 20, 20)], BASE, TOWER]),
    t = { i: 0, j: 0 };
  build(t, o, new T.Texture());
  assert.deepEqual(
    t.items.map((i) => i.n),
    [1, 2],
  );
  assert.equal(t.entries.length, 3);
  assert.equal(t.design(0), null);
  assert.deepEqual(
    buildings(t).map((q) => q.seen),
    [false, true, true],
  );
  tiles.set('0_0', t);
  assert.equal(hit([30, 0, 5], [0, 1, 0])?.n, 1);
  tiles.delete('0_0');
});
const NYC = new URL('../../public-data/nyc/', import.meta.url),
  read = (name) => JSON.parse(gunzipSync(readFileSync(new URL(`${name}.json.gz`, NYC))));
test('New York: no two walls in one plane', { skip: !existsSync(NYC) }, () => {
  paved.value = 1;
  for (const k of ['-4_0', '0_2', '-1_-2', '2_2', '-5_-8']) {
    const o = read(k),
      own = new Set(['church', 'worship']),
      list = drawn(shape(o)).filter(({ n }) => !own.has(o.b[n][4]));
    assert.ok(list.length > 50);
    assert.deepEqual(onePlane(list), [], k);
  }
  paved.value = 0;
});
test('the check finds walls in one plane, and only those', () => {
  const wall = (n, x0, x1, y, way = 1) => {
      const p = [x0, 0, y, x1, 0, y, x1, 9, y, x0, 9, y];
      return { n, position: p, index: way > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2] };
    },
    found = (...l) => onePlane(l).length;
  assert.equal(found(wall(0, 0, 10, 0), wall(1, 5, 20, 0.02)), 1);
  assert.equal(found(wall(0, 0, 10, 0), wall(1, 5, 20, 0.3)), 0);
  assert.equal(found(wall(0, 0, 10, 0), wall(1, 10, 20, 0)), 0);
  assert.equal(found(wall(0, 0, 10, 0), wall(1, 5, 20, 0, -1)), 0);
});
