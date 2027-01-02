import test from 'node:test';
import assert from 'node:assert/strict';
import { begin, end, timed, frames, health } from '../../web/src/frames.ts';
import { nearest } from '../../web/src/buildings/footprint.ts';
test('a pause is noticed and blamed on the work that caused it', () => {
  let t = 1000;
  for (let i = 0; i < 20; i++) begin((t += 16));
  assert.equal(frames.total, 0);
  timed('building a new square', () => {
    const t0 = performance.now();
    while (performance.now() - t0 < 30);
  });
  begin((t += 80));
  assert.equal(frames.total, 1);
  assert.deepEqual([frames.stalls[0].ms, frames.stalls[0].why], [80, 'building a new square']);
  begin((t += 90));
  assert.match(frames.stalls[0].why, /not pinned down/);
  end(performance.now() - 5);
  assert.ok(health().slow >= 80 && health().typical < 20);
});
test('the street grid finds exactly what checking every street finds', () => {
  let s = 9;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647,
    segs = Array.from({ length: 300 }, () => {
      const dx = (r() - 0.5) * 120,
        dy = (r() - 0.5) * 120;
      return { x: r() * 600 - 40, y: r() * 600 - 40, dx, dy, l2: dx * dx + dy * dy, w: r() * 10, walk: r() };
    });
  const slow = (x, y, max) => {
    let b = null,
      bd = max;
    for (const q of segs) {
      const u = Math.max(0, Math.min(1, ((x - q.x) * q.dx + (y - q.y) * q.dy) / q.l2)),
        X = q.x + q.dx * u,
        Y = q.y + q.dy * u,
        d = Math.hypot(X - x, Y - y);
      if (d < bd) {
        bd = d;
        b = { d, x: X, y: Y, w: q.w, walk: q.walk };
      }
    }
    return b;
  };
  for (let i = 0; i < 2000; i++) {
    const x = r() * 900 - 200,
      y = r() * 900 - 200,
      m = [3, 40, 260][i % 3];
    assert.deepEqual(nearest(segs, x, y, m), slow(x, y, m));
  }
});
