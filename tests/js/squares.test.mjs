// Builds real map squares from the two cities the way the game does, without a browser or a graphics chip.
import './fake-canvas.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
const {build} = await import('../../web/src/tile-mesh.js');
const {refine} = await import('../../web/src/buildings/detail.js');
const T = await import('../../web/vendor/three.module.min.js');

const root = new URL('../../public-data/', import.meta.url);
const read = (city, k) => JSON.parse(gunzipSync(readFileSync(new URL(`${city}${k}.json.gz`, root))));
// The fullest square of each kind of building, so that houses, rows, shops and towers are all in here.
function fullest(city, kind) {
  const keys = readdirSync(new URL(city || '.', root)).filter(f => /^-?\d+_-?\d+\.json\.gz$/.test(f)).map(f => f.slice(0, -8));
  return keys.map(k => [k, read(city, k).b.filter(b => b[1] === kind).length]).sort((a, b) => b[1] - a[1])[0][0];
}
function check(group) {
  let triangles = 0;
  group.traverse(o => {
    const p = o.geometry?.attributes.position; if (!p) return;
    for (const v of p.array) if (!Number.isFinite(v)) assert.fail('a corner is not a number');
    triangles += (o.geometry.index?.count ?? p.count) / 3;
  });
  return triangles;
}
for (const [what, city, kind] of [['houses', '', 1], ['town houses', '', 2], ['blocks', '', 0], ['a street in New York', 'nyc/', 0]])
  test(`a real square full of ${what}`, () => {
    const k = fullest(city, kind), [i, j] = k.split('_').map(Number), t = {i, j}, o = read(city, k);
    const g = build(t, o, new T.Texture());
    const far = check(g);
    assert.ok(far > 2000, `${far} triangles is hardly a square`);
    assert.equal(t.items.length > 0, true); assert.equal(g.position.x, i * 512);
    // Ride up to one building: its detail appears, and nothing else breaks.
    const near = t.items[0].spec, me = {x: i * 512 + (near.cx ?? near.x), y: j * 512 + (near.cy ?? near.y), z: 0};
    for (let n = 0; n < 40; n++) refine(new Map([[k, t]]), me);
    assert.ok(check(g) > far, 'no detail was added nearby');
  });
