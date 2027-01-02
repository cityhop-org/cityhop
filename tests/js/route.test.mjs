// The quickest way through a made-up town and across a county border, and who is asked for what.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { graphOf, metresFrom, ways } from '../../web/src/route-graph.ts';
import { finder, router as routerOf } from '../../web/src/route.ts';
import { USE, isRoads, isWaysSquare, partOf } from '../../web/src/ways-file.ts';

const router = (source, make, rest) => routerOf(source, finder(make, rest));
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
    size: 1024,
    x: steps(names.map((n) => nodes[n][0])),
    y: steps(names.map((n) => nodes[n][1])),
    from: steps(rows.map((r) => r[0])),
    to: rows.map((r) => r[1]),
    more: rows.map((r) => r[2]),
    road: rows.map((r) => r[3]),
    use: rows.map((r) => r[4]),
    seam: [[], []],
    edge: edge.map(([n, lat, lon]) => [names.indexOf(n), lat, lon]),
  };
  assert.ok(isWaysSquare(file));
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
test('one search finds the way from many homes to one place, also along one-way streets', () => {
  const g = graphOf([town(SQUARE, [['a', 'b', 'residential', ONE_WAY], ...ROUND.slice(1)])]),
    homes = [
      [50, 0],
      [350, 0],
      [400, 200],
    ],
    work = [0, 200],
    each = homes.map((h) => metres(ways(g, 'drive', h, [work])[0])),
    all = ways(g, 'drive', work, homes, Infinity, true).map(metres);
  assert.deepEqual(all, each);
  assert.notDeepEqual(ways(g, 'drive', work, homes).map(metres), each, 'the way from there is another one');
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
test('an airport with closed roads: one parks outside and walks the rest', () => {
  const file = town({ a: [0, 0], b: [3000, 0], c: [3000, 300], d: [3200, 300] }, [
    ['a', 'b'],
    ['c', 'd', 'service'],
  ]);
  const w = go(file, 'drive', [0, 0], [3100, 310]);
  assert.ok(w.metres > 3200 && w.metres < 3400, `${w.metres}`);
  assert.ok(w.seconds > 3000 / (25 / 3.6) + 200, 'the walk takes its time');
  assert.equal(go(file, 'walk', [0, 0], [3100, 310]), null, 'someone on foot would know of the fence');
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
  assert.equal(ways(graphOf(counties(false)), 'walk', [from[0], 300], [to])[0], null);
});

// A street of three pieces, cut in squares of 1000 m. The middle one begins in the west and ends in the east. numbers: of the crossings at
// the cut, in the whole county.
function squares(numbers = [1, 2]) {
  const head = { origin: ORIGIN, kinds: ['residential'], roads: [[0, 0]], size: 1000 },
    one = { more: [0], road: [0], use: [BOTH], edge: [] },
    two = { more: [0, 0], road: [0, 0], use: [BOTH, BOTH], edge: [] },
    west = { ...two, x: [200, 600, 700], y: [0, 0, 0], from: [0, 1], to: [1, 1], seam: [[2], [2]] },
    east = { ...one, x: [500, 400], y: [0, 0], from: [0], to: [1], seam: [[0], [numbers[1]]] };
  return { head, west, east };
}
test('a way goes on in the next square, and only where both know the crossing', () => {
  const { head, west, east } = squares(),
    parts = [partOf(head, [0, 0], west), partOf(head, [1, 0], east)],
    from = [200, 0],
    to = [1900, 0];
  assert.equal(metres(ways(graphOf(parts), 'walk', from, [to])[0]), 1700);
  const apart = partOf(head, [1, 0], squares([1, 7]).east);
  assert.equal(ways(graphOf([parts[0], apart]), 'walk', from, [to])[0], null);
  const other = { ...parts[1], origin: [43.0001, -79] };
  assert.equal(ways(graphOf([parts[0], other]), 'walk', from, [to])[0], null, 'the same number in another county');
});

// The main roads of a county: one from a to d. Small streets join at b and c, which only the squares know, and c has a crossing of its own.
const mainRoads = (o = {}) => ({
  ...{ origin: ORIGIN, kinds: ['primary', 'residential'], roads: [[0, 72]] },
  ...{ x: [0, 5000], y: [0, 0], from: [0], to: [1], more: [0], road: [0], use: [3], past: [2], apart: [], edge: [] },
  ...o,
});
const smallStreets = (x, from) =>
  partOf({ origin: ORIGIN, kinds: ['primary', 'residential'], roads: [[1, 0]], size: 1000 }, [0, 0], {
    ...{ x: [x, 0], y: [from, 100], from: [0], to: [1], more: [0], road: [0], use: [BOTH], seam: [[], []], edge: [] },
  });
test('a trip leaves the small streets for the main roads, and comes back to them', () => {
  assert.ok(isRoads(mainRoads()));
  const g = graphOf([smallStreets(0, 0), mainRoads(), smallStreets(5000, 0)]),
    [w] = ways(g, 'drive', [0, 100], [[5000, 100]]);
  assert.equal(metres(w), 5200);
  // 5000 m at 80% of 72 km/h, two crossings passed on the way, and two streets of 100 m at 25 km/h.
  assert.ok(Math.abs(w.seconds - (5000 / 16 + 2 * 0.5 + 200 / (25 / 3.6))) < 1.1, `${w.seconds}`);
});
test('a bridge over a street at the same metre is no way down', () => {
  const g = graphOf([smallStreets(0, 0), mainRoads({ apart: [1] }), smallStreets(5000, 0)]);
  assert.equal(ways(g, 'walk', [0, 100], [[5000, 100]])[0], null);
  const own = graphOf([mainRoads()]);
  assert.equal(ways(own, 'drive', [0, 0], [[5000, 0]])[0], null, 'nobody finds their own street by a main road alone');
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
// A county of one square that is large enough for all of it.
const county = (file, bytes = 1000) => ({
  ...{ origin: file.origin, kinds: file.kinds, roads: file.roads, size: 1e5 },
  ...{ i: [0], j: [0], bytes: [bytes] },
});
test('from a question to an answer, and each square is fetched once', async () => {
  const [west, east] = counties(),
    files = { 1: west, 2: east, 3: west },
    asked = [],
    w = await realWorker(),
    route = router(
      {
        index: async (code) => {
          asked.push(code);
          return files[code] ? county(files[code]) : null;
        },
        square: async (code, { i, j, at, bytes }) => {
          asked.push(`${code}/${i}_${j} ${at}+${bytes}`);
          return code === '3' ? new ArrayBuffer(3) : zipped(files[code]);
        },
      },
      () => w,
      10,
    ),
    lat = (metres) => 43 + metres / 111195,
    trip = { by: 'walk', from: [lat(300), -79.005], to: [[lat(3000), -78.995]], reach: 5000 };
  const [both, again] = await Promise.all([
    route({ ...trip, counties: ['1', '2'] }),
    route({ ...trip, counties: ['1', '2'] }),
  ]);
  assert.ok(both[0].metres > 4000 && both[0].metres < 4200);
  assert.deepEqual(again, both);
  assert.deepEqual(await route({ ...trip, counties: ['1'] }), [null], 'the other side is not in this county');
  assert.equal(await route({ ...trip, counties: ['9', '1'] }), null, 'no streets for the county we are in');
  assert.equal(await route({ ...trip, counties: ['1', '3'] }), null, 'a square that cannot be read leaves a hole');
  assert.equal(await route({ ...trip, from: [44, -79], counties: ['1'] }), null, 'no streets anywhere near');
  assert.deepEqual(asked.sort(), ['1', '1/0_0 0+1000', '2', '2/0_0 0+1000', '3', '3/0_0 0+1000', '9']);
});
// Answers each question by itself, with what it was asked.
const echo = (made) => () => {
  const w = {
    terminate: () => made.push('end'),
    postMessage: (q) => q.name === undefined && w.onmessage({ data: { id: q.id, ways: q.parts } }),
  };
  made.push('start');
  return w;
};
test('only the squares around the start are fetched, the closest first, and never too much', async () => {
  const side = 9, // squares of 1000 m, from the origin to the east
    index = (bytes) => ({
      ...{ origin: ORIGIN, kinds: [], roads: [], size: 1000 },
      ...{ i: Array(side).fill(1), j: Array(side).fill(0), bytes: Array(side).fill(bytes) },
    }),
    lon = (metres) => -79 + metres / (111195 * Math.cos((43 * Math.PI) / 180)),
    trip = { by: 'walk', from: [43, lon(4500)], to: [[43, -79]], counties: ['1'], reach: 1600 },
    ask = (bytes) =>
      router({ index: async () => index(bytes), square: async () => new ArrayBuffer(1) }, echo([]), 5)(trip);
  assert.deepEqual((await ask(1e3)).sort(), ['1/2_0', '1/3_0', '1/4_0', '1/5_0', '1/6_0']);
  const few = await ask(1e5);
  assert.equal(few.length, 2, 'at most 270 KB');
  assert.equal(few[0], '1/4_0');
});
test('nothing starts before the first question, and it ends after a rest', async () => {
  const made = [],
    index = { origin: ORIGIN, kinds: [], roads: [], size: 1e5, i: [0], j: [0], bytes: [1] },
    route = router({ index: async () => index, square: async () => new ArrayBuffer(1) }, echo(made), 5),
    trip = { by: 'walk', from: ORIGIN, to: [ORIGIN], counties: ['1'], reach: 10 };
  assert.deepEqual(made, []);
  await route(trip);
  await route(trip);
  assert.deepEqual(made, ['start']);
  await new Promise((ok) => setTimeout(ok, 30));
  assert.deepEqual(made, ['start', 'end']);
  await route(trip);
  assert.equal(made.length, 3);
});
test('a worker that fails or cannot be made, and files that do not come', async () => {
  const index = { origin: ORIGIN, kinds: [], roads: [], size: 1e5, i: [0], j: [0], bytes: [1] },
    good = { index: async () => index, square: async () => new ArrayBuffer(1) },
    trip = { by: 'walk', from: ORIGIN, to: [ORIGIN], counties: ['1'], reach: 10 },
    broken = { terminate() {}, postMessage: () => broken.onerror() };
  assert.equal(await router(good, () => broken)(trip), null);
  const none = () => {
    throw Error('no workers');
  };
  assert.equal(await router(good, none)(trip), null);
  for (const what of ['index', 'square']) {
    let tries = 0;
    const route = router(
      {
        ...good,
        [what]: async (...args) => {
          if (!tries++) throw Error('offline');
          return good[what](...args);
        },
      },
      echo([]),
      5,
    );
    assert.equal(await route(trip), null);
    assert.deepEqual(await route(trip), ['1/0_0'], `the ${what} is asked for again after a failure`);
  }
});
