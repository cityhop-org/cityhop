// 60 real trips between public places, half of them across a county border, against another route finder. See tests/fixtures/ways/trips.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { graphOf, metresFrom, ways } from '../../web/src/route-graph.ts';
import { streetsOf } from '../../tools/ways-read.mjs';

const at = (name) => new URL(`../fixtures/ways/${name}`, import.meta.url).pathname,
  { trips } = JSON.parse(readFileSync(at('trips.json'))),
  graphs = new Map();
const graph = (...codes) => {
  const k = codes.join();
  if (!graphs.has(k)) graphs.set(k, graphOf(codes.flatMap((code) => streetsOf(at(`${code}.ways`)).parts)));
  return graphs.get(k);
};
const off = (is, should) => Math.abs(is / should - 1);

// far: how much of the distance or time it may be off, for `of` of the 20 trips.
for (const [by, far, of] of [
  ['walk', 0.1, 18],
  ['bike', 0.15, 18],
  ['drive', 0.25, 18],
])
  test(`${by}: distance and time are close to those of OSRM`, () => {
    const mine = trips
      .filter((t) => t[0] === by)
      .map(([, a, b, lat, lon, toLat, toLon, seconds, metres]) => {
        const g = graph(a, b),
          [w] = ways(g, by, metresFrom(g.origin, [lat, lon]), [metresFrom(g.origin, [toLat, toLon])]);
        assert.ok(w, `no way from ${lat},${lon} to ${toLat},${toLon}`);
        return [off(w.metres, metres), off(w.seconds, seconds)];
      });
    assert.equal(mine.length, 20);
    for (const [i, what] of ['distance', 'time'].entries())
      assert.ok(mine.filter((m) => m[i] <= far).length >= of, `${what}: ${mine.map((m) => m[i].toFixed(2)).join(' ')}`);
  });
