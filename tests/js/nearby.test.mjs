import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { closestFew, edge, shownOf, timeTo, onStreet, KINDS } from '../../web/src/nearby.ts';
import { timeOf } from '../../web/src/walks.ts';
import { tiles } from '../../web/src/world.ts';
import worker from '../../worker/index.ts';
const read = (p) => JSON.parse(gunzipSync(readFileSync(new URL('../../' + p, import.meta.url))));
test('a park is as near as its edge, and here when you stand in it', () => {
  const square = [0, 0, 100, 0, 0, 100, -100, 0];
  assert.deepEqual(edge(square, 50, -30), [50, 0]);
  assert.deepEqual(edge(square, 50, 50), [50, 50]);
  assert.deepEqual(edge(square, 130, 140), [100, 100]);
});
test('the closest of each kind, and the map may know none', () => {
  const kinds = {
      grocery: [
        [1000, 0, 'Far'],
        [0, 400, 'Near'],
        [0, 300, 'Next door', '36047'],
      ],
      park: [[900, 900, 'Big', 0, [100, -500, 900, 0, 0, 1900, -900, 0]]],
    },
    r = closestFew({ kinds }, 0, 0),
    [[shop], [park], gym] = ['grocery', 'park', 'gym'].map((k) => r[KINDS.findIndex(([kind]) => kind === k)]);
  assert.equal(r.length, KINDS.length);
  assert.deepEqual([shop.name, shop.far, shop.county], ['Next door', 300, '36047']);
  assert.equal(park.far, 100);
  assert.deepEqual(gym, []);
});
test('the closest few of a kind, the closest first', () => {
  const grocery = [900, 300, 700, 100, 500, 800, 200].map((x) => [x, 0, String(x)]),
    few = (n) => closestFew({ kinds: { grocery } }, 0, 0, n)[0].map((p) => p.far);
  assert.deepEqual(few(5), [100, 200, 300, 500, 700]);
  assert.deepEqual(few(1), [100]);
  assert.deepEqual(few(20).length, 7);
  assert.deepEqual(closestFew({ kinds: {} }, 0, 0)[0], []);
});
test('times are rounded, and there is none for a place that is right here', () => {
  assert.equal(timeOf(10), null);
  assert.deepEqual(timeOf(1000), { min: 15, by: 'walk', guess: true });
  assert.deepEqual(timeOf(1700), { min: 4, by: 'drive', guess: true });
});
test('a short walk is given on foot, the rest by car', () => {
  assert.equal(timeTo(10), 'right here');
  assert.equal(timeTo(30), '~1 min walk');
  assert.equal(timeTo(550), '~9 min walk');
  assert.equal(timeTo(1230), '~20 min walk');
  assert.equal(timeTo(1700), '~4 min drive');
  assert.equal(timeTo(40000), '~45 min drive', 'faster out of town');
});
test('the card and the saved homes go by the same place of each kind', () => {
  const grocery = [300, 500].map((x) => ({ kind: 'grocery', name: '', x, y: 0, far: x, county: '' })),
    schools = [900, 700].map((x) => ({ name: '', x, y: 0, far: x, county: '' })),
    look = { found: [grocery], schools, walks: null },
    slow = { seconds: 2000, metres: 2600 },
    quick = { seconds: 400, metres: 530 };
  assert.deepEqual(shownOf(look), [
    ['grocery', 300, undefined],
    ['school', 700, undefined],
  ]);
  const walks = new Map([
    [grocery[0], slow],
    [grocery[1], quick],
    [schools[0], null],
  ]);
  assert.deepEqual(shownOf({ ...look, walks }), [
    ['grocery', 500, quick],
    ['school', 700, undefined],
  ]);
});
test('you land on the street, looking at the place', () => {
  tiles.set('0_0', {
    i: 0,
    j: 0,
    g: {},
    lines: [
      [
        [
          [0, 50],
          [500, 50],
        ],
        false,
      ],
    ],
  });
  const s = onStreet(200, 80);
  assert.deepEqual(s.slice(0, 2), [200, 50]);
  assert.equal(s[2], 0);
  assert.equal(onStreet(200, 400), null);
  tiles.clear();
});
test('the files hold every kind, parks with an outline, and nothing else about anyone', () => {
  for (const p of ['public-data/nyc/near.json.gz', 'tests/fixtures/counties/06073.near.json.gz']) {
    const d = read(p);
    assert.match(d.updated, /^\d{4}-\d\d-\d\d$/);
    assert.deepEqual(Object.keys(d.kinds).sort(), KINDS.map((k) => k[0]).sort());
    for (const [k, l] of Object.entries(d.kinds))
      for (const r of l) {
        assert.ok(
          Number.isInteger(r[0]) &&
            Number.isInteger(r[1]) &&
            typeof r[2] === 'string' &&
            r.length <= (k === 'park' ? 5 : 4),
        );
        if (k === 'park' && r[4]) assert.ok(r[4].length >= 6 && r[4].length <= 48);
      }
  }
});
test('the list may be asked for online', async () => {
  const key = 'near/06073/0123456789.near.json.gz',
    env = { MAPS: { get: async (k) => (k === key ? { body: 'x' } : null) } };
  assert.equal((await worker.fetch(new Request('https://x.test/us/' + key), env)).status, 200);
});
