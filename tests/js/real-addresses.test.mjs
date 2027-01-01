// Public buildings all over the US, on the small part of the real files that tools/live-addresses.mjs --record kept. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { LIST, check, asExpected, right } from '../../tools/live-addresses.mjs';
import { lookFor } from '../../web/src/anywhere.ts';
import { closest } from '../../web/src/cities.ts';
import { streetsFor } from '../../web/src/searchbox.ts';
const kept = JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/addresses.json.gz', import.meta.url)))),
  get = (kind) => async (k) => kept[kind][k] || (kind === 'numbers' ? [] : {}),
  from = {
    us: kept.us,
    numbers: get('numbers'),
    pieces: get('pieces'),
    origin: get('origin'),
    streets: get('streets'),
  },
  exact = {
    ...from,
    exact: async (c, street) => kept.exact[`${c} ${street}`] ?? null,
    points: async (c) => kept.points[c] ?? false,
  };
test('real public addresses end up where they are', async () => {
  const results = await Promise.all(LIST.map((a) => check(a, from, { lookFor, closest })));
  assert.ok(LIST.length >= 40);
  assert.deepEqual(
    LIST.filter((a, n) => !asExpected(a, results[n])).map((a) => a.name),
    [],
  );
  assert.ok(results.filter(right).length >= LIST.filter((a) => a.gets === 'house' && !a.within).length);
});
test('where the county publishes exact numbers they are used, and more land right', async () => {
  const list = LIST.filter((a) => a.exact),
    ask = (source) => Promise.all(list.map((a) => check(a, source, { lookFor, closest }))),
    before = await ask(from),
    after = await ask(exact),
    close = (l) => l.filter((r) => r.got === 'house' && r.metres <= 50).length;
  assert.ok(list.length >= 20);
  assert.ok(after.every((r) => r.exact && r.got === 'house'));
  assert.deepEqual(
    list.filter((a, n) => !asExpected(a, after[n])).map((a) => a.name),
    [],
  );
  assert.ok(before.every((r) => !r.exact));
  assert.ok(close(after) >= 20 && close(after) >= 3 * close(before), `${close(before)} before, ${close(after)} after`);
  assert.ok(after.filter(right).length > before.filter(right).length);
});
test('a street that does not exist is not answered with another one', async () => {
  const a = LIST.find((a) => a.gets === 'house'),
    q = (s) => `${a.number} ${s}, ${a.city}, ${a.state} ${a.zip}`,
    r = await lookFor(q(a.street.split(' ')[0] + ' Nowhere Crossing'), from.us, from.numbers, from.pieces);
  assert.equal(r.found, undefined);
  assert.equal(r.street, false);
  assert.deepEqual(
    r.missing.map((m) => m.kind),
    ['area'],
  );
});
test('the street is found here too when its number is not known', () => {
  const streets = { 'Oak Trace': [1, 2, 0], 'Oak Trail Northeast': [9, 9, 0] };
  assert.deepEqual(
    streetsFor('12 oak trce', streets).map((r) => [r.title, r.point]),
    [['Oak Trace', [1, 2, 0]]],
  );
  assert.match(streetsFor('12 oak trail', streets)[0].sub, /Number 12 is not on record/);
  assert.deepEqual(streetsFor('12 oak tr', streets), []);
  assert.deepEqual(streetsFor('oak trace', streets), []);
});
