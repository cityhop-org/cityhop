import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, LAST, VIEWS, shown, recipe, draw } from '../../web/src/goal.ts';
test('the skyline counts from afar, small things only up close', () => {
  const [far, mid, close] = VIEWS.map((_, v) => shown(LAST, v));
  assert.ok(far.height && far.colour && far.own && !far.walls && !far.windows && !far.objects);
  assert.ok(mid.walls && mid.windows && !mid.pattern && !mid.objects);
  assert.ok(Object.values(close).every(Boolean));
});
test('each step adds to the one before', () => {
  for (let k = 1; k <= LAST; k++) {
    const n = (v) => Object.values(v).filter(Boolean).length;
    assert.ok(n(shown(k, 2)) > n(shown(k - 1, 2)));
    assert.deepEqual(recipe(k).slice(0, -1), recipe(k - 1));
  }
});
test('what is not built yet says so', () =>
  assert.deepEqual(
    STEPS.filter((s) => s.now).map((s) => s.name),
    ['Today', 'Real roof colour'],
  ));
test('every step can be drawn from every distance', () => {
  for (let k = 0; k <= LAST; k++)
    for (let v = 0; v < 3; v++)
      draw(
        { width: 700, height: 440, getContext: () => document.createElement('canvas').getContext() },
        k,
        v,
        () => '#000',
      );
});
