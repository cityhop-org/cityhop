// Real walks to what is nearby: who is asked, which place wins, and when the guess stays.
import './fake-canvas.mjs';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { quickestOf, timeOf, walksTo } from '../../web/src/walks.ts';
import { graphOf, metresFrom, ways } from '../../web/src/route-graph.ts';
import { isWays } from '../../web/src/ways-file.ts';

const goal = (far, county = '') => ({ x: far, y: 0, far, county }),
  place = (x, y) => [x / 1e5, y / 1e5],
  minutes = (n) => ({ seconds: n * 60, metres: n * 80 });
// Asks with made-up answers, and gives back what was asked too.
async function walk(goals, answer, code = '36029') {
  const ask = mock.fn(async () => answer);
  return [await walksTo(code, [0, 0], goals, ask, place), ask.mock.calls.map((c) => c.arguments[0])];
}

test('a walk along the streets is no guess, and is told to the minute', () => {
  assert.deepEqual(timeOf(900, minutes(13.4)), { min: 13, by: 'walk', guess: false });
  assert.deepEqual(timeOf(900), { min: 15, by: 'walk', guess: true });
  assert.deepEqual(timeOf(60, { seconds: 10, metres: 12 }), { min: 1, by: 'walk', guess: false });
  assert.equal(timeOf(10, minutes(4)), null, 'right here');
});
test('a long way round becomes a drive of that length, and so does no way at all', () => {
  assert.deepEqual(timeOf(300, minutes(40)), { min: 6, by: 'drive', guess: true });
  assert.deepEqual(timeOf(300, null), { min: 1, by: 'drive', guess: true });
});
test('only what is close enough to walk to is asked for', async () => {
  const near = goal(500),
    far = goal(1700),
    here = goal(5),
    [found, asked] = await walk([near, far, here], [minutes(7)]);
  assert.deepEqual([...found], [[near, minutes(7)]]);
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0], { by: 'walk', from: [0, 0], to: [[0.005, 0]], counties: ['36029'], most: 3600 });
  const [none, silent] = await walk([far, here], []);
  assert.equal(none, null);
  assert.equal(silent.length, 0, 'nothing is fetched for that');
});
test('the streets of the county next door come too when a place is there, and of two at most', async () => {
  const goals = ['1', '2', '2', '3', '3', '3', '36029', ''].map((c, i) => goal(100 + i, c)),
    [found, asked] = await walk(goals, [null, minutes(1), null, minutes(1), minutes(1), minutes(1), null, null]);
  assert.deepEqual(asked[0].counties, ['36029', '3', '2']);
  assert.ok(
    !found.has(goals[0]) && !found.has(goals[2]),
    'no way to another county may mean that its streets are not here',
  );
  assert.ok(found.get(goals[6]) === null && found.get(goals[7]) === null);
});
test('without streets there are no walks', async () => {
  assert.equal((await walk([goal(500)], null))[0], null);
  const fails = async () => {
    throw Error('offline');
  };
  assert.equal(await walksTo('36029', [0, 0], [goal(500)], fails, place), null);
});
test('someone who saves data keeps the guess', async (t) => {
  const was = Object.getOwnPropertyDescriptor(navigator, 'connection');
  Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
  t.after(() => (was ? Object.defineProperty(navigator, 'connection', was) : delete navigator.connection));
  const [found, asked] = await walk([goal(500)], [minutes(7)]);
  assert.equal(found, null);
  assert.equal(asked.length, 0);
});
test('the quickest walk wins, and the closest where nobody knows', () => {
  const a = goal(100),
    b = goal(200),
    c = goal(300);
  assert.equal(quickestOf([a, b, c], null), a);
  assert.equal(
    quickestOf(
      [a, b, c],
      new Map([
        [a, minutes(30)],
        [b, null],
        [c, minutes(5)],
      ]),
    ),
    c,
  );
  assert.equal(
    quickestOf(
      [a, b],
      new Map([
        [a, null],
        [b, null],
      ]),
    ),
    a,
  );
  const here = goal(3);
  assert.equal(quickestOf([here, b], new Map([[b, minutes(3)]])), here);
});
test('the streets of New York are there: the Empire State Building to Grand Central', () => {
  const file = JSON.parse(gunzipSync(readFileSync(new URL('../../public-data/nyc/ways.json.gz', import.meta.url))));
  assert.ok(isWays(file));
  const index = JSON.parse(gunzipSync(readFileSync(new URL('../../public-data/nyc/index.json.gz', import.meta.url))));
  assert.deepEqual(file.origin, index.origin, 'both measure from the same place');
  const g = graphOf([file]),
    at = (spot) => metresFrom(g.origin, spot),
    [w] = ways(g, 'walk', at([40.7484, -73.9857]), [at([40.7527, -73.9772])]);
  assert.ok(w.metres > 850 && w.metres < 1300, `${w.metres} m`);
});
