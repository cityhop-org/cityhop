// Where two counties meet: the step from one's metres to the other's, which counties are close, and the squares made from both.
// The pieces of Denver and Jefferson County are real ones, see tools/lines.json.
import './fake-canvas.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, openSync, readFileSync, readSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { toLocal } from '../../web/src/geo.ts';
import { awayFrom, unpack } from '../../web/src/county.ts';
import { over, planOf, seas, sortOut, under } from '../../web/src/lines.ts';
import { inBox, merge, reaches } from '../../web/src/seam.ts';
import {
  back,
  isSame,
  put,
  putAround,
  putFind,
  putHouses,
  putNear,
  putObjects,
  putSold,
  shiftOf,
} from '../../web/src/shift.ts';
import { absent, goOn } from '../../web/src/horizon.ts';
import { joinedObjects } from '../../web/src/files.ts';
import { heights, shape, un } from '../../web/src/tile-shape.ts';
import { isSquare } from '../../web/src/formats.ts';
import { onePlane } from '../one-plane.mjs';

const DIR = new URL('../fixtures/lines/', import.meta.url),
  read = (f) => JSON.parse(gunzipSync(readFileSync(new URL(f, DIR)))),
  S = 512,
  close = (a, b, room, what) => assert.ok(Math.abs(a - b) <= room, `${what}: ${a} is not ${b}`);
const A = read('08031.json.gz'),
  B = read('08059.json.gz'),
  here = shiftOf(A.origin, A.origin),
  there = shiftOf(B.origin, A.origin),
  borders = read('08031.around.json.gz').map.counties,
  ring = (name) => borders.find((c) => c[0] === name)[2].map(unpack);
const square = (code, [at, size]) => {
  const f = openSync(new URL(code + '.pack', DIR)),
    b = Buffer.alloc(size);
  readSync(f, b, 0, size, at);
  closeSync(f);
  return JSON.parse(gunzipSync(b));
};
const lands = [
  { code: '08031', by: here, border: ring('Denver'), squares: A.squares },
  { code: '08059', by: there, border: ring('Jefferson'), squares: B.squares },
];
const sides = (i, j) =>
  lands
    .map(({ code, by, border, squares }) => ({
      by,
      border,
      parts: under(by, squares, i, j).map(([a, b]) => ({ i: a, j: b, o: square(code, squares[`${a}_${b}`]) })),
    }))
    .filter((s) => s.parts.length);
// The squares of Denver that the line runs through, where the piece of Jefferson County has all of its ground.
const seams = Object.keys(A.squares)
  .map((k) => k.split('_').map(Number))
  .filter(([i, j]) => {
    const box = [i * S, j * S, i * S + S, j * S + S];
    return under(there, B.squares, i, j).length === 4 && lands.every((l) => reaches(l.border, box));
  });

test('a spot is the same whichever county it is counted from', () => {
  assert.ok(isSame(here) && !isSame(there));
  for (const [lat, lon] of [
    [39.7583, -105.0532],
    [39.62, -105.1],
    [39.9, -104.9],
  ]) {
    const [x, y] = toLocal(lat, lon, A.origin),
      [u, v] = toLocal(lat, lon, B.origin),
      [a, b] = put(there, u, v),
      [c, d] = back(there, x, y);
    close(a, x, 1e-5, 'x');
    close(b, y, 1e-5, 'y');
    close(c, u, 1e-5, 'x back');
    close(d, v, 1e-5, 'y back');
  }
});
test('lists of a county come out in the metres of the page', () => {
  const m = { s: 2, x: 1000, y: -500 };
  assert.deepEqual(putFind(m, { places: { Park: [1, 2] }, streets: { Main: [10, 20, 1.5] } }), {
    places: { Park: [1002, -496] },
    streets: { Main: [1020, -460, 1.5] },
  });
  assert.deepEqual(putHouses(m, [['Main St', '00001', [1, 2, 0, 5, 6, 7, 8]]]), [
    ['Main St', '00001', [1, 2, 0, 1010, -488, 1014, -484]],
  ]);
  const near = putNear(m, { updated: '', kinds: { park: [[1, 1, 'Green', 0, [0, 0, 5, 0, 0, 5]]] } });
  assert.deepEqual(near.kinds.park[0], [1002, -498, 'Green', 0, [1000, -500, 10, 0, 0, 10]]);
  const around = putAround(m, {
    zips: { '00001': [[0, 0, 5, 5]] },
    prices: { zips: {}, month: '', years: '', areas: [[1, null, [[1, 1, 2, 2]]]] },
    map: { town: 'X', main: [], side: [], counties: [['X', [3, 3], [[1, 1, 2, 2]]]], cities: [] },
  });
  assert.deepEqual(around.zips['00001'], [[1000, -500, 1010, -490]]);
  assert.deepEqual(around.prices.areas[0][2], [[1002, -498, 4, 4]]);
  assert.deepEqual(around.map.counties[0], ['X', [1006, -494], [[1002, -498, 4, 4]]]);
});
test('what lies by square goes to the square of the page it is in now', () => {
  const m = { s: 1, x: 500, y: 0 };
  assert.deepEqual(putSold(m, { squares: { '0_0': [[20, 30, 400, '2026-01', 0, '1 Main St']] } }).squares, {
    '1_0': [[8, 30, 400, '2026-01', 0, '1 Main St']],
  });
  const things = (type, squares) => ({ source: '', url: '', licence: '', types: [type], squares }),
    other = putObjects(m, things('pole', { '0_0': [[0, 200, 300, 90]] }));
  assert.deepEqual(other.squares, { '1_0': [[0, 80, 300, 90]] });
  const all = joinedObjects([things('bin', { '1_0': [[0, 1, 1, 0]] }), other]);
  assert.deepEqual(all.types, ['bin', 'pole']);
  assert.deepEqual(all.squares['1_0'], [
    [0, 1, 1, 0],
    [1, 80, 300, 90],
  ]);
});
test('a county is fetched when its line is close, kept for a while, and then forgotten', () => {
  const box = (x) => [
      [
        [x, -9e4],
        [x + 2e4, -9e4],
        [x + 2e4, 9e4],
        [x, 9e4],
      ],
    ],
    known = [
      ['mine', box(0)],
      ['next', box(2e4)],
      ['far', box(4e4)],
    ],
    at = (x, have, v = 0, z = 0) => sortOut(known, { x, y: 0, v, z }, have, 'mine');
  assert.deepEqual(at(1e4, ['mine']), { near: [], far: [] }, 'nothing in the middle of a county');
  assert.deepEqual(at(18700, ['mine']).near, ['next']);
  assert.deepEqual(at(18000, ['mine']).near, [], 'not yet');
  assert.deepEqual(at(18000, ['mine'], 200).near, ['next'], 'but earlier for one who is fast');
  assert.deepEqual(at(18000, ['mine'], 0, 200).near, ['next'], 'or up in the air');
  assert.deepEqual(at(18700, ['mine', 'next']), { near: [], far: [] });
  assert.deepEqual(at(17000, ['mine', 'next']).far, [], 'riding to and fro asks once');
  assert.deepEqual(at(15000, ['mine', 'next']).far, ['next']);
  assert.deepEqual(at(5e4, ['mine', 'far']).far, [], 'never the one the rider is in');
});
test('how far a border is, from both sides', () => {
  const r = [
    [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ],
  ];
  assert.deepEqual(awayFrom(r, 50, 20), { far: 0, edge: 20 });
  assert.deepEqual(awayFrom(r, 130, 140), { far: 50, edge: 50 });
  assert.deepEqual(awayFrom([], 0, 0), { far: Infinity, edge: Infinity });
  assert.deepEqual(inBox([-10, 5], [30, 5], [0, 0, 20, 10]), [0.25, 0.75]);
  assert.equal(inBox([-10, 15], [30, 15], [0, 0, 20, 10]), null);
});
test('squares of two grids find each other', () => {
  for (const k of Object.keys(B.squares)) {
    const [i, j] = k.split('_').map(Number),
      found = over(there, i, j);
    assert.ok(found.length >= 1 && found.length <= 4);
    for (const [a, b] of found) assert.ok(under(there, B.squares, a, b).some(([u, v]) => u === i && v === j));
  }
  assert.deepEqual(under(here, { '1_2': 0 }, 1, 2), [[1, 2]]);
  assert.deepEqual(under(here, {}, 1, 2), []);
});
test('a square on the line holds what is on both sides, each thing once', () => {
  assert.ok(seams.length >= 2, 'the line runs through several squares');
  let twice = 0;
  for (const [i, j] of seams) {
    const both = sides(i, j),
      o = merge(i, j, both),
      own = square('08031', A.squares[`${i}_${j}`]);
    assert.ok(isSquare(o));
    assert.ok(o.b.length > own.b.length && o.r.length > own.r.length, 'the other side came with it');
    assert.deepEqual(o.b.slice(0, own.b.length), own.b, 'and nothing moved on this side');
    // The same outline must not stand twice.
    const spots = o.b
      .filter((b) => b[1] !== 2 && b[3].length)
      .map((b) => un(b[3]))
      .map((P) => [0, 1].map((n) => P.reduce((s, p) => s + p[n], 0) / P.length));
    spots.forEach((p, a) => {
      for (const q of spots.slice(a + 1)) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5) twice++;
    });
    // Streets end at the edge, or they would hang in the air over the next square.
    for (const [, , , line] of o.r)
      for (const [x, y] of un(line)) assert.ok(x > -1 && y > -1 && x < S + 1 && y < S + 1, `${x}, ${y}`);
    const { far, items } = shape(o);
    assert.ok(far, 'and it can be drawn');
    const position = far.parts.find((p) => p[0] === 'position')[1],
      drawn = [];
    for (let n = 0; n < items.length; n += 6)
      drawn.push({ n: items[n], position, index: far.index.subarray(items[n + 4], items[n + 4] + items[n + 5]) });
    assert.deepEqual(onePlane(drawn), [], 'with no two walls in one place');
  }
  assert.equal(twice, 0);
});
test('the ground of squares side by side meets, also where the county changes', () => {
  const made = new Map(seams.map(([i, j]) => [`${i}_${j}`, heights(merge(i, j, sides(i, j)))]));
  let met = 0;
  for (const [k, H] of made) {
    const [i, j] = k.split('_').map(Number),
      up = made.get(`${i}_${j + 1}`);
    for (let n = 0; up && n < 33; n++, met++) close(H[32 * 33 + n], up[n], 0.11, `${k} at ${n}`);
    // And it is that of the map it came from.
    const own = heights(square('08031', A.squares[k]));
    H.forEach((h, n) => close(h, own[n], 3, `${k} at ${n}`));
  }
  assert.ok(met >= 33);
});
// Where three counties meet by the Delaware. Burlington's ground there is up to 5 m from that of Camden, and not every square has both in it.
test('the ground meets where three counties do, whichever of them came last', () => {
  const codes = ['42101', '34005', '34007'],
    lists = codes.map((c) => read(`${c}.json.gz`)),
    map = read('42101.around.json.gz').map.counties,
    all = codes.map((code, n) => ({
      code,
      by: shiftOf(lists[n].origin, lists[0].origin),
      rings: map.find((c) => c[0] === lists[n].name.replace(' County', ''))[2].map(unpack),
      squares: lists[n].squares,
    })),
    kept = new Map(),
    part = (l, [i, j]) => {
      const k = `${l.code} ${i}_${j}`;
      if (!kept.has(k)) kept.set(k, { i, j, o: square(l.code, l.squares[`${i}_${j}`]) });
      return kept.get(k);
    },
    whole = (used) => used.map(({ l, own }) => ({ by: l.by, border: l.rings, parts: own.map((p) => part(l, p)) })),
    // The heights of every square, as the game makes them while these counties are here.
    made = (lands) => {
      const out = new Map(),
        names = new Set(
          lands
            .flatMap((l) => Object.keys(l.squares).flatMap((k) => over(l.by, ...k.split('_').map(Number))))
            .map(String),
        );
      for (const at of names) {
        const [i, j] = at.split(',').map(Number),
          { sides, asItCame, from, name } = planOf(lands, i, j);
        out.set(`${i}_${j}`, {
          name,
          H: heights(asItCame ? part(sides[0].l, [i, j]).o : merge(i, j, whole(sides), whole(from))),
        });
      }
      return out;
    },
    now = made(all);
  let met = 0,
    stayed = 0;
  const meets = (squares, what) => {
    for (const [k, { H }] of squares) {
      const [i, j] = k.split('_').map(Number),
        right = squares.get(`${i + 1}_${j}`)?.H,
        up = squares.get(`${i}_${j + 1}`)?.H;
      for (let n = 0; n < 33; n++) {
        if (right) close(H[n * 33 + 32], right[n * 33], 0.11, `${what}, ${k} and the one on its right at ${n}`);
        if (up) close(H[32 * 33 + n], up[n], 0.11, `${what}, ${k} and the one above it at ${n}`);
        met += Number(!!right) + Number(!!up);
      }
    }
  };
  meets(now, 'all here');
  // A square from before a county came stays as it is when its name is still right. Then it has to meet those that were made later.
  for (const late of codes.slice(1)) {
    const before = made(all.filter((l) => l.code !== late)),
      mixed = new Map([...now].map(([k, t]) => [k, before.get(k)?.name === t.name ? (stayed++, before.get(k)) : t]));
    meets(mixed, `${late} came last`);
  }
  assert.ok(met > 1500 && stayed > 5, `${met} spots, ${stayed} squares stayed`);
});
test('New York calls the East River sea and Brooklyn does not, yet the water and the shore meet', () => {
  const NYC = new URL('../../public-data/nyc/', import.meta.url),
    town = (f) => JSON.parse(gunzipSync(readFileSync(new URL(f + '.json.gz', NYC)))),
    index = town('index'),
    K = read('36047.json.gz'),
    both = [
      {
        by: shiftOf(index.origin, index.origin),
        border: town('minimap').counties[0][2].map(unpack),
        squares: Object.fromEntries(index.tiles.map((k) => [k, 1])),
        water: town('water').squares,
        get: town,
      },
      {
        by: shiftOf(K.origin, index.origin),
        border: read('36047.around.json.gz').map.counties[0][2].map(unpack),
        squares: K.squares,
        water: read('36047.water.json.gz').squares,
        get: (k) => square('36047', K.squares[k]),
      },
    ],
    at = new Map();
  for (const k of Object.keys(K.squares))
    for (const [i, j] of over(both[1].by, ...k.split('_').map(Number))) {
      const list = both
        .map(({ by, border, squares, water, get }) => ({
          by,
          border,
          parts: under(by, squares, i, j).map(([a, b]) => ({
            i: a,
            j: b,
            o: { ...get(`${a}_${b}`), water: water[`${a}_${b}`] },
          })),
        }))
        .filter((q) => q.parts.length);
      const o = { ...merge(i, j, list), b: [], beside: seas(both, i, j) };
      at.set(`${i}_${j}`, { raw: heights(o), H: shape(o).H, sea: o.beside.length });
    }
  let met = 0,
    wet = 0;
  for (const [k, { raw, H, sea }] of at) {
    const [i, j] = k.split('_').map(Number);
    if (sea) wet++;
    for (const [next, mine, theirs] of [
      [at.get(`${i + 1}_${j}`), (n) => n * 33 + 32, (n) => n * 33],
      [at.get(`${i}_${j + 1}`), (n) => 32 * 33 + n, (n) => n],
    ])
      for (let n = 0; next && n < 33; n++) {
        if (Math.abs(raw[mine(n)] - next.raw[theirs(n)]) > 0.11) continue; // the ground itself does not meet where the pieces end
        close(H[mine(n)], next.H[theirs(n)], 0.11, `${k} at ${n}`);
        met++;
      }
  }
  assert.ok(wet >= 3 && met > 300, `${wet} squares by the sea, ${met} corners`);
});
test('beyond the last square the land goes on as it ended', () => {
  const H = new Float32Array(1089).fill(40),
    low = new Float32Array(1089).fill(10),
    list = [
      { t: { i: 0, j: 0 }, H, colours: null },
      { t: { i: 2, j: 0, wet: new Uint8Array(1024).fill(1) }, H: low, colours: null },
    ];
  close(goOn(list, 512, 100).h, 40, 0.01, 'at the edge');
  close(goOn(list, 1024, 100).h, 10, 0.01, 'at the other edge');
  const middle = goOn(list, 768, 100).h;
  assert.ok(middle > 10 && middle < 40, 'and in between something in between');
  assert.ok(goOn(list, 530, 100).wet < 0.5 && goOn(list, 1000, 100).wet > 0.5, 'next to water it is water');
  const tiles = new Map([['0_0', { i: 0, j: 0, g: {} }]]),
    gone = absent(tiles, 256, 256, 400);
  assert.equal(gone.length, 8);
  assert.ok(!gone.some(([i, j]) => !i && !j));
});
