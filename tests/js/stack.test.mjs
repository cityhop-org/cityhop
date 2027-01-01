import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { pose, draw, apart, LAYERS, LAST, DROP, END } from '../../web/src/stack.ts';
test('a layer falls into place on top of the ones before it', () => {
  for (let k = 0; k < LAST; k++) {
    const a = pose(k, 0),
      b = pose(k, DROP);
    assert.ok(a[k].z > 20 && a[k].a === 0);
    assert.equal(apart(k, 0), 0);
    assert.deepEqual(b[k], { z: 0, a: 1 });
    assert.ok(b.every((q, n) => q.z === 0 && q.a === (n <= k ? 1 : 0)));
  }
});
test('at the end the pile comes apart in order and closes again', () => {
  const m = pose(LAST, END / 2);
  for (let n = 1; n < LAST; n++) assert.ok(m[n].z > m[n - 1].z + 5);
  assert.equal(apart(LAST, 0), 0);
  assert.equal(apart(LAST, END), 0);
});
test('every moment can be drawn, and every outside source has a link', () => {
  for (let k = 0; k <= LAST; k++)
    for (const t of [0, 300, DROP, END / 2, END])
      draw(
        { width: 700, height: 440, getContext: () => document.createElement('canvas').getContext() },
        k,
        t,
        () => '#000000',
      );
  for (const l of LAYERS) assert.ok(l.url.startsWith('https://') || l.from.includes('your device'));
});
