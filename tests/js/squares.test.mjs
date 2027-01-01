// Builds real map squares the way the game does, without a browser or a graphics chip.
import './fake-canvas.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const { build } = await import('../../web/src/tile-mesh.js');
const { refine } = await import('../../web/src/buildings/detail.js');
const T = await import('../../web/vendor/three.module.min.js');

// One square each of San Diego houses, Philadelphia rows and Chicago blocks, and the fullest one of the New York map.
const read = (path) => JSON.parse(gunzipSync(readFileSync(new URL('../../' + path, import.meta.url))));
const sample = (name) => {
  const o = read(`tests/fixtures/${name}.json.gz`);
  return [o.at, o];
};
function newYork() {
  const keys = readdirSync(new URL('../../public-data/nyc', import.meta.url))
    .filter((f) => /^-?\d+_-?\d+\.json\.gz$/.test(f))
    .map((f) => f.slice(0, -8));
  return keys.map((k) => [k, read(`public-data/nyc/${k}.json.gz`)]).sort((a, b) => b[1].b.length - a[1].b.length)[0];
}
function check(group) {
  let triangles = 0;
  group.traverse((o) => {
    const p = o.geometry?.attributes.position;
    if (!p) return;
    for (const v of p.array) if (!Number.isFinite(v)) assert.fail('a corner is not a number');
    triangles += (o.geometry.index?.count ?? p.count) / 3;
  });
  return triangles;
}
for (const [what, get] of [
  ['houses', () => sample('houses')],
  ['town houses', () => sample('town-houses')],
  ['blocks', () => sample('blocks')],
  ['a street in New York', newYork],
])
  test(`a real square full of ${what}`, () => {
    const [k, o] = get(),
      [i, j] = k.split('_').map(Number),
      t = { i, j };
    const g = build(t, o, new T.Texture());
    const far = check(g);
    assert.ok(far > 2000, `${far} triangles is hardly a square`);
    assert.equal(t.items.length > 0, true);
    assert.equal(g.position.x, i * 512);
    // Ride up to one building: its detail appears, and nothing else breaks.
    const near = t.items[0],
      me = { x: i * 512 + near.x, y: j * 512 + near.y, z: 0 };
    for (let n = 0; n < 40; n++) refine(new Map([[k, t]]), me);
    assert.ok(check(g) > far, 'no detail was added nearby');
  });
