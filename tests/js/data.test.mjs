import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
const { size, onChip } = await import('../../web/src/datatab.js');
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
  const geometry = { attributes: { p: { array: new Float32Array(10) } } },
    map = { image: { width: 10, height: 10 } },
    o = { geometry, material: { map } };
  const r = onChip({ traverse: (f) => [o, o].forEach(f) });
  assert.equal(r.shapes, 40);
  assert.equal(Math.round(r.photos), 532);
});
