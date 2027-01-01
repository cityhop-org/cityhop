import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { closestOf, edge, timeTo, wayTo, onStreet, KINDS } from '../../web/src/nearby.ts';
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
  const r = closestOf(
      {
        kinds: {
          grocery: [
            [1000, 0, 'Far'],
            [0, 400, 'Near'],
            [0, 300, 'Next door', '36047'],
          ],
          park: [[900, 900, 'Big', 0, [100, -500, 900, 0, 0, 1900, -900, 0]]],
        },
      },
      0,
      0,
    ),
    by = (k) => r.find((p) => p.kind === k);
  assert.equal(r.length, KINDS.length);
  assert.deepEqual([by('grocery').name, by('grocery').far, by('grocery').county], ['Next door', 300, '36047']);
  assert.equal(by('park').far, 100);
  assert.equal(by('gym').far, undefined);
});
test('distances are rounded, and no walk of hours is offered', () => {
  assert.equal(wayTo(10), 'right here');
  assert.equal(wayTo(1000), 'about 0.8 mi, 15 min on foot');
  assert.equal(wayTo(300, false), 'about 390 m, 5 min on foot');
  assert.equal(wayTo(20000), 'about 16.2 mi');
});
test('a short walk is given on foot, the rest by car', () => {
  assert.equal(timeTo(10), 'right here');
  assert.equal(timeTo(30), '1 min walk');
  assert.equal(timeTo(550), '9 min walk');
  assert.equal(timeTo(1230), '20 min walk');
  assert.equal(timeTo(1700), '4 min drive');
  assert.equal(timeTo(40000), '45 min drive', 'faster out of town');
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
