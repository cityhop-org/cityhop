import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { projectLinks } from '../../web/src/project.ts';
import { loadListings, showListings, reach, pinLayout, isListed } from '../../web/src/listings.ts';

test('sale pins reach farther from the air, and the toggle hides the glow', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => [{ kind: 'sale', x: 1600, y: 0, text: '$500K, 3 bed' }],
  }));
  let glow;
  await loadListings({ add: (g) => (glow = g) });
  assert.ok(reach('sale', 400) > 1600 && reach('sale', 0) < 1600);
  showListings({ x: 0, y: 0, h: 300, z: 0 }, false);
  assert.equal(glow.visible, false);
  assert.ok(isListed(1605, 0) && !isListed(1650, 0));
});

test('crowded price pins stack, then shrink to dots, and never overlap', () => {
  const { out, taken } = pinLayout([0, 1, 2, 3, 4].map((i) => ({ x: 300 + i * 4, y: 300, w: 50, far: i })));
  assert.deepEqual(
    out.map((o) => o.dot),
    [false, false, false, true, true],
  );
  assert.ok(out[0].stem < out[1].stem && out[1].stem < out[2].stem);
  for (const a of taken)
    for (const b of taken) if (a !== b) assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]);
});

test('project links appear only once they are set, and open safely', () => {
  const added = [],
    root = { append: (e) => added.push(e) };
  projectLinks(root, { source: '', donate: '' });
  assert.equal(added.length, 0);
  projectLinks(root, { source: 'https://example.org/code', donate: '' });
  assert.equal(added.length, 1);
  assert.equal(added[0].href, 'https://example.org/code');
  assert.match(added[0].rel, /noopener/);
});
