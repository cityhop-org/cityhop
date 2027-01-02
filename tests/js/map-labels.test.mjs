import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { shorten, building, rows, arrange, closest } from '../../web/src/map-labels.ts';
import { setConfig } from '../../web/src/config.ts';
import { FILTERS } from '../../web/src/filter.ts';
const wide = (t) => t.length * 6.5,
  dot = (x, y, text = '$1.2M') => ({ x, y, text, q: {} }),
  hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
test('long names are cut at a word', () => {
  assert.equal(shorten('Blue Bottle'), 'Blue Bottle');
  assert.equal(shorten('Madison Square Park Cafe and Bar'), 'Madison Square\u2026');
  assert.equal(shorten('Supercalifragilistic'), 'Supercalifragilis\u2026');
});
test('labels never touch each other, the rider or the edge, however many dots there are', () => {
  let s = 7;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647,
    rider = [211, 141, 229, 159];
  for (let n = 0; n < 30; n++) {
    const out = arrange(
      Array.from({ length: 60 }, () => dot(r() * 440, r() * 300, 'x'.repeat(4 + r() * 14))),
      wide,
      440,
      300,
      [rider],
      12,
    );
    assert.ok(out.length > 4 && out.length <= 12);
    out.forEach(({ box: a }, i) => {
      assert.ok(a[0] >= 2 && a[1] >= 2 && a[2] <= 438 && a[3] <= 298);
      assert.ok(!hits(a, rider));
      for (const { box: b } of out.slice(i + 1)) assert.ok(!hits(a, b));
    });
  }
});
test('the nearest come first, and a label keeps its side while you ride', () => {
  const a = dot(100, 100),
    b = dot(104, 100);
  assert.equal(arrange([a, b], wide, 440, 300, [], 1)[0].q, a.q);
  const wall = [[105, 80, 200, 120]];
  arrange([a], wide, 440, 300, wall, 1);
  const side = a.q.side;
  assert.notDeepEqual(side, [1, 0]);
  assert.deepEqual(arrange([a], wide, 440, 300, [], 1)[0].q.side, side);
});
test('a New York building gives its middle price, and none when it is not clear', () => {
  const t = { i: 1, j: 0 },
    q = { x0: 0, x1: 20, y0: 0, y1: 10 },
    one = building(t, { q, count: 1, middle: 1970, floors: new Map([[3, [{ price: 1970, month: '2026-04' }]]]) });
  assert.deepEqual([one.x, one.y, one.text], [522, 5, '$1.97M']);
  assert.match(one.full, /^\$1\.97M, Apr 2026$/);
  const many = building(t, { q, count: 4, middle: 0, floors: new Map([[0, [{ price: 9000, month: '2026-04' }]]]) });
  assert.equal(many.text, '');
  assert.match(many.full, /4 sold, price not clear/);
});
test('one price for many homes side by side is not shown, the same price across town is', () => {
  const row = (x, price) => [x, 10, price, '2026-05', 0, '1 A St'],
    near = rows('0_0', [row(0, 500), row(10, 500), row(20, 500), row(30, 640)], '2026-07');
  assert.deepEqual(
    near.map((p) => p.text),
    ['', '', '', '$640K'],
  );
  assert.match(near[0].full, /not clear, May 2026/);
  assert.deepEqual(
    rows('0_0', [row(0, 500), row(200, 500), row(400, 500)], '2026-07').map((p) => p.text),
    ['$500K', '$500K', '$500K'],
  );
});
test('the mouse finds the closest dot within reach', () => {
  const a = { x: 0, y: 0 },
    b = { x: 5, y: 0 };
  assert.equal(closest([a, b], 4, 0, 9), b);
  assert.equal(closest([a, b], 40, 0, 9), null);
});
test('with a filter on, a label tells only of the sales it leaves', () => {
  const t = { i: 0, j: 0 },
    q = { x0: 0, x1: 10, y0: 0, y1: 10 },
    r = (price, month) => ({ of: 'sold', since: { newest: '2026-07' }, price, month }),
    b = { q, records: [r(900, '2026-11'), r(2000, '2026-10'), r(5000, '2026-02')], floors: new Map() },
    price = FILTERS.find((f) => f.kind === 'range' && f.of === 'sold').id;
  assert.equal(building(t, b).text, '$2M');
  assert.match(building(t, b).full, /3 sold/);
  setConfig({ filter: { [price]: [null, 1000] } });
  assert.match(building(t, b).full, /^\$900K, Nov 2026$/);
  setConfig({ filter: { [price]: [9000, null] } });
  assert.equal(building(t, b), null);
  setConfig({ filter: {} });
});
