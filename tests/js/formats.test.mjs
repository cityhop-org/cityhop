// What happens to map files that are broken: what is left out, what is refused, and that the real ones pass untouched.
import './fake-canvas.mjs';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import * as T from '../../web/vendor/three.module.min.js';
import * as F from '../../web/src/formats.ts';
import { isDistricts } from '../../web/src/districts.ts';
import { isZones } from '../../web/src/school-zones.ts';
import { isEthnicity, isPeople } from '../../web/src/people.ts';
import { isOriginsFile } from '../../web/src/origins-file.ts';
import { isPartsFile } from '../../web/src/parts-file.ts';
import { unzip } from '../../web/src/net.ts';
import { build } from '../../web/src/tile-mesh.ts';
import { refine } from '../../web/src/buildings/detail.ts';
import { buildings } from '../../web/src/homes.ts';
import { solids } from '../../web/src/walls.ts';
import { measured } from '../../web/src/square.ts';

const HOUSE = [60, 1, 0x777777, [1000, 1000, 100, 0, 0, 100, -100, 0]],
  ROW = [90, 2, 0x777777, [2000, 2000, 300, 110, 0.5, 1]],
  SHOP = [50, 3, 0x777777, [3000, 1000, 200, 0, 0, 200, -200, 0], [[305, 105, 'Made-up Cafe', 'cafe']]],
  CHURCH = [120, 4, 0x777777, [1000, 3000, 200, 0, 0, 300, -200, 0], 'church', 'Made-up Church', []],
  square = () =>
    structuredClone({
      base: 100,
      h: Array(1089).fill(0),
      b: [HOUSE, ROW, SHOP, CHURCH],
      r: [
        [80, 0, 0, [0, 500, 5120, 0]],
        [80, 1, 0, [500, 0, 0, 5120]],
      ],
      names: ['Made-up Street', ''],
      p: [[305, 105, 'Made-up Cafe', 'cafe']],
      t: [10, 10, 20, 20],
      w: '1000',
      y: [1950, 0, 1980, 1900],
      s: [[2, 3, [['2B', 2, 500, '2026-07']]]],
      v: [[105, 105, 400, 1950, 3, 1, '1 Made-up Street']],
      g: [['gate', 50, 50, 0, 6]],
    });
// Opens a file the way the game does. JSON.stringify makes null of Infinity, so that one is written by hand.
const open = (is, x) => {
  const b = gzipSync(JSON.stringify(x).replaceAll('"1e999"', '1e999'));
  return unzip(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), is, 'made-up file');
};
const quietly = async (f) => {
  const warn = mock.method(console, 'warn', () => {});
  try {
    return [await f(), warn.mock.callCount()];
  } finally {
    warn.mock.restore();
  }
};
const refused = (is, x) => assert.rejects(open(is, x), /not in the format/);
// The file is not right as it is, and this is what the game gets.
async function becomes(is, x, want) {
  assert.equal(is(JSON.parse(JSON.stringify(x))), false);
  const [got, warned] = await quietly(() => open(is, x));
  assert.equal(is(got), true);
  assert.equal(warned, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(got)), want);
}
const spoiled = (make, spoil) => {
  const x = make();
  spoil(x);
  return x;
};

test('a good square comes through as it is, without a word', async () => {
  const [got, warned] = await quietly(() => open(F.isSquare, square()));
  assert.deepEqual(got, square());
  assert.equal(warned, 0);
});
test('a square without all of its ground is refused', async () => {
  await refused(
    F.isSquare,
    spoiled(square, (o) => o.h.pop()),
  ); // 1088 heights: the renderer reads 1089
  for (const spoil of [
    (o) => o.h.push(0),
    (o) => (o.h[5] = null),
    (o) => (o.h[5] = '1e999'),
    (o) => (o.h[5] = 1e30),
    (o) => (o.base = '1e999'),
    (o) => delete o.b,
    (o) => delete o.r,
    (o) => (o.names = [1]),
  ])
    await refused(F.isSquare, spoiled(square, spoil));
});
test('a height that is wrong in the source is strange, but real', () => {
  assert.ok(F.isSquare({ ...square(), base: -195253 }));
});
const EMPTY = [0, 0, 0, []];
for (const [what, n, spoil] of [
  ['an outline with half a point', 0, (b) => b[3].pop()],
  ['a wall of a hundred kilometres', 0, (b) => (b[3][2] = 1e6)],
  ['an endless wall', 0, (b) => (b[3][2] = '1e999')],
  ['a kind nobody knows', 0, (b) => (b[1] = 5)],
  ['a row without a size', 1, (b) => (b[3] = [2000, 2000])],
  ['a row with no length', 1, (b) => (b[3][2] = 0)],
  ['a row with its garages nowhere', 1, (b) => (b[3][5] = 0)],
  ['a row of too many homes', 1, (b) => b[3].push(1e9)],
  ['a place without an outline', 3, (b) => (b[3] = [])],
  ['a place without a type', 3, (b) => (b[4] = null)],
])
  test(`a building with ${what} leaves an empty spot`, () => {
    const want = square();
    want.b[n] = EMPTY;
    return becomes(
      F.isSquare,
      spoiled(square, (o) => spoil(o.b[n])),
      want,
    );
  });
for (const [what, at, bad, want] of [
  ['no height', 0, null, 60],
  ['a height of -3 m', 0, -30, 60],
  ['a height of 3,285 m', 0, 32850, 60],
  ['a colour that is none', 2, 0x1000000, 0x808080],
  ['half a colour', 2, 0.5, 0x808080],
])
  test(`a building with ${what} gets a usual one`, () => {
    const set = (v) => spoiled(square, (o) => (o.b[2][at] = v));
    return becomes(F.isSquare, set(bad), set(want));
  });
test('a bad sign goes, and its building stays', async () => {
  for (const n of [2, 3]) {
    const want = square();
    await becomes(
      F.isSquare,
      spoiled(square, (o) => o.b[n][n === 2 ? 4 : 6].push([1, 'a'])),
      want,
    );
  }
});
for (const [what, spoil, mend] of [
  ['a road with half a point goes', (o) => o.r[1][3].pop(), (o) => o.r.pop()],
  ['a road that is wider than any goes', (o) => (o.r[1][0] = 1e6), (o) => o.r.pop()],
  ['a road that never ends goes', (o) => (o.r[1][3][3] = 1e9), (o) => o.r.pop()],
  ['a road with a name that is not on the list has none', (o) => (o.r[0][1] = 2), (o) => (o.r[0][1] = 1)],
  ['trees with half a tree go', (o) => o.t.pop(), (o) => (o.t = [])],
  ['trees outside the square go', (o) => (o.t[0] = 256), (o) => (o.t = [])],
  ['walls for other buildings go', (o) => (o.w = '100'), (o) => delete o.w],
  ['years for other buildings go', (o) => o.y.push(1), (o) => delete o.y],
  ['flats in a building that is not there go', (o) => (o.s[0][0] = 4), (o) => (o.s = [])],
  ['flats in a building without floors go', (o) => (o.s[0][1] = 0), (o) => (o.s = [])],
  ['flats sold in no month go', (o) => (o.s[0][2][0][3] = '2026-13'), (o) => (o.s = [])],
  ['a tax record without a spot goes', (o) => (o.v[0][1] = null), (o) => (o.v = [])],
  ['a shop without a name goes', (o) => o.p.push([1, 2]), () => {}],
  ['a gate without a width goes', (o) => o.g[0].pop(), (o) => (o.g = [])],
])
  test(what, () => becomes(F.isSquare, spoiled(square, spoil), spoiled(square, mend)));
test('a name for roads without one is added when the square has none', async () => {
  const o = square();
  o.names = ['Made-up Street'];
  await becomes(F.isSquare, o, square());
});
test('a square with an empty spot can be drawn, clicked and ridden into', async () => {
  const [o] = await quietly(() =>
      open(
        F.isSquare,
        spoiled(square, (o) => o.b[0][3].pop()),
      ),
    ),
    t = { i: 0, j: 0 },
    g = build(t, o, new T.Texture());
  for (let n = 0; n < 20; n++) refine(new Map([['0_0', t]]), { x: 105, y: 105, z: 0 });
  let corners = 0;
  g.traverse((q) => {
    for (const v of q.geometry?.attributes.position?.array ?? []) {
      corners++;
      assert.ok(Number.isFinite(v));
    }
  });
  assert.ok(corners > 3267);
  assert.deepEqual(
    [...new Set(t.items.map((q) => q.n))].sort((a, b) => a - b),
    [1, 2, 3],
  );
  assert.ok(solids(t).size > 0);
  assert.ok(buildings(t).length > 3);
});

const roofs = (...list) => ({ squares: { '0_0': [2, [30, 0], [392, 0], 7], '0_1': list } });
for (const [what, ...list] of [
  ['more heights than buildings', 2, [30, 0, 40], [392, 0], 7],
  ['fewer roofs than buildings', 2, [30, 0], [392], 7],
  ['a height below zero', 2, [-30, 0], [392, 0], 7],
  ['a roof that is no code', 2, [30, 0], [392, null], 7],
])
  test(`measured roofs with ${what} go, and those of other squares stay`, () =>
    becomes(F.isRoofsFile, roofs(...list), { squares: { '0_0': [2, [30, 0], [392, 0], 7] } }));
test('measured roofs are not put on a square with another number of buildings', () =>
  quietly(() => {
    const o = square();
    assert.equal(measured(o, [3, [30, 30, 30], [0, 0, 0]]), false);
    assert.deepEqual(o, square());
  }));
test('a photo without three bytes of colour a building goes', async () => {
  const good = [0, 12, 900, 7];
  for (const bad of [
    [0, 13, 900],
    [-1, 12, 900],
    [0.5, 12, 900],
    [0, 12],
  ])
    await becomes(F.isPhotosFile, { squares: { a: good, b: bad } }, { squares: { a: good } });
});
test('water with half a point or of a kind nobody knows goes', async () => {
  const lake = [0, [0, 0, 9, 0, 9, 9]];
  for (const bad of [
    [0, [0, 0, 9]],
    [4, [0, 0, 9, 0, 9, 9]],
    [3, [0]],
    [0, [0, null]],
  ])
    await becomes(
      F.isWaterFile,
      { squares: { '0_0': [lake, bad], '0_1': [lake] } },
      { squares: { '0_0': [lake], '0_1': [lake] } },
    );
});
test('a home sold in no month goes', () => {
  const sale = (month) => [1, 2, 300, month, 0, '1 Made-up Street'];
  return becomes(
    F.isSoldFile,
    { newest: '2026-07', squares: { '0_0': [sale('2026-07'), sale('July'), sale('2026-00')] } },
    { newest: '2026-07', squares: { '0_0': [sale('2026-07')] } },
  );
});
const county = () => ({ name: 'Made-up', state: 'KS', origin: [38, -97], bytes: 9, squares: { '0_0': [0, 5, 4] } });
test('a county keeps the squares it can find', async () => {
  for (const bad of [{ '0_1': [-1, 5, 4] }, { '0_1': [0, 5] }, { here: [0, 5, 4] }])
    await becomes(F.isCounty, { ...county(), squares: { ...county().squares, ...bad } }, county());
  await refused(F.isCounty, { ...county(), origin: [90, 0] });
  await refused(F.isCounty, { ...county(), origin: [38] });
});
const town = () => ({
  tiles: ['0_0'],
  streets: { 'Made-up Street': [1, 2, 0] },
  origin: [38, -97],
  zips: { '00000': [[0, 0, 9, 0, 9, 9]] },
});
test('a town keeps the squares, streets and zip codes that are right', () =>
  becomes(
    F.isIndex,
    {
      ...town(),
      tiles: ['0_0', 'x'],
      streets: { ...town().streets, Nowhere: [1] },
      zips: { ...town().zips, '00001': [[0, 0, 9]] },
      start: [1],
    },
    town(),
  ));
const RING = [0, 0, 9, 0, 0, 9],
  map = () => ({
    town: '',
    main: [RING],
    side: [],
    counties: [['Made-up', [1, 1], [RING]]],
    cities: [],
  }),
  prices = () => ({ zips: { '00000': { value: 1 } }, month: '2026-07', years: '2024', areas: [[1, null, [RING]]] });
test('the small map keeps its other lines, but not without the county it is of', async () => {
  const o = map();
  o.main.push([1, 2, 3]);
  o.cities.push(['Made-up City', [1], [RING]]);
  await becomes(F.isMap, o, map());
  await refused(F.isMap, { ...map(), counties: [] });
  await refused(F.isMap, { ...map(), counties: [['Made-up', [1, 1], [[1]]], ...map().counties] });
});
test('bad prices do not take the small map and the zip codes along', async () => {
  const all = { zips: { '00000': [RING] }, map: map() };
  await becomes(F.isAround, { ...all, prices: { month: 1 } }, all);
  const o = prices();
  o.areas.push([1, 2, [[1]]]);
  await becomes(F.isAround, { ...all, prices: o }, { ...all, prices: prices() });
});
test('house numbers come in sevens, on the left or the right', async () => {
  const good = ['Made-up Street', '00000', [1, 98, 0, 0, 0, 90, 0]];
  for (const numbers of [
    [1, 98, 0, 0, 0, 90],
    [1, 98, 2, 0, 0, 90, 0],
    [1, 98, 0, 0, 0, 90, null],
  ])
    await becomes(F.isHouses, [good, ['Nowhere', '00000', numbers]], [good]);
});
test('a town or zip code in a county that is not on the list goes', () => {
  const good = {
    towns: [['Made-up', 'KS', '20001', 38, -97]],
    zips: { '00000': ['20001', 38, -97] },
    counties: { 20001: 'Made-up County, KS' },
  };
  return becomes(
    F.isUsPlaces,
    {
      ...good,
      towns: [...good.towns, ['Nowhere', 'KS', '20999', 38, -97]],
      zips: { ...good.zips, '00001': ['20999', 38, -97] },
    },
    good,
  );
});
test('names and streets keep what is right', async () => {
  const spots = { 'Made-up Park': [1, 2, 0] };
  await becomes(F.isPlaces, { ...spots, Nowhere: [1] }, spots);
  await becomes(F.isFind, { places: spots, streets: { Nowhere: [1] } }, { places: spots, streets: {} });
  const names = { '': 4, 'Made-up Park': [['20001', 1, 2, 0]] },
    rows = { 'Made-up St': [['20001', '00000', 1, 99]] };
  await becomes(F.isNamePiece, { ...names, Nowhere: [['20001', 1]] }, names);
  await becomes(F.isStreetPiece, { ...rows, Nowhere: [['20001', '00000', 1]] }, rows);
});
test('an object of a type that is not on the list goes', async () => {
  const file = (...list) => ({ source: '', url: '', licence: '', types: ['light'], squares: { '0_0': list } });
  for (const bad of [
    [1, 5, 5, 0],
    [0, 5, 5],
    [-1, 5, 5, 0],
    [0.5, 5, 5, 0],
  ])
    await becomes(F.isObjects, file([0, 5, 5, 0], bad), file([0, 5, 5, 0]));
});
test('a park without a point on its edge goes', async () => {
  const good = [1, 2, 'Made-up Park', 0, RING],
    file = (...park) => ({ updated: '2026-07-01', kinds: { park } });
  for (const edge of [[], [1], [1, null]]) await becomes(F.isNear, file(good, [1, 2, '', 0, edge]), file(good));
});
test('a bad record does not take its layer along, nor a bad layer the others', () => {
  const text = {
      id: 'a',
      name: '',
      about: '',
      source: '',
      url: '',
      license: '',
      updated: '',
      updated_by: '',
      on: true,
    },
    good = { ...text, records: [[1, 2, '', '']] };
  return becomes(
    F.isLayers,
    [
      { ...text, records: [[1, 2, '', ''], [1]] },
      { ...good, id: 1 },
    ],
    [good],
  );
});
test('a list of sources with a date that is not on the list is refused', async () => {
  const file = (from) => ({
    made: '2026-07-01',
    dates: ['2026'],
    sources: [],
    places: { 20001: { name: 'Made-up', state: 'KS', has: { 0: [1, from, null] } } },
    shapes: {},
    size: [9, 9],
  });
  assert.deepEqual(await open(F.isCoverage, file(0)), file(0));
  await refused(F.isCoverage, file(1));
});

// Too strict is worse than too loose: a square that is refused is a hole in the city. So every real file we have here has to pass.
const root = new URL('../../', import.meta.url),
  read = (path) => JSON.parse(gunzipSync(readFileSync(new URL(path, root))));
test('all of New York passes', () => {
  const folder = 'public-data/nyc/',
    checks = {
      index: F.isIndex,
      water: F.isWaterFile,
      near: F.isNear,
      schools: F.isSchools,
      objects: F.isObjects,
      origins: isOriginsFile,
      prices: F.isPrices,
      minimap: F.isMap,
      layers: F.isLayers,
      destinations: F.isPlaces,
      dates: F.isDates,
      districts: isDistricts,
      zones: isZones,
      people: isPeople,
      ethnicity: isEthnicity,
      parts: isPartsFile,
    },
    files = readdirSync(new URL(folder, root)).filter((f) => f.endsWith('.json.gz'));
  const bad = files.filter((f) => {
    const name = f.slice(0, -8);
    return !(/^-?\d+_-?\d+$/.test(name) ? F.isSquare : checks[name])(read(folder + f));
  });
  assert.ok(files.length > 300);
  assert.deepEqual(bad, []);
});
test('the pieces of real counties pass', () => {
  const folder = 'tests/fixtures/counties/',
    checks = {
      find: F.isFind,
      near: F.isNear,
      schools: F.isSchools,
      objects: F.isObjects,
      origins: isOriginsFile,
      roofs: F.isRoofsFile,
      water: F.isWaterFile,
      districts: isDistricts,
      parts: isPartsFile,
    },
    bad = [];
  let squares = 0;
  for (const f of readdirSync(new URL(folder, root))) {
    const [code, kind] = f.split('.');
    if (checks[kind] && !checks[kind](read(folder + f))) bad.push(f);
    if (kind !== 'json') continue;
    const list = read(folder + f);
    if (!F.isCounty(list)) bad.push(f);
    const pack = openSync(new URL(`${folder}${code}.pack`, root), 'r');
    for (const [k, [at, size]] of Object.entries(list.squares)) {
      const b = Buffer.alloc(size);
      readSync(pack, b, 0, size, at);
      if (!F.isSquare(JSON.parse(gunzipSync(b)))) bad.push(`${code} ${k}`);
      squares++;
    }
    closeSync(pack);
  }
  for (const f of ['houses', 'town-houses', 'blocks'])
    if (!F.isSquare(read(`tests/fixtures/${f}.json.gz`))) bad.push(f);
  assert.ok(squares > 20, `${squares} squares`);
  assert.deepEqual(bad, []);
});

const pointsFile = () => ({
    source: {
      name: 'Made-up County',
      url: 'https://x.test/addresses',
      licence: 'CC BY',
      licence_url: 'https://x.test/by',
      edited: '',
    },
    count: 3,
    pieces: { mad: [0, 90], oak: [90, 40] },
  }),
  exactPiece = () => [
    ['Made-up St', '00501', [10, 2, 0], [-100, 5, 900], [50, -3, 0]],
    ['Made-up Way', '', [7], [0], [0]],
  ];
test('exact house numbers: a bad piece or street goes, the rest stays', async () => {
  for (const [is, make] of [
    [F.isPointsFile, pointsFile],
    [F.isExactPiece, exactPiece],
  ]) {
    const [got, warned] = await quietly(() => open(is, make()));
    assert.deepEqual([got, warned], [make(), 0]);
  }
  const one = { ...pointsFile(), pieces: { oak: [90, 40] } };
  for (const bad of [[-1, 90], [0, 0], [0], [0.5, 90], ['0', 90], null, [0, '1e999']])
    await becomes(
      F.isPointsFile,
      spoiled(pointsFile, (o) => (o.pieces.mad = bad)),
      one,
    );
  for (const spoil of [
    (s) => s[2].pop(),
    (s) => s[3].push(1),
    (s) => (s[2][0] = 0),
    (s) => (s[2][1] = -20),
    (s) => (s[2][1] = 1e6),
    (s) => (s[3][1] = 0.5),
    (s) => (s[3][1] = 1e9),
    (s) => (s[4][1] = null),
    (s) => (s[4] = 'x'),
    (s) => (s[0] = ''),
    (s) => (s[1] = 501),
    (s) => s.pop(),
  ])
    await becomes(
      F.isExactPiece,
      spoiled(exactPiece, (o) => spoil(o[0])),
      [exactPiece()[1]],
    );
});
test('exact house numbers nobody can be credited for are refused', async () => {
  for (const spoil of [
    (o) => delete o.source,
    (o) => (o.source.name = ' '),
    (o) => delete o.source.licence,
    (o) => (o.source.url = 'javascript:alert(1)'),
    (o) => (o.source.licence_url = ''),
    (o) => (o.pieces = null),
    (o) => (o.count = -1),
  ])
    await refused(F.isPointsFile, spoiled(pointsFile, spoil));
  await refused(F.isExactPiece, {});
});
test('a gate that no gate can be drawn from goes, the others stay', async () => {
  const file = (list) => ({
      source: 'Made up',
      url: 'https://example.com',
      licence: 'none',
      updated: '2026-12-30',
      types: ['gate', 'lift'],
      squares: { '1_2': list },
    }),
    good = [1, 100, 200, 90, 45];
  assert.ok(F.isGates(file([good])));
  for (const bad of [
    [2, 1, 1, 0, 45], // no such type
    [0, 1, 1, 0], // how wide?
    [0, 1, 1, 0, 0],
    [0, 1, 1, 0, 1e6], // a hundred thousand posts
    [0, null, 1, 0, 45],
    'gate',
  ])
    await becomes(F.isGates, file([bad, good]), file([good]));
  await refused(F.isGates, { ...file([good]), types: 'gate' });
});
test('the list of scanned squares loses what is broken, and needs to say whose scan it is', async () => {
  const file = (squares) => ({ source: 'USGS 3DEP', scan: 'X', flown: '2019', updated: '2026-12-30', squares });
  assert.ok(F.isScanFile(file({ '1_2': [0, 23, 0] })));
  await becomes(
    F.isScanFile,
    file({ '1_2': [0, 23, 1], '1_3': [0, 0, 1], '1_4': [-1, 5, 1] }),
    file({ '1_2': [0, 23, 1] }),
  );
  await refused(F.isScanFile, { squares: {} });
});
test('trees with one bad number are refused together, for each counts from the one before', async () => {
  const good = () => [
    [5, 0, 500],
    [1, 2, 511],
    [20, 30, 4],
    [5, 6, 3],
  ];
  assert.ok(F.isTreeLists(good()) && F.isTreeLists([[], [], [], []]));
  for (const spoil of [
    (t) => t[0].pop(),
    (t) => (t[0][1] = 20), // beyond the square
    (t) => (t[0][0] = -1),
    (t) => (t[1][0] = 600),
    (t) => (t[2][0] = 0),
    (t) => (t[2][0] = 900),
    (t) => (t[3][1] = null),
    (t) => t.pop(),
  ])
    await refused(F.isTreeLists, spoiled(good, spoil));
});
test('the description of the format has all seven numbers of a row of townhouses', () => {
  const row = [2000, 2000, 300, 110, 0.5, 1, 4],
    line = readFileSync(new URL('../../docs/tile-format.md', import.meta.url), 'utf8')
      .split('\n')
      .find((l) => l.startsWith('| 2 | row of townhouses'));
  assert.ok(
    F.isSquare({ ...square(), b: [HOUSE, [90, 2, 0x777777, row], SHOP, CHURCH] }),
    'the game takes the seventh',
  );
  assert.match(line, /`homes`/);
});
