// A supermarket on the ground floor of a tall building: the building is drawn as what it is, and the flats in it light up on its walls.
// On the real map of New York, where the builder called some 110 of them a supermarket.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const { homesAbove } = await import('../../web/src/square.ts');
const { plans, heights } = await import('../../web/src/tile-shape.ts');
const { soldFloors } = await import('../../web/src/sold.ts');
const { lightFlats } = await import('../../web/src/flat-mesh.ts');
const NYC = new URL('../../public-data/nyc/', import.meta.url),
  squares = () =>
    readdirSync(NYC)
      .filter((f) => /^-?\d+_-?\d+\.json\.gz$/.test(f))
      .map((f) => JSON.parse(gunzipSync(readFileSync(new URL(f, NYC))))),
  markets = (o) => o.b.flatMap((b, n) => (b[1] === 4 && b[4] === 'market' ? [n] : [])),
  place = (height, name = 'Made-up Market', signs = []) => [
    height,
    4,
    0x888888,
    [1000, 1000, 400, 0, 0, 300, -400, 0],
    'market',
    name,
    signs,
  ];

test('only one that is higher than a store changes, and its name hangs in the street', () => {
  const church = [400, 4, 0x888888, [0, 0, 9, 0, 0, 9], 'church', 'Made-up Church', []],
    b = [place(80), place(150), place(300), place(300, '', []), place(300, 'Shop', [[1, 2, 'Shop', 'shop']]), church],
    was = structuredClone(b);
  homesAbove(b);
  assert.deepEqual([b[0], b[1], b[5]], [was[0], was[1], church]);
  assert.deepEqual(b[2], [300, 0, 0x888888, was[2][3], [[120, 115, 'Made-up Market', 'shop']]]);
  assert.deepEqual(b[3][4], []);
  assert.deepEqual(b[4][4], [[1, 2, 'Shop', 'shop']], 'its name once');
});
test('in New York they get floors with windows, and a sign', () => {
  let changed = 0;
  for (const o of squares()) {
    const tall = markets(o).filter((n) => o.b[n][0] > 150);
    if (!tall.length) continue;
    homesAbove(o.b);
    const { plan } = plans({ H: heights(o) }, o);
    for (const n of tall) {
      const made = plan(n);
      if (!made) continue; // inside a taller one
      changed++;
      assert.ok(made.spec.floors > 3, `${made.spec.floors} floors`);
      assert.ok(!made.spec.portal, 'the blank walls of a supermarket');
    }
    assert.ok(markets(o).every((n) => o.b[n][0] <= 150));
  }
  assert.ok(changed > 80, `${changed}`);
});
test('flats that sold in them light up their own piece of wall, not a line around the floor', () => {
  let lit = 0,
    lines = 0;
  for (const o of squares()) {
    const sold = (o.s ?? []).filter(([n]) => o.b[n][1] === 4 && o.b[n][4] === 'market' && o.b[n][0] > 150);
    if (!sold.length) continue;
    homesAbove(o.b);
    const H = heights(o),
      made = plans({ H }, o),
      t = { i: 0, j: 0, H, entries: o.b, moved: made.moved, outlines: made.outlines, roads: o.r };
    soldFloors(t, { b: o.b, s: sold }, made.outlines, () => 5);
    lightFlats(t);
    for (const q of t.sold) for (const p of q.pieces) p.kind === 'floor' ? lines++ : lit++;
  }
  assert.ok(lit > 200 && lit > 4 * lines, `${lit} pieces of wall, ${lines} lines around a floor`);
});
