// Landmarks made by hand: every one in the list is small, whole and as large as it says, and it takes the place of its block.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const T = await import('../../web/vendor/three.module.min.js');
const { LANDMARKS } = await import('../../web/src/landmark-list.ts');
const { drawLandmark, wideAt } = await import('../../web/src/buildings/landmark-shapes.ts');
const { madeFor, under } = await import('../../web/src/landmarks.ts');
const { Kit } = await import('../../web/src/buildings/kit.ts');
const { design } = await import('../../web/src/parts.ts');
const { build } = await import('../../web/src/tile-mesh.ts');
const { hide } = await import('../../web/src/buildings/detail.ts');
const { buildings, meets } = await import('../../web/src/homes.ts');
const { around } = await import('../../web/src/walls.ts');
const { buildingFacts, handFacts, GUESS, MEASURED } = await import('../../web/src/origins.ts');
const { world } = await import('../../web/src/world.ts');
const flat = () => 0;
const drawn = (l) => {
  const k = new Kit(1024),
    show = new Kit(1024);
  return { k, show, ...drawLandmark(l, k, show, [0, 0, 0]) };
};
// How high it is, each as written in its recipe.
const top = ({ shape: s }) =>
  ({
    pyramid: () => s.high,
    ball: () => s.middle + s.r,
    lattice: () => s.sides.at(-1)[0],
    mast: () => s.needle.at(-1)[0],
    wheel: () => s.hub + s.cabins.at + s.cabins.r,
  })[s.is]();
for (const l of LANDMARKS)
  test(`${l.name} is a small recipe and a whole shape`, () => {
    assert.ok(JSON.stringify(l).length < 1000, 'a few hundred bytes');
    assert.match(l.id, /^[a-z0-9-]+$/);
    const { k, show, solid } = drawn(l),
      tris = (k.m + show.m) / 3;
    assert.ok(tris > 20 && tris < 20000, `${tris} triangles`);
    for (const q of [k, show]) assert.ok([...q.pos.slice(0, q.n * 3)].every(Number.isFinite));
    const high = Math.max(...Array.from({ length: k.n }, (_, i) => k.pos[i * 3 + 1]));
    assert.ok(Math.abs(high - top(l)) < 1.5, `${high} and ${top(l)}`);
    // What is solid reaches as high, and begins on the ground.
    assert.ok(Math.abs(Math.max(...solid.map((b) => b.top)) - top(l)) < 9);
    assert.ok(solid.some((b) => b.low === undefined));
    for (const b of solid) assert.ok(b.P.length > 3 && b.P.flat().every(Number.isFinite) && b.top > (b.low ?? -1));
  });
test('no two have the same name or place', () => {
  assert.equal(new Set(LANDMARKS.map((l) => l.id)).size, LANDMARKS.length);
  assert.equal(new Set(LANDMARKS.map((l) => l.at.join())).size, LANDMARKS.length);
});
test('a profile is read between its heights', () => {
  const p = [
    [0, 10],
    [10, 4],
    [20, 4],
  ];
  assert.deepEqual(
    [0, 5, 10, 15, 20, 30].map((h) => wideAt(p, h)),
    [10, 7, 4, 4, 4, 4],
  );
});
// A flat square with a block of 40 by 40 m where the landmark belongs, a shed beside it, and its walls and clicks.
function stand(l) {
  const [lat, lon] = l.at;
  world.idx = { origin: [lat, lon], squares: {}, tiles: [], streets: {}, zips: {}, set: new Set() };
  // The middle of the landmark is at 0, 0 of the page then, which is a corner: a little to the south-west puts it inside the square.
  world.idx.origin = [lat - 0.0018, lon - 0.0022];
  const block = (x, y, r, high) => [high, 0, 0x888888, [x - r, y - r, 2 * r, 0, 0, 2 * r, -2 * r, 0]],
    o = {
      base: 0,
      h: Array(1089).fill(0),
      b: [block(1980, 2000, 200, 500), block(3900, 3900, 50, 60)],
      ...{ r: [], names: [], p: [], t: [] },
    },
    t = { i: 0, j: 0 };
  build(t, o, new T.Texture());
  const made = madeFor(t, flat, [l]),
    d = design(t, [], flat, made);
  t.parts = d;
  for (const it of t.items) if (d.of.has(it.n)) hide(t, it, true);
  return { t, d, made };
}
const luxor = LANDMARKS.find((l) => l.shape.is === 'pyramid'),
  wheel = LANDMARKS.find((l) => l.open);
test('it takes the place of its block, and only of that', () => {
  const { t, d, made } = stand(luxor);
  assert.deepEqual(
    made.map((m) => m.n),
    [0],
  );
  assert.deepEqual([...d.of.keys()], [0]);
  assert.deepEqual(
    t.items.map((it) => !!it.gone),
    [true, false],
  );
  assert.ok(d.mesh.children.length === 2, 'its edges and its ray of light come and go with it');
});
test('a click and a wall are where it is drawn', () => {
  const { t } = stand(luxor),
    home = buildings(t).find((b) => b.n === 0),
    { high } = luxor.shape,
    x = 198;
  const from = (h) => meets(home, [x - 300, 200, h], [1, 0, 0]);
  assert.ok(from(10) < from(high * 0.6), 'its side leans');
  assert.ok(from(high * 0.6) < Infinity);
  assert.equal(from(high + 3), Infinity);
  const near = [...around(new Map([['0_0', t]]), x, 200, x, 200)];
  assert.ok(near.length > 10 && near.every((w) => w.top <= high));
});
test('one that the map has no building for takes none away', () => {
  const { t, d, made } = stand(wheel);
  assert.equal(made[0].n, -1);
  assert.equal(d.of.size, 0);
  assert.equal(d.things.length, 1);
  assert.ok(d.alone.length > 20);
  assert.ok(t.items.every((it) => !it.gone));
});
test('where the map has no such building there is none', () => {
  const t = { i: 0, j: 0, entries: [], outlines: [] };
  world.idx.origin = [luxor.at[0] - 0.0018, luxor.at[1] - 0.0022];
  assert.deepEqual(madeFor(t, flat, [luxor]), []);
  assert.deepEqual(madeFor({ ...t, i: 9 }, flat, [wheel]), []);
});
test('of two buildings over each other it is the higher one', () => {
  const P = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
    q = { entries: [[30], [90], [60]], outlines: [P, P, null] };
  assert.equal(under(q, 5, 5), 1);
  assert.equal(under(q, 15, 5), -1);
});
test('X-ray says that it is made by hand, and where its size is from', () => {
  const made = { name: 'A tower', size: { from: 'scan', year: 2022 }, guess: 'How thick its neck is' },
    facts = buildingFacts([100, 0, 0, []], 0, {}, { parts: { count: 1, guessed: false, made } }),
    of = (what) => facts.find((f) => f.what === what);
  assert.match(of('Shape').value, /^Made by hand/);
  assert.deepEqual([of('Size').kind, of('Size').date], [MEASURED, 'Scanned in 2022']);
  assert.equal(of('How thick its neck is').kind, GUESS);
  assert.equal(of('Colors and lights').kind, GUESS);
  assert.match(handFacts({ name: 'x', size: { from: 'map' } })[1].by, /OpenStreetMap/);
});
