// The quickest way through a made-up town and across a county border, and who is asked for what.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { graphOf, metresFrom, ways } from '../../web/src/route-graph.ts';
import { router } from '../../web/src/route.ts';
import { USE, isWays } from '../../web/src/ways-file.ts';

const BOTH = USE.car | USE.carBack | USE.bike | USE.bikeBack | USE.foot,
  ONE_WAY = USE.car | USE.bike | USE.foot,
  PRIVATE = BOTH | USE.carPrivate | USE.footPrivate,
  ORIGIN = [43, -79];
const steps = (l) => l.map((v, i) => v - (i ? l[i - 1] : 0));
// nodes: {name: [x, y]}, streets: [from, to, kind, use, limit, more]
function town(nodes, streets, { origin = ORIGIN, edge = [] } = {}) {
  const names = Object.keys(nodes),
    kinds = [...new Set(streets.map((s) => s[2] ?? 'residential'))],
    roads = [],
    rows = streets
      .map(([a, b, kind = 'residential', use = BOTH, limit = 0, more = 0]) => {
        roads.push([kinds.indexOf(kind), limit]);
        const i = names.indexOf(a),
          j = names.indexOf(b);
        assert.ok(i < j, `${a} comes before ${b}`);
        return [i, j - i, more, roads.length - 1, use];
      })
      .sort((a, b) => a[0] - b[0]);
  const file = {
    origin,
    kinds,
    roads,
    x: steps(names.map((n) => nodes[n][0])),
    y: steps(names.map((n) => nodes[n][1])),
    from: steps(rows.map((r) => r[0])),
    to: rows.map((r) => r[1]),
    more: rows.map((r) => r[2]),
    road: rows.map((r) => r[3]),
    use: rows.map((r) => r[4]),
    edge: edge.map(([n, lat, lon]) => [names.indexOf(n), lat, lon]),
  };
  assert.ok(isWays(file));
  return file;
}
const go = (file, by, from, to, most) => ways(graphOf([file].flat()), by, from, [to], most)[0];
const metres = (w) => w && Math.round(w.metres);

// A square of streets, 400 m a side.
const SQUARE = { a: [0, 0], b: [400, 0], c: [400, 400], d: [0, 400] },
  ROUND = [
    ['a', 'b'],
    ['b', 'c'],
    ['c', 'd'],
    ['a', 'd'],
  ];

test('the way goes along the streets, and its line too', () => {
  const w = go(town(SQUARE, ROUND), 'walk', [0, 100], [400, 300]);
  assert.equal(metres(w), 800);
  assert.ok(w.seconds > 595 && w.seconds < 620, `${w.seconds}`); // 80 metres a minute
  const line = [0, 100, 0, 0, 400, 0, 400, 300],
    other = [0, 100, 0, 400, 400, 400, 400, 300];
  assert.ok(
    [line, other].some((l) => l.join() === w.line.join()),
    w.line.join(),
  );
});
test('a bend counts with its real length', () => {
  const w = go(town({ a: [0, 0], b: [400, 0] }, [['a', 'b', 'path', USE.foot, 0, 100]]), 'walk', [0, 0], [400, 0]);
  assert.equal(metres(w), 500);
});
test('a one-way street is one way for cars and bicycles, and not for feet', () => {
  const file = town(SQUARE, [['a', 'b', 'residential', ONE_WAY], ...ROUND.slice(1)]);
  for (const by of ['drive', 'bike']) {
    assert.equal(metres(go(file, by, [50, 0], [350, 0])), 300);
    assert.equal(metres(go(file, by, [350, 0], [50, 0])), 1300);
  }
  assert.equal(metres(go(file, 'walk', [350, 0], [50, 0])), 300);
});
test('a bridge is not a crossing', () => {
  const file = town({ a: [0, 0], b: [200, -100], c: [200, 100], d: [400, 0] }, [
    ['a', 'd'],
    ['b', 'c', 'primary'],
  ]);
  assert.equal(go(file, 'walk', [0, 0], [200, 100]), null);
});
test('nobody walks on a motorway, and nobody drives on a path', () => {
  const file = town({ a: [0, 0], b: [1000, 0], c: [0, 10] }, [
    ['a', 'b', 'motorway', USE.car | USE.carBack],
    ['a', 'c'],
  ]);
  assert.equal(go(file, 'walk', [0, 10], [1000, 0], 3600)?.metres > 900, true); // not along it: from the nearest street on foot
  assert.equal(metres(go(file, 'drive', [0, 0], [1000, 0])), 1000);
  const path = town({ a: [0, 0], b: [500, 0] }, [['a', 'b', 'path', USE.foot]]);
  assert.equal(go(path, 'drive', [0, 0], [500, 0]), null);
});
test('a faster road is worth a detour', () => {
  const file = town({ a: [0, 0], b: [0, 500], c: [4000, 500], d: [4000, 0] }, [
    ['a', 'd', 'residential', BOTH, 40],
    ['a', 'b', 'primary', BOTH, 100],
    ['b', 'c', 'primary', BOTH, 100],
    ['c', 'd', 'primary', BOTH, 100],
  ]);
  assert.equal(metres(go(file, 'drive', [0, 0], [4000, 0])), 5000);
  assert.equal(metres(go(file, 'walk', [0, 0], [4000, 0])), 4000);
});
test('a private street is for those who live there, unless there is no other way', () => {
  const short = { a: [0, 0], b: [0, 1000], c: [500, 1000], d: [500, 0] },
    around = [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
    ],
    gated = ['a', 'd', 'service', PRIVATE],
    file = town(short, [gated, ...around]);
  assert.equal(metres(go(file, 'drive', [0, 500], [500, 500])), 1500); // not through
  assert.equal(metres(go(file, 'drive', [250, 0], [500, 500])), 750); // from there
  assert.equal(metres(go(file, 'walk', [0, 500], [250, 0])), 750); // to there
  const only = town(short, [gated, around[0], around[2]]);
  assert.equal(metres(go(only, 'drive', [0, 500], [500, 500])), 1500);
});
test('what is only too far is not reached by a jump', () => {
  // Two banks of a river 40 m wide, with a bridge 3 km away.
  const file = town({ a: [0, 0], b: [3000, 0], c: [3000, 40], d: [0, 40] }, [
    ['a', 'b'],
    ['b', 'c'],
    ['c', 'd'],
  ]);
  assert.equal(metres(go(file, 'walk', [0, -30], [0, 70])), 6100);
  assert.equal(go(file, 'walk', [0, -30], [0, 70], 3600), null);
});
test('the walk from the door to the street counts, and far from any street there is no way', () => {
  const file = town(SQUARE, ROUND);
  assert.equal(metres(go(file, 'walk', [100, -40], [300, -40])), 280);
  assert.equal(go(file, 'walk', [100, -1100], [300, 0]), null);
  assert.equal(metres(go(file, 'walk', [100, 0], [100, 0])), 0);
});
test('many places at once give what each gives alone, and a limit leaves out the far ones', () => {
  const file = town(SQUARE, ROUND),
    g = graphOf([file]),
    to = [
      [400, 300],
      [0, 90],
      [5000, 5000],
      [200, 400],
    ];
  for (const by of ['walk', 'bike', 'drive'])
    assert.deepEqual(
      ways(g, by, [0, 100], to).map((w) => w?.seconds.toFixed(3)),
      to.map((t) => ways(g, by, [0, 100], [t])[0]?.seconds.toFixed(3)),
    );
  assert.deepEqual(
    ways(g, 'walk', [0, 100], to, 120).map((w) => !!w),
    [false, true, false, false],
  );
  assert.deepEqual(ways(g, 'walk', [0, 100], []), []);
});
test('a town without streets', () => {
  assert.equal(go(town({}, []), 'walk', [0, 0], [10, 0]), null);
});

// The same border street in two counties that measure from different places. West has a side street to w, east has one to e.
const spot = (lat, lon) => [Math.round(lat * 1e7), Math.round(lon * 1e7)],
  LEFT = [43, -79.005],
  RIGHT = [43, -78.995],
  EAST = [43.02, -78.95];
function counties(joined = true) {
  const local = (origin, p) => metresFrom(origin, p).map(Math.round),
    edge = joined
      ? [
          ['l', ...spot(...LEFT)],
          ['r', ...spot(...RIGHT)],
        ]
      : [],
    l = local(ORIGIN, LEFT),
    [x, y] = local(EAST, RIGHT);
  return [
    town(
      { l, r: local(ORIGIN, RIGHT), w: [l[0], 300] },
      [
        ['l', 'r'],
        ['l', 'w'],
      ],
      { edge },
    ),
    town(
      { l: local(EAST, LEFT), r: [x, y], e: [x, y + 3000] },
      [
        ['l', 'r'],
        ['r', 'e'],
      ],
      { origin: EAST, edge },
    ),
  ];
}
test('a way goes on in the next county', () => {
  const g = graphOf(counties()),
    from = metresFrom(ORIGIN, [43, -79.005]),
    to = metresFrom(ORIGIN, [43 + 3000 / 111195, -78.995]),
    [w] = ways(g, 'drive', [from[0], 300], [to]),
    straight = Math.hypot(...[0, 1].map((i) => metresFrom(ORIGIN, RIGHT)[i] - metresFrom(ORIGIN, LEFT)[i]));
  assert.ok(Math.abs(w.metres - 3300 - straight) < 10, `${w.metres} for ${3300 + straight}`);
  assert.equal(ways(graphOf(counties(false)), 'drive', [from[0], 300], [to])[0], null);
});

// The worker itself, without a thread: what it says goes straight back.
const zipped = (file) => {
  const b = gzipSync(JSON.stringify(file));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
async function realWorker() {
  const w = { terminate() {}, postMessage: (data) => globalThis.onmessage({ data: structuredClone(data) }) };
  globalThis.onmessage = null;
  globalThis.postMessage = (data) => w.onmessage({ data });
  await import(`../../web/src/route-worker.ts?${Math.random()}`);
  return w;
}
test('from a question to an answer, and each file is fetched once', async () => {
  const [west, east] = counties().map(zipped),
    asked = [],
    w = await realWorker(),
    route = router(
      async (code) => {
        asked.push(code);
        return { 1: west, 2: east, 3: new ArrayBuffer(3) }[code] ?? null;
      },
      () => w,
      10,
    ),
    trip = { by: 'walk', from: [43 + 300 / 111195, -79.005], to: [[43 + 3000 / 111195, -78.995]] };
  const [both, again] = await Promise.all([
    route({ ...trip, counties: ['1', '2'] }),
    route({ ...trip, counties: ['1', '2'] }),
  ]);
  assert.ok(both[0].metres > 4000 && both[0].metres < 4200);
  assert.deepEqual(again, both);
  assert.deepEqual(await route({ ...trip, counties: ['1'] }), [null], 'the other side is not in this file');
  assert.equal(await route({ ...trip, counties: ['9', '1'] }), null, 'no file for the county we are in');
  assert.equal(await route({ ...trip, counties: ['3'] }), null, 'a file that cannot be read');
  assert.deepEqual(asked, ['1', '2', '9', '3']);
});
test('nothing starts before the first question, and it ends after a rest', async () => {
  let made = 0,
    ended = 0;
  const route = router(
    async () => null,
    () => {
      made++;
      const w = { terminate: () => ended++, postMessage: ({ id }) => w.onmessage({ data: { id, ways: [null] } }) };
      return w;
    },
    5,
  );
  const trip = { by: 'walk', from: [0, 0], to: [[0, 0]], counties: ['1'] };
  assert.equal(made, 0);
  await route(trip);
  await route(trip);
  assert.deepEqual([made, ended], [1, 0]);
  await new Promise((ok) => setTimeout(ok, 30));
  assert.equal(ended, 1);
  await route(trip);
  assert.equal(made, 2);
});
test('a worker that fails or cannot be made, and a file that does not come', async () => {
  const trip = { by: 'walk', from: [0, 0], to: [[0, 0]], counties: ['1'] };
  const broken = { terminate() {}, postMessage: () => broken.onerror() };
  assert.equal(
    await router(
      async () => null,
      () => broken,
    )(trip),
    null,
  );
  const none = () => {
    throw Error('no workers');
  };
  assert.equal(await router(async () => null, none)(trip), null);
  let tries = 0;
  const w = { terminate() {}, postMessage: ({ id }) => w.onmessage({ data: { id, ways: null } }) },
    route = router(
      async () => {
        tries++;
        throw Error('offline');
      },
      () => w,
      5,
    );
  await route(trip);
  await route(trip);
  assert.equal(tries, 2, 'asked again after a failure');
});
