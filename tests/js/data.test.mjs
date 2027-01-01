import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import * as T from '../../web/vendor/three.module.min.js';
const { size, onChip } = await import('../../web/src/datatab.ts');
test('sizes read naturally', () =>
  assert.deepEqual([12, 1500, 45e3, 3.7e6, 22e6, 2.6e11].map(size), [
    '12 B',
    '1.5 KB',
    '45 KB',
    '3.7 MB',
    '22 MB',
    '260.0 GB',
  ]));
test('shared shapes and photos count once', () => {
  const geometry = new T.BufferGeometry().setAttribute('p', new T.BufferAttribute(new Float32Array(10), 1)),
    map = new T.Texture({ width: 10, height: 10 }),
    o = new T.Mesh(geometry, new T.MeshBasicMaterial({ map }));
  const r = onChip({ traverse: (f) => [o, o].forEach(f) });
  assert.equal(r.shapes, 40);
  assert.equal(Math.round(r.photos), 532);
});
