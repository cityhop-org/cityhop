// Buildings in parts: the US Capitol and the Gateway Arch as the map has them, put into a flat square, and what becomes of their blocks.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { onePlane } from '../one-plane.mjs';
const T = await import('../../web/vendor/three.module.min.js');
const { isPartsFile } = await import('../../web/src/parts-file.ts');
const { drawPart, sides, solidOf } = await import('../../web/src/buildings/part-shapes.ts');
const { Kit } = await import('../../web/src/buildings/kit.ts');
const { design, find, sorted, standBack } = await import('../../web/src/parts.ts');
const { build } = await import('../../web/src/tile-mesh.ts');
const { hide, refine } = await import('../../web/src/buildings/detail.ts');
const { buildings, meets } = await import('../../web/src/homes.ts');
const { around, roofUnder, slide } = await import('../../web/src/walls.ts');
const { saved } = await import('../../web/src/read.ts');
const real = JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/parts.json.gz', import.meta.url))));
const SAME = { s: 1, x: 0, y: 0 },
  flat = () => 0;
// A flat square with one of them, as the game has it once its parts are there.
function stand({ building, parts }) {
  const o = { base: 0, h: Array(1089).fill(0), b: [structuredClone(building)], r: [], names: [], p: [], t: [] },
    t = { i: 0, j: 0 };
  build(t, o, new T.Texture());
  const d = design(t, sorted({ squares: { '0_0': [parts] } }, SAME).get('0_0'), flat);
  t.parts = d;
  for (const it of t.items) if (d.of.has(it.n)) hide(t, it, true);
  return { t, d };
}
const heights = (g) => Array.from({ length: g.attributes.position.count }, (_, i) => g.attributes.position.getY(i));
const white = new T.Color('#fff');
const one = (more) => ({
  P: [
    [0, 0],
    [20, 0],
    [20, 10],
    [0, 10],
  ],
  ...{
    low: 0,
    high: 10,
    top: 10,
    shape: 0,
    turn: 0,
    wall: white,
    roof: white,
    windows: false,
    style: 0,
    foot: -0.5,
    seed: 1,
  },
  ...more,
});
const drawn = (q) => {
  const k = new Kit(256);
  drawPart(k, q);
  return k.geometry();
};
test('a file is checked, and a building with a bad part stays a block', () => {
  const file = { source: 'OpenStreetMap', squares: { '0_0': [real.capitol.parts, real.arch.parts] } };
  assert.ok(isPartsFile(file));
  const bad = structuredClone(file);
  bad.squares['0_0'][0][4][3][8].push('x');
  assert.ok(!isPartsFile(bad));
  assert.deepEqual(saved(isPartsFile, bad).squares['0_0'], [real.arch.parts]);
});
test('every roof reaches its height, and nothing is above it or below the walls', () => {
  for (let shape = 0; shape < 10; shape++) {
    const g = drawn(one({ shape, top: shape ? 16 : 10 })),
      h = heights(g);
    assert.ok(h.every(Number.isFinite));
    assert.ok(Math.abs(Math.max(...h) - (shape ? 16 : 10)) < 0.01, `shape ${shape} reaches ${Math.max(...h)}`);
    assert.equal(Math.min(...h), -0.5);
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++)
      assert.ok(
        Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > 0.9,
        `a side of shape ${shape} faces nowhere and is black`,
      );
  }
});
test('a skillion runs down the way the map says', () => {
  const g = drawn(one({ shape: 6, top: 16, turn: 90 })), // down to the east
    p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getX(i) > 19.9) assert.ok(p.getY(i) <= 10.01);
  assert.ok(heights(g).some((h) => h > 15.9));
});
test('what begins above the ground leaves it free', () => {
  const h = heights(drawn(one({ low: 6, foot: 6 })));
  assert.equal(Math.min(...h), 6);
  assert.equal(solidOf(one({ low: 6, foot: 6 }))[0].low, 6);
});
test('the cut to a courtyard is no wall', () => {
  const P = [
    [0, 0],
    [9, 0],
    [9, 9],
    [0, 9],
    [0, 0],
    [3, 3],
    [3, 6],
    [6, 6],
    [6, 3],
    [3, 3],
  ];
  assert.equal(sides(P).length, 8);
});
test('the Capitol has its dome, and its block is gone', () => {
  const { t, d } = stand(real.capitol);
  assert.deepEqual([...d.of.keys()], [0]);
  const h = heights(d.mesh.geometry);
  assert.ok(Math.abs(Math.max(...h) - 87.6) < 0.1);
  const [it] = t.items,
    ix = t.far.geometry.index.array;
  assert.ok(ix.slice(it.start, it.start + it.count).every((v) => v === 0));
  refine(new Map([['0_0', t]]), { x: it.x, y: it.y });
  assert.equal(it.mesh, null, 'close by it does not come back');
  hide(t, it, false);
  assert.ok(t.far.geometry.index.array.slice(it.start, it.start + it.count).some((v) => v > 0));
});
test('no two walls of a building lie in one plane, also in all of New York', () => {
  const nyc = new URL('../../public-data/nyc/parts.json.gz', import.meta.url),
    all = Object.values(JSON.parse(gunzipSync(readFileSync(nyc))).squares).flat();
  assert.ok(all.length > 30);
  for (const parts of [real.capitol.parts, real.arch.parts, ...all]) {
    const list = parts[4].map((r, n) => {
      const g = design({ i: 0, j: 0 }, [{ of: [0, 0, 0, [], [r]], x: 1, y: 1, to: (x, y) => [x, y] }], flat).mesh
        .geometry;
      return { n, position: g.attributes.position.array, index: g.index.array };
    });
    assert.deepEqual(onePlane(list), []);
  }
});
test('a click on the dome is a click on the Capitol, and one beside it is not', () => {
  const { t } = stand(real.capitol),
    [q] = buildings(t),
    spire = real.capitol.parts[4].find((p) => p[2] === 876)[8],
    [x, y] = [spire[0] / 10, spire[1] / 10];
  assert.ok(meets(q, [x - 200, y, 60], [1, 0, 0]) < 200);
  assert.equal(meets(q, [x - 200, y + 60, 60], [1, 0, 0]), Infinity, 'above a wing there is only air');
  assert.ok(meets(q, [x - 200, y + 60, 15], [1, 0, 0]) < 250, 'and lower the wing');
});
test('one rides under the Gateway Arch and not through its legs', () => {
  const { t } = stand(real.arch),
    tiles = new Map([['0_0', t]]),
    low = real.arch.parts[4].filter((p) => p[0] === 0).map((p) => p[8]),
    legs = low.map((l) => [l[0] / 10, l[1] / 10]),
    far = legs.reduce((a, b) =>
      Math.hypot(b[0] - legs[0][0], b[1] - legs[0][1]) > Math.hypot(a[0] - legs[0][0], a[1] - legs[0][1]) ? b : a,
    ),
    mid = [(legs[0][0] + far[0]) / 2, (legs[0][1] + far[1]) / 2],
    [dx, dy] = [far[1] - legs[0][1], legs[0][0] - far[0]],
    l = Math.hypot(dx, dy),
    at = ([x, y], s) => [x + (dx / l) * s, y + (dy / l) * s],
    ride = (spot, feet) => {
      const [a, b] = [at(spot, -40), at(spot, 40)];
      return Math.hypot(...slide(a, b, around(tiles, ...a, ...b), feet).map((v, i) => v - b[i]));
    };
  assert.ok(ride(mid, 0) < 0.01);
  assert.ok(ride(mid, 189) > 1, 'its top stops who flies into it');
  assert.ok(ride(far, 0) > 1);
  assert.equal(roofUnder(...mid, around(tiles, ...mid, ...mid), 0), null);
});
test('a building that is another by now, or is not there, keeps its block', () => {
  const { building, parts } = real.capitol,
    b = [building];
  assert.equal(find(b, parts[0] / 10, parts[1] / 10, parts[2]), 0);
  assert.equal(find(b, parts[0] / 10 + 1, parts[1] / 10, parts[2]), -1);
  assert.equal(find(b, parts[0] / 10, parts[1] / 10, parts[2] + 1), -1);
});
test('a building of the next county is found in the metres of this page', () => {
  const m = { s: 1.0003, x: 1000.37, y: -2000.11 },
    all = sorted({ squares: { '0_0': [real.capitol.parts] } }, m),
    groups = [...all.values()].flat();
  const [g] = groups,
    i = Math.floor(g.x / 512),
    j = Math.floor(g.y / 512);
  assert.ok(all.get(`${i}_${j}`).includes(g));
  const moved = structuredClone(real.capitol.building);
  moved[3][0] = Math.round((g.x - i * 512) * 10);
  moved[3][1] = Math.round((g.y - j * 512) * 10);
  const d = design({ i, j, entries: [moved] }, [g], flat);
  assert.deepEqual([...d.of.keys()], [0]);
});
test('the deck of a bridge counts from the sea, and cars, walls and the street below know it', async () => {
  const { bury, deckOf, decks, road } = await import('../../web/src/deck.ts');
  const line = [1000, 1000, 1000, 0, 0, 200, -1000, 0], // 100 m to the east, 20 m wide
    sloped = [480, 500, 530, 6, 270, 0xbf4e3b, 0x777777, 0, line], // down to the west
    o = {
      ...{ base: 100, h: Array(1089).fill(0), b: [], names: [''], p: [], t: [] },
      r: [[80, 0, 0, [0, 1100, 5000, 0]]],
    },
    t = { i: 0, j: 0 };
  build(t, o, new T.Texture());
  const at = (x, y) => Math.round(road(t, x, y) * 10) / 10;
  assert.equal(at(150, 110), 10);
  const d = design(t, sorted({ squares: { '0_0': [[0, 0, 0, [[0]], [sloped]]] } }, SAME).get('0_0'), () => 10);
  assert.ok(
    heights(d.mesh.geometry).every((h) => h > 47.9 && h < 53.1),
    'not 10 m higher, where the land is',
  );
  const { normal, color } = d.mesh.geometry.attributes,
    red = (i) => color.getX(i) > 1.5 * color.getY(i),
    corners = [...Array(normal.count).keys()],
    ends = corners.filter((i) => Math.abs(normal.getX(i)) > 0.9);
  assert.ok(ends.length && !ends.some(red), 'its ends look like the street, or a red line shows between two pieces');
  assert.ok(
    corners.some((i) => Math.abs(normal.getY(i)) + Math.abs(normal.getZ(i)) > 0.9 && red(i)),
    'its sides are red',
  );
  assert.ok(d.alone.every((w) => w.low === 48 && w.top > 50 && w.top < 53));
  decks.push(
    deckOf(sloped, [
      [100, 100],
      [200, 100],
      [200, 120],
      [100, 120],
    ]),
  );
  assert.deepEqual([at(101, 110), at(150, 110), at(199, 110), at(210, 110)], [50, 51.5, 53, 10]);
  const { mRoad } = await import('../../web/src/materials.ts');
  const p = t.g.children.find((q) => q.material === mRoad).geometry.attributes.position,
    size = () => {
      let sum = 0;
      for (let i = 0; i < p.count; i += 3)
        sum += Math.abs(
          (p.getX(i + 1) - p.getX(i)) * (p.getZ(i + 2) - p.getZ(i)) -
            (p.getX(i + 2) - p.getX(i)) * (p.getZ(i + 1) - p.getZ(i)),
        );
      return sum / 2;
    },
    whole = size();
  bury(t);
  assert.ok(Math.abs(size() / whole - 0.8) < 0.03, 'a fifth of the street lies below it');
  t.unbury();
  assert.equal(size(), whole);
  decks.length = 0;
});

test('a tower in parts stands behind the lower building it shares a wall with', () => {
  const box = (x0, y0, x1, y1) => [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    shop = { P: box(0, 0.4, 40, 9), top: 13 }; // it stands back itself, and its signs hang there
  const Q = standBack(box(0, 0, 40, 30), 7, 150, [shop]);
  assert.deepEqual(
    Q.map((p) => p.map((v) => Math.round(v * 10) / 10)),
    box(0.4, 0.8, 39.6, 30),
  );
  const same = (P, low, top) => assert.deepEqual(standBack(P, low, top, [shop]), P);
  same(box(0, 0, 40, 30), 14, 150); // begins above it
  same(box(0, 0, 40, 30), 0, 7); // lower: then the other one stands back
  same(box(10, 3, 20, 20), 7, 150); // another wall
});
test('in New York no tower in parts is in front of a lower building in the same plane', () => {
  const read = (k) =>
    JSON.parse(gunzipSync(readFileSync(new URL(`../../public-data/nyc/${k}.json.gz`, import.meta.url))));
  let looked = 0;
  for (const [k, groups] of sorted(read('parts'), SAME)) {
    const [i, j] = k.split('_').map(Number),
      t = { i, j };
    build(t, read(k), new T.Texture());
    const d = design(t, groups, flat),
      others = t.items
        .filter(({ n }) => t.outlines[n] && !d.of.has(n) && !d.also.has(n) && t.entries[n][1] !== 1)
        .map(({ n }) => ({ P: t.moved.get(n) ?? t.outlines[n], top: t.entries[n][0] / 10 }));
    for (const { walls } of d.of.values())
      for (const w of walls) {
        const P = w.P.map(([x, y]) => [x - i * 512, y - j * 512]),
          again = standBack(P, w.low ?? 0, w.top, others);
        looked++;
        P.forEach((p, n) => assert.ok(Math.hypot(p[0] - again[n][0], p[1] - again[n][1]) < 0.35, `${k} ${w.top}`));
      }
  }
  assert.ok(looked > 300);
});
test('the name of a tower does not hang in the air where the real one is slimmer', async () => {
  const { unhang } = await import('../../web/src/parts-signs.ts');
  const block = [1000, 1000, 600, 0, 0, 400, -600, 0],
    tower = [1000, 4, 0x888888, block, 'tower', 'Made-up Tower', [], 0],
    o = {
      base: 100,
      h: Array(1089).fill(0),
      b: [tower],
      names: [''],
      p: [],
      t: [],
      r: [[80, 0, 0, [0, 800, 5000, 0]]],
    },
    t = { i: 0, j: 0 };
  build(t, o, new T.Texture());
  const p = t.signs.geometry.attributes.position,
    spread = () =>
      Math.max(...p.array.filter((_, i) => i % 3 === 0)) - Math.min(...p.array.filter((_, i) => i % 3 === 0)),
    had = p.array.slice();
  assert.ok(spread() > 2, 'its name is there');
  const slim = [1250, 1150, 100, 0, 0, 100, -100, 0],
    parts = (...list) => {
      const found = sorted({ squares: { '0_0': [[1000, 1000, 4, [], list]] } }, SAME).get('0_0');
      t.parts = design(t, found, () => 10);
    };
  parts([0, 1000, 1000, 0, 0, -1, -1, 1, block]);
  unhang(t);
  assert.deepEqual(p.array, had, 'with a wall behind it, it stays');
  parts([0, 200, 200, 0, 0, -1, -1, 1, block], [200, 1000, 1000, 0, 0, -1, -1, 1, slim]);
  unhang(t);
  for (let i = 0; i < p.count; i += 4) assert.equal(p.getX(i), p.getX(i + 2), 'gone');
  t.rehang();
  assert.deepEqual(p.array, had, 'and back with the block');
});
