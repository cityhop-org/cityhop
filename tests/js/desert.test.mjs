// What makes a desert look like one: gravel and not grass, palms, walls of blocks between the yards, and the lit hotels of a casino city. And
// that none of it reaches the rest of the country.
import './fake-canvas.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { extra, isCasino, isDry, need, regionOf, shapeIn } from '../../web/src/buildings/region.ts';
import { finishOf } from '../../web/src/buildings/finish.ts';
import { grow } from '../../web/src/buildings/trees.ts';
import { plans, heights, shape, un } from '../../web/src/tile-shape.ts';
import { offWays, pieces } from '../../web/src/planting.ts';
import { isSquare } from '../../web/src/formats.ts';
import { K } from '../../web/src/materials.ts';

const VEGAS = '32003',
  real = () => JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/houses.json.gz', import.meta.url))));
const count = (d, k) => (d.planted[k]?.length ?? 0) / 6;

test('a desert goes by its county, not by its state', () => {
  for (const code of ['32003', '04013', '04019', '35013', '48141']) assert.ok(regionOf(code).dry, code);
  for (const code of ['06073', '06037', '04005', '32031', '48113', '13089', null])
    assert.ok(!regionOf(code)?.dry, code);
  assert.ok(isDry(VEGAS) && isCasino(VEGAS) && !isCasino('04013'));
  assert.ok(regionOf(VEGAS).casino && !regionOf('04013').casino);
});
test('only a desert or a casino city loads what they need', async () => {
  await need('06073');
  await need(undefined);
  assert.equal(extra.desert, null);
  await need(VEGAS);
  assert.ok(extra.desert);
});
test('homes get walls around their yards and palms, and no lawns of flowers, hedges or pines', () => {
  const coast = shape(real()),
    desert = shape({ ...real(), county: VEGAS });
  assert.equal(count(coast, 'palm') + count(coast, 'blockwall'), 0, 'nothing of it on the coast');
  assert.ok(count(desert, 'blockwall') > 300 && count(desert, 'palm') > 10);
  assert.equal(count(desert, 'bloom') + count(desert, 'pine') + count(desert, 'hedge'), 0);
  assert.ok(desert.trees.every((t) => t.kind === 'palm' || t.kind === 'oak'));
  shapeIn();
});
test('no wall stands on a street, a path or a drive, or in a house, and neighbours share theirs', () => {
  const o = { ...real(), county: VEGAS },
    walls = shape(o).planted.blockwall,
    { ctx, plan } = plans({ H: heights(o) }, o);
  o.b.forEach((_, n) => plan(n));
  const off = offWays({ ...ctx, paths: pieces(o.r.filter((r) => r[2] === 1).map((r) => [un(r[3]), r[0] / 10])) }),
    at = [];
  for (let i = 0; i < walls.length; i += 6) {
    const [x, y, , turn] = walls.slice(i, i + 4);
    assert.ok(off(x, y, 0.2), `${x}, ${y} is on a way`);
    assert.ok(!ctx.solid(x, y), `${x}, ${y} is in a building`);
    assert.ok(
      !at.some((w) => Math.hypot(w[0] - x, w[1] - y) < 1 && Math.abs(Math.sin(w[2] - turn)) < 0.2),
      'two walls in one place',
    );
    at.push([x, y, turn]);
  }
  shapeIn();
});
test('tall slender trees of a scan are palms in a desert, and still count as measured', () => {
  shapeIn(VEGAS);
  const grown = grow(
    [],
    () => 0,
    () => false,
    [10, 10, 12, 4, 50, 50, 7, 9],
  );
  assert.deepEqual(
    grown.map((g) => g.kind),
    ['crown', 'fan'],
  );
  shapeIn('06073');
  assert.ok(
    grow(
      [],
      () => 0,
      () => false,
      [10, 10, 9, 4],
    ).every((g) => g.kind === 'crown'),
  );
  shapeIn();
});
test('a palm is thin below, wide on top, and cheap from afar', () => {
  const [near, mid] = extra.desert.palms(),
    size = (g) => (g.index?.count ?? g.attributes.position.count) / 3;
  assert.ok(size(near) < 300 && size(mid) < 80, `${size(near)}, ${size(mid)}`);
  const p = near.attributes.position;
  for (let i = 0; i < p.count; i++) {
    assert.ok(p.getY(i) >= 0 && p.getY(i) < 1.06);
    if (p.getY(i) < 0.75) assert.ok(Math.hypot(p.getX(i), p.getZ(i)) < 0.2, 'nothing but the trunk');
  }
});
test('what the map says about a wall wins over our guess, and only hotels of a casino city are lit', () => {
  shapeIn(VEGAS);
  const facts = { seed: 0.3, height: 100 },
    hotel = finishOf({ ...facts, hotel: true }),
    gold = finishOf({ ...facts, hotel: true, glass: true, colour: 0xffd700 });
  assert.equal(finishOf({ ...facts, colour: 0x112233 }).wall.getHex(), 0x112233);
  assert.ok(hotel.glow && !hotel.screen, 'a tower has lines of light');
  assert.ok(finishOf({ seed: 0.3, height: 15, hotel: true }).screen, 'a low hall has bright panels');
  assert.equal(gold.style, 2);
  assert.ok(gold.wall.r > gold.wall.b * 1.5 && gold.glow.r > gold.glow.b, 'gold, and its light is golden');
  assert.equal(finishOf(facts).glow, null, 'an office tower is not');
  assert.deepEqual(finishOf({ ...facts, hotel: true }), hotel, 'the same one every time');
  shapeIn('04013');
  assert.equal(finishOf({ ...facts, hotel: true }).glow, null, 'nor a hotel in Phoenix');
  shapeIn();
});
test('the lights are in the square, with the other walls', () => {
  const box = [100, 100, 600, 0, 0, 300, -600, 0],
    flat = (c) => ({
      ...{ base: 0, h: Array(1089).fill(0), r: [], names: [''], p: [], t: [], county: VEGAS },
      b: [[900, 0, 0x888888, box]],
      c,
    }),
    neon = (o) =>
      shape(o)
        .far.parts.find(([k]) => k === 'aS')[1]
        .filter((v, i) => i % 4 === 0 && v === K.NEON).length;
  assert.equal(neon(flat(undefined)), 0);
  assert.ok(neon(flat([[0, -1, 0, 1]])) > 8);
  shapeIn();
});
test('looks that are broken, or of a building that is not there, are left out', () => {
  const o = real(),
    good = [0, 0x112233, 1, 0];
  assert.ok(isSquare({ ...o, c: [good] }) && isSquare(o));
  for (const bad of [[o.b.length, -1, 0, 1], [0, -2, 0, 0], [0, 1, 2, 0], [0, 0x1000000, 0, 0], 'glass'])
    assert.ok(!isSquare({ ...o, c: [good, bad] }));
});
// A street for feet between two rows of buildings 30 m apart, with a roof that the map has as a building too, and a boulevard beside it.
const arcade = (more = {}) => {
  const box = (x, y, l, d) => [x, y, l, 0, 0, d, -l, 0];
  return {
    ...{
      base: 0,
      h: Array(1089).fill(0),
      names: ['', 'Made-up Walk', 'Made-up Boulevard'],
      p: [],
      t: [],
      county: VEGAS,
    },
    b: [
      [150, 0, 0x888888, box(1000, 2200, 2000, 300)],
      [150, 0, 0x888888, box(1000, 1600, 2000, 300)],
      [40, 4, 0x888888, box(1000, 1950, 2000, 200), 'roof', '', []],
    ],
    r: [
      [60, 1, 1, [1000, 2050, 2000, 0]],
      [140, 2, 0, [500, 3500, 4000, 0]],
    ],
    a: [[1000, 2050, 2000, 0]],
    c: [[0, -1, 0, 1]],
    ...more,
  };
};
test('a covered street gets its roof, as wide as the room between the buildings, and not the flat one of the map too', () => {
  const d = shape(arcade()),
    p = d.cover.parts.find(([k]) => k === 'position')[1],
    at = Array.from({ length: p.length / 3 }, (_, i) => [p[i * 3], -p[i * 3 + 2], p[i * 3 + 1]]),
    wide = Math.max(...at.map((q) => q[1])) - Math.min(...at.map((q) => q[1])),
    high = Math.max(...at.map((q) => q[2]));
  assert.ok(wide > 24 && wide < 31, `${wide} m wide`);
  assert.ok(high > 28 && high < 36, `${high} m high`);
  assert.ok(
    at.every((q) => q[0] > 99 && q[0] < 301),
    'and no longer than the street',
  );
  assert.equal(d.items.length / 6, 2, 'the roof is no building any more');
  assert.equal(shape(arcade({ a: undefined })).items.length / 6, 3);
  shapeIn();
});
test('what a scan takes for trees under that roof is the roof', () => {
  const scan = { boxes: [[0, 0, 512, 512]], trees: [200, 205, 25, 9, 200, 400, 12, 5] },
    d = shape(arcade({ scan }));
  assert.equal(
    d.trees.reduce((n, t) => n + t.n, 0),
    1,
  );
  shapeIn();
});
test('at night the boulevards and the fronts of hotels light the ground, and palms beside them, only in a casino city', () => {
  const scan = { boxes: [[0, 0, 512, 512]], trees: [200, 362, 12, 5, 200, 480, 12, 5] },
    vegas = shape(arcade({ scan, a: undefined })),
    phoenix = shape(arcade({ scan, a: undefined, county: '04013' }));
  assert.equal(phoenix.pool, null);
  const [, light] = vegas.pool.parts.find(([k]) => k === 'color'),
    [, spot] = vegas.pool.parts.find(([k]) => k === 'position');
  assert.ok(light.every((v) => v >= 0) && spot.every(Number.isFinite));
  assert.ok(Math.max(...light) > 1, 'the lamps themselves are bright');
  assert.ok((vegas.pool.index.length ?? 0) / 3 < 2500, 'and it is cheap');
  const kinds = (d) => Object.fromEntries(d.trees.map((t) => [t.kind, t.n]));
  assert.deepEqual(kinds(vegas), { fan: 1, lit: 1 });
  assert.deepEqual(kinds(phoenix), { fan: 2 });
  shapeIn();
});
