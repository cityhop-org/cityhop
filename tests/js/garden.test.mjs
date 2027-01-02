import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, planted, row } from '../../web/src/planting.ts';
import { shade, model, KINDS } from '../../web/src/garden.ts';
import { sedan, suv } from '../../web/src/cars.ts';
import { lots } from '../../web/src/places/lots.ts';
import * as office from '../../web/src/places/index.ts';
import { inside } from '../../web/src/buildings/footprint.ts';
const seg = (x, y, dx, dy, w) => ({ x, y, dx, dy, l2: dx * dx + dy * dy, w }),
  box = (x, y, l, d) => [
    [x, y],
    [x + l, y],
    [x + l, y + d],
    [x, y + d],
  ];
function town() {
  const aisles = [seg(100, 60, 120, 0, 5)],
    P = box(100, 110, 50, 20),
    outlines = [P, box(300, 300, 12, 10)],
    c = {
      entries: outlines.map(() => [41, 4]),
      outlines,
      streets: [seg(0, 20, 500, 0, 9)],
      lanes: [seg(90, 95, 90, 0, 5), ...aisles],
      aisles,
      drives: [],
      lawns: [],
      paths: [seg(160, 0, 0, 200, 1.8)],
      ground: () => 5,
      solid: (x, y, me) => outlines.some((Q, n) => n !== me && inside(Q, x, y)),
      blocked: () => false,
    };
  lots(
    [
      [
        [100, 60],
        [220, 60],
      ],
    ],
    c,
    () => {},
    () => {},
  );
  const specs = [
    office.plan(P, [41, 4, 0x555555, [], 'brick_office', '', []], 0, c),
    { x: 306, y: 305, u: [1, 0], reach: 8, F: [{}, {}] },
    ...Array.from({ length: 12 }, (_, i) => ({ x: 300 + i * 14, y: 440, u: [1, 0], reach: 6, F: [{}] })),
    { x: 400, y: 400, u: [1, 0], reach: 15, F: 6, homes: [] },
  ];
  return { c, specs };
}
const all = (p) => Object.entries(p).flatMap(([k, l]) => l.map((q) => [k, ...q]));
test('the same place always gets the same plants and cars', () => {
  const a = town(),
    b = town();
  assert.deepEqual(plan(a.c, a.specs), plan(b.c, b.specs));
  assert.ok(plan(a.c, a.specs).hedge.length > 8);
  assert.ok(plan(a.c, a.specs).pine.length > 0);
});
test('nothing stands on a road, a path, a driveway, in a building or in front of a door', () => {
  const { c, specs } = town();
  c.drives.push([
    [
      [306, 290],
      [306, 300],
    ],
    3,
  ]);
  const ways = [...c.streets, ...c.lanes.filter((l) => !c.aisles.includes(l)), ...c.paths],
    S = specs[0];
  for (const [k, x, y] of all(plan(c, specs))) {
    for (const s of ways) {
      const f = Math.max(0, Math.min(1, ((x - s.x) * s.dx + (y - s.y) * s.dy) / s.l2)),
        d = Math.hypot(x - s.x - s.dx * f, y - s.y - s.dy * f);
      assert.ok(d > s.w / 2, `${k} on a way`);
    }
    assert.ok(!c.solid(x, y), k + ' in a building');
    assert.ok(!inside(row(specs.at(-1)), x, y), k + ' in a townhouse');
    if (k === 'hedge')
      for (const p of S.porches) {
        const a = (x - S.N.cx) * S.N.ux + (y - S.N.cy) * S.N.uy,
          b = (y - S.N.cy) * S.N.ux - (x - S.N.cx) * S.N.uy;
        assert.ok(b > 0 || Math.abs(a - p.x) > p.w, 'a hedge before a porch');
      }
  }
});
test('cars stand in the marked bays only, two never share one, and rows end in an island', () => {
  const { c, specs } = town(),
    p = plan(c, specs),
    cars = [...p.sedan, ...p.suv];
  assert.ok(c.stalls.length > 60);
  assert.ok(cars.length > c.stalls.length * 0.25 && cars.length < c.stalls.length * 0.6);
  assert.equal(p.island.length, 4);
  for (const q of cars) assert.ok(c.stalls.some((s) => s[0] === q[0] && s[1] === q[1]));
  const t = [...cars, ...p.island];
  t.forEach((a, i) => t.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 2.5)));
});
test('a dense city gets parked cars and no gardens, and only the South gets tall pines', () => {
  const { c, specs } = town(),
    p = plan(c, specs, { city: true });
  assert.ok(p.sedan.length);
  assert.equal(p.hedge.length + p.pine.length + p.island.length + p.bloom.length, 0);
  assert.equal(plan(c, specs, { south: false }).pine.length, 0);
});
test('where a laser scan looked no tree is made up, and hedges, islands and cars stay', () => {
  const { c, specs } = town(),
    before = plan(c, specs),
    after = plan(c, specs, { scan: { boxes: [[0, 0, 512, 512]], trees: [] } }),
    part = plan(c, specs, { scan: { boxes: [[0, 0, 330, 512]], trees: [] } });
  assert.ok(before.pine.length + before.bloom.length > 3);
  assert.equal(after.pine.length + after.bloom.length, 0);
  for (const k of ['bed', 'hedge', 'island', 'sedan', 'suv', 'lamp']) assert.deepEqual(after[k], before[k], k);
  assert.ok(before.hedge.length > 8);
  assert.deepEqual(
    part.pine,
    before.pine.filter(([x]) => x >= 330),
  );
});
test('the shade lies outside the wall and fades to nothing', () => {
  for (const P of [box(0, 0, 10, 8), box(0, 0, 10, 8).reverse()]) {
    const { p, c } = shade([P, null], () => 3);
    for (let i = 0; i < p.length / 3; i++) {
      const x = p[i * 3],
        y = -p[i * 3 + 2];
      assert.ok(!inside(P, x, y) || x % 10 === 0 || y % 8 === 0);
      assert.equal(c[i * 4 + 3] > 0, x >= 0 && x <= 10 && y >= 0 && y <= 8);
    }
  }
});
test('every model is small and stands on the ground', () => {
  for (const k of ['bed', 'hedge', 'shrub', 'island', 'lamp', 'sedan', 'suv']) {
    const g = model(k, { sedan, suv }),
      n = (g.index?.count || g.attributes.position.count) / 3;
    assert.ok(n < 700, `${k} ${n}`);
    assert.ok(KINDS[k][1] > 0);
  }
});
test('between threads it travels as six numbers each, with the ground under it', () => {
  const { c, specs } = town(),
    q = planted(c, specs, [
      [
        [
          [160, 0],
          [160, 200],
        ],
        1.8,
      ],
    ]);
  assert.ok(q.hedge instanceof Float32Array);
  assert.equal(q.hedge.length % 6, 0);
  assert.equal(q.hedge[2], 5);
});
test('street lights stand beside streets, stop signs on the small street before the wider one, both right of the traffic', () => {
  const { c } = town(),
    small = [
      [
        [250, 100],
        [250, 20],
      ],
      8,
    ],
    wide = [
      [
        [0, 20],
        [500, 20],
      ],
      12,
    ],
    w = [...c.streets, seg(250, 100, 0, -80, 8)],
    p = plan({ ...c, streets: w, roads: [small, wide] }, []);
  assert.ok(p.streetlight.length >= 8);
  for (const [x, y] of [...p.streetlight, ...p.stopsign]) {
    assert.ok(Math.abs(y - 20) > 4.5, 'on the wide street');
    assert.ok(Math.abs(x - 250) > 4 || y > 100 || y < 20, 'on the small street');
  }
  assert.equal(p.stopsign.length, 1);
  const [x, y, turn] = p.stopsign[0];
  assert.ok(x < 250 && y > 26 && y < 32, `${x} ${y}`);
  assert.ok(Math.abs(Math.abs(turn) - Math.PI) < 0.01, 'it faces who drives south');
  assert.equal(
    plan({ ...c, roads: [small, [wide[0], 8]] }, []).stopsign.length,
    0,
    'equal streets: nobody knows who stops',
  );
  assert.equal(plan({ ...c, roads: [small, wide] }, [], { city: true }).streetlight.length, 0);
});
test('houses get pines behind and flowering trees in front, at real places', () => {
  const { c, specs } = town(),
    p = plan(c, specs.slice(2, -1));
  assert.ok(p.pine.length > 3 && p.bloom.length);
  for (const [, x, y] of all(p)) assert.ok(Number.isFinite(x + y));
  assert.ok(p.pine.every((q) => q[1] > 440) && p.bloom.every((q) => q[1] < 440));
});
test('rows of townhouses get no tall pines', () => {
  const { c, specs } = town(),
    homes = specs.slice(2, -1).map((s) => ({ ...s, homes: 4, F: 6 }));
  assert.equal(plan(c, homes).pine.length, 0);
});
