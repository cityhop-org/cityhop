import './fake-canvas.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { plan, draw, pools, PLACE } = await import('../../web/src/places/index.js');
const { lots } = await import('../../web/src/places/lots.js');
const { Kit } = await import('../../web/src/buildings/kit.js');

const rect = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const L = [
  [60, 60],
  [100, 60],
  [100, 78],
  [80, 78],
  [80, 100],
  [60, 100],
];
const seg = (x, y, x1, y1, w) => ({ x, y, dx: x1 - x, dy: y1 - y, l2: (x1 - x) ** 2 + (y1 - y) ** 2, w });
function town(entries, outlines, more = {}) {
  return {
    entries,
    outlines,
    streets: [seg(0, 20, 500, 20, 13)],
    lanes: [],
    aisles: [],
    drives: [],
    lawns: [],
    ground: (x, y) => 300 + x * 0.02,
    solid: () => false,
    blocked: () => false,
    ...more,
  };
}
const entry = (type, name = 'Test Place', height = 60, ...rest) => [
  height,
  PLACE,
  0x888888,
  [],
  type,
  name,
  [],
  ...rest,
];
const TYPES = [
  'canopy',
  'roof',
  'store',
  'fast_food',
  'bank',
  'market',
  'church',
  'worship',
  'parking',
  'school',
  'fire_station',
  'hotel',
  'flats',
  'tower',
];

for (const type of TYPES)
  test(`${type} draws, near and far, on simple and bent outlines`, () => {
    for (const P of [rect(60, 60, 32, 16), rect(60, 60, 14, 9), rect(60, 60, 90, 60), L])
      for (const e of [entry(type), entry(type, '', 300), entry(type, 'Test Place', 45, 1)]) {
        const S = plan(P, e, 0, town([e], [P]));
        assert.ok(S && Number.isFinite(S.cx + S.cy + S.reach));
        for (const near of [false, true]) {
          const k = new Kit(64);
          draw(k, S, near);
          assert.ok(k.m > 0, 'nothing drawn');
          for (let i = 0; i < k.n * 3; i++) if (!Number.isFinite(k.pos[i])) assert.fail('a corner is not a number');
        }
        for (const g of S.signs) assert.ok(Number.isFinite(g.s + g.w + g.h + g.z + g.W.x) && g.w > 0, 'bad sign');
      }
  });

test('an unknown type is left to the caller', () => assert.equal(plan(L, entry('castle'), 0, town([], [])), null));

test('a petrol station has pumps, paving, light and a sign without a price', () => {
  const P = rect(60, 60, 32, 12),
    e = entry('canopy', 'Test Fuel', 50),
    tile = town([e], [P]),
    S = plan(P, e, 0, tile);
  assert.ok(S.islands.length >= 2 && S.booth, 'no store on the map, so there should be a booth');
  assert.equal(tile.drives.length, 1);
  assert.ok(S.board && S.board.y !== undefined);
  assert.ok(S.signs.some((g) => g.name === 'Test Fuel'));
  assert.ok(!S.signs.some((g) => /\d/.test(g.name)));
  assert.ok(pools([S], tile.ground).attributes.position.count > 0);
  const store = entry('store', 'Test Fuel', 45),
    Q = rect(65, 85, 18, 10);
  assert.ok(!plan(P, e, 0, town([e, store], [P, Q])).booth);
});

test('parking aisles are paved up to walls and streets, not through them', () => {
  const at = [],
    aisle = [
      [50, 60],
      [110, 60],
    ],
    s = seg(50, 60, 110, 60, 4.5),
    wall = 66;
  const tile = town([], [], { lanes: [s], aisles: [s], solid: (x, y) => y > wall });
  const lines = lots(
    [aisle],
    tile,
    (x, y) => at.push([x, y]),
    () => {},
  );
  assert.ok(at.length > 100);
  assert.ok(Math.max(...at.map((p) => p[1])) <= wall + 0.5 && Math.min(...at.map((p) => p[1])) >= 51);
  assert.ok(lines.attributes.position.count > 0);
  assert.equal(
    lots(
      [],
      town([], []),
      () => assert.fail('nothing to pave'),
      () => {},
    ),
    null,
  );
});
