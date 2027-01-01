import test from 'node:test';
import assert from 'node:assert/strict';
import { regionOf, wallsFrom, isTile, TILES } from '../../web/src/buildings/region.ts';
import { rgb } from '../../web/src/buildings/kit.ts';
const share = (a, f) => {
  let n = 0;
  for (let i = 0; i < 1000; i++) if (f(wallsFrom(a, i / 1000))) n++;
  return n / 1000;
};
test('homes in San Diego are mostly plaster, in Dallas brick, in Seattle boards', () => {
  const ca = regionOf('06073'),
    tx = regionOf('48113'),
    wa = regionOf('53033');
  assert.ok(share(ca, (v) => v > 0.88) > 0.8 && share(ca, (v) => v < 0.62) < 0.05);
  assert.ok(share(tx, (v) => v < 0.62) > 0.7);
  assert.ok(share(wa, (v) => v > 0.62 && v < 0.78) > 0.85);
});
test('the South and the two first towns keep their look', () => {
  assert.equal(regionOf('13121'), null);
  assert.equal(regionOf(null), null);
});
test('chances add up', () => {
  for (const c of ['04', '06', '08', '12', '15', '17', '25', '48', '53']) {
    const a = regionOf(c + '001');
    assert.ok(a.brick + a.stucco <= 1 && a.pitch[0] > 0.2 && a.pitch[0] + a.pitch[1] < 0.85);
  }
});
test('clay tile is told apart from grey and brown shingles', () => {
  assert.ok(TILES.slice(0, 3).every((c) => isTile(rgb(c))));
  assert.ok(!isTile(rgb('#706862')) && !isTile(rgb('#5c5856')));
});
