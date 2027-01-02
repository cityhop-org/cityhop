// What a square or a county leaves behind when it goes. Over a long ride that adds up. In a browser: tests/smoke/long-ride.test.mjs.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import * as T from '../../web/vendor/three.module.min.js';
const { ground, once } = await import('../../web/src/materials.ts');
const { none } = await import('../../web/src/water.ts');
const { horizon } = await import('../../web/src/horizon.ts');
const { world } = await import('../../web/src/world.ts');
const { square } = await import('../../web/src/square.ts');
const { release } = await import('../../web/src/files.ts');
const { onChip } = await import('../../web/src/datatab.ts');

// What a browser has and Node has not.
globalThis.ImageBitmap ??= class {};
globalThis.HTMLCanvasElement ??= class {};
globalThis.createImageBitmap ??= () => Promise.resolve({ width: 1, height: 1 });

test('the picture of the water goes with its square, the one for dry land stays', () => {
  let gone = 0;
  const wet = new T.Texture();
  wet.addEventListener('dispose', () => gone++);
  none.addEventListener('dispose', () => assert.fail('every dry square has this one'));
  ground(new T.Texture(), wet).dispose();
  ground(new T.Texture()).dispose();
  assert.equal(gone, 1);
});
test('the land still to come uses the same memory, however often squares come and go', () => {
  const scene = new T.Scene(),
    tile = (i) => ({ i, j: 0, g: new T.Group(), H: new Float32Array(33 * 33) }),
    tiles = new Map([['0_0', tile(0)]]);
  world.idx = { set: new Set(['0_0', '1_0', '2_0']) };
  const move = horizon(scene, tiles),
    { geometry } = scene.children[0],
    kept = () => [geometry, geometry.index, ...Object.values(geometry.attributes)],
    first = kept(),
    sizes = first.slice(1).map((a) => a.array);
  for (let n = 0; n < 6; n++) {
    if (n % 2) tiles.set('1_0', tile(1));
    else tiles.delete('1_0');
    for (let k = 0; k < 60; k++) move({ x: 100 + n * 300, y: 100, z: 0, v: 0, a: 0 });
  }
  world.idx = null;
  assert.equal(scene.children.length, 1);
  kept().forEach((a, n) => assert.equal(a, first[n]));
  first
    .slice(1)
    .forEach((a, n) => assert.equal(a.array, sizes[n], 'nothing is made anew, so nothing is left on the chip'));
});
test('a county that is far away takes its packed squares along', async (t) => {
  const o = { base: 0, h: Array(33 * 33).fill(0), b: [], r: [], names: [], p: [], t: [] },
    shapes = gzipSync(JSON.stringify(o)),
    asked = [];
  t.mock.method(globalThis, 'fetch', (u, how) => {
    asked.push(u);
    if (!/\.pack/.test(u)) return Promise.resolve(new Response('', { status: 404 }));
    const [from, to] = /bytes=(\d+)-(\d+)/.exec(how.headers.Range).slice(1);
    return Promise.resolve(
      new Response(Buffer.concat([shapes, Buffer.alloc(8)]).subarray(+from, +to + 1), { status: 206 }),
    );
  });
  const get = async (code) => {
    asked.length = 0;
    await square('3_4', [0, shapes.length, 8], code);
    return asked.filter((u) => /\.pack/.test(u)).length;
  };
  assert.equal(await get('08031'), 1);
  assert.equal(await get('08059'), 1);
  assert.equal(await get('08031'), 0, 'it is still here, packed');
  release('08031');
  assert.equal(await get('08059'), 0, 'the one next door stays');
  assert.equal(await get('08031'), 1, 'it was gone');
});
test('the canvas of shop signs is emptied once they are on the chip, and still counted', () => {
  const canvas = { width: 2048, height: 300 },
    t = new T.Texture(canvas);
  once(t, canvas);
  assert.equal(canvas.width, 2048, 'it is still needed');
  t.onUpdate(t); // three.js says so after the upload
  assert.deepEqual([canvas.width, canvas.height], [0, 0]);
  const o = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ map: t }));
  assert.equal(Math.round(onChip({ traverse: (f) => f(o) }).photos), Math.round(2048 * 300 * 4 * 1.33));
});
