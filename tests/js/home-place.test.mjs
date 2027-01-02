import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { line, placeOf } from '../../web/src/home-place.ts';
import { world } from '../../web/src/world.ts';
test('the place of a home, with only what is known', () => {
  assert.equal(line('Maple Town', 'XX', '00000'), 'Maple Town, XX 00000');
  assert.equal(line('Maple Town', 'XX', ''), 'Maple Town, XX');
  assert.equal(line('', 'XX', '00000'), '00000');
  assert.equal(line('', '', ''), '');
});
test('it is the town whose border is around the home', async () => {
  const square = (x) => [x, 0, 100, 0, 0, 100, -100, 0],
    map = { town: 'New York', main: [], side: [], counties: [['A', [0, 0], [square(0)]]] };
  map.cities = [
    ['Maple Town', [50, 50], [square(0)]],
    ['Oak Town', [250, 50], [square(200)]],
  ];
  const was = globalThis.fetch;
  globalThis.fetch = async () => new Response(gzipSync(JSON.stringify(map)));
  world.idx = { zips: { '00000': [[0, 0, 100, 0, 100, 100, 0, 100]] } };
  try {
    assert.equal(await placeOf([50, 50]), 'Maple Town, NY 00000');
    assert.equal(await placeOf([250, 50]), 'Oak Town, NY');
    assert.equal(await placeOf([900, 50]), '');
  } finally {
    globalThis.fetch = was;
    world.idx = null;
  }
});
