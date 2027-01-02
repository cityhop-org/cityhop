// Solid buildings and no gravity, with the real rider on a made-up square: nobody gets through a wall, roofs hold, whoever is inside gets out,
// and what people chose before still counts. And when the card of a home far away folds up.
import './fake-canvas.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { inside } from '../../web/src/buildings/footprint.ts';
const kept = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) },
});
globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;
globalThis.fetch = async () => ({ ok: false });
const { step, me, keys, pick, RIDES, solid } = await import('../../web/src/rider.ts'),
  { FALLBACK, loadConfig, resetConfig, setConfig } = await import('../../web/src/config.ts'),
  { tiles } = await import('../../web/src/world.ts'),
  { free, outside, wayOut } = await import('../../web/src/way-out.ts'),
  { FREE, whyNot } = await import('../../web/src/switches.ts'),
  { folds } = await import('../../web/src/home-far.ts'),
  { PerspectiveCamera } = await import('../../web/vendor/three.module.min.js');
const cam = new PerspectiveCamera(),
  box = (x0, y0, x1, y1) => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ],
  HOUSE = box(250, 90, 270, 130);
// Squares side by side, each house 20 m high. height(x, y): the ground, in metres of the square.
function town(houses = [HOUSE], { height = () => 5, street = true } = {}) {
  tiles.clear();
  for (const i of [-1, 0, 1]) {
    const H = new Float32Array(1089).map((_, n) => height((n % 33) * 16 + i * 512, Math.floor(n / 33) * 16));
    tiles.set(`${i}_0`, {
      i,
      j: 0,
      H,
      g: {},
      entries: i ? [] : houses.map(() => [200, 0, 0, []]),
      outlines: i ? [] : houses,
      lines:
        street && !i
          ? [
              [
                [
                  [230, 0],
                  [230, 512],
                ],
                true,
              ],
            ]
          : [],
    });
  }
}
const ride = (kind) => {
  pick(RIDES.findIndex((r) => r.kind === kind));
};
const put = (spot) => Object.assign(me, { x: 0, y: 0, a: 0, v: 0, z: 0, vz: 0, h: null, floor: 0, held: false }, spot);
beforeEach(() => {
  kept.clear();
  resetConfig();
  for (const k in keys) keys[k] = false;
  ride('bunny');
  town();
});
test('the bunny does not get through a wall, also at 4,000 mph and 20 frames a second', () => {
  for (const float of [false, true])
    for (const from of [150, 200, 249]) {
      setConfig({ float, fast: 894 });
      put({ x: from, y: 110, a: Math.PI / 2, v: 1788, z: 9, h: 5 });
      Object.assign(keys, { f: true, x: true });
      for (let i = 0; i < 40; i++) {
        step(0.05, cam);
        assert.ok(me.x < 250, `through the wall at ${me.x}`);
      }
    }
});
test('with walls off it goes right through', () => {
  setConfig({ walls: false });
  put({ x: 200, y: 110, a: Math.PI / 2, v: 40, h: 5 });
  keys.f = true;
  for (let i = 0; i < 200; i++) step(1 / 60, cam);
  assert.ok(me.x > 280);
});
test('with gravity off it lands on a roof and stays there', () => {
  setConfig({ float: true });
  put({ x: 260, y: 110, z: 40, h: 5 });
  keys.n = true;
  for (let i = 0; i < 300; i++) step(1 / 60, cam);
  assert.equal(Math.round(me.z), 20);
  keys.n = false;
  for (let i = 0; i < 60; i++) step(1 / 60, cam);
  assert.equal(Math.round(me.z), 20);
});
test('a long roof holds someone fast while the hill under it falls away', () => {
  const hall = box(40, 90, 440, 130);
  town([hall], { height: (x) => 200 - x * 0.3 });
  for (const float of [false, true]) {
    setConfig({ float });
    const top = 200 - 240 * 0.3 + 20;
    put({ x: 130, y: 110, a: Math.PI / 2, v: 400, z: top - (200 - 130 * 0.3), h: 200 - 130 * 0.3 });
    for (let i = 0; i < 20 && me.x < 420; i++) {
      me.v = 400;
      step(1 / 30, cam);
      if (inside(hall, me.x, me.y)) assert.ok(me.h + me.z > top - 1.3, `sank to ${me.h + me.z} under ${top}`);
    }
    assert.ok(me.x > 360);
  }
});
test('nothing is solid for someone who opened a link to a spot in the air', () => {
  put({ h: 5, held: true });
  assert.equal(solid(), false);
  me.held = false;
  assert.equal(solid(), true);
});
test('whoever is inside goes to the street, looking at the building', () => {
  const [x, y, a] = wayOut(262, 110);
  assert.deepEqual([x, y], [230, 110]);
  assert.ok(Math.abs(a - Math.PI / 2) < 1e-9);
});
test('without a street near, or with a building over it, it is the closest free spot', () => {
  const clear = ([x, y], list) => assert.ok(free([x, y], list, 5), `${x}, ${y}`);
  town([HOUSE], { street: false });
  const list = [{ P: HOUSE, top: 25 }];
  const out = wayOut(262, 110);
  clear(out, list);
  assert.ok(Math.hypot(out[0] - 262, out[1] - 110) < 14);
  const over = [HOUSE, box(222, 80, 240, 140)];
  town(over);
  clear(
    wayOut(262, 110),
    over.map((P) => ({ P, top: 25 })),
  );
  assert.equal(
    outside(0, 0, () => false),
    null,
  );
  assert.ok(!free([249.8, 110], list, 5), 'too close to move');
  assert.ok(free([260, 110], list, 24), 'on the roof');
});
test('gravity can go for the bunny and the rocket, and the others say why not', () => {
  for (const { kind } of RIDES) assert.ok(FREE[kind] || whyNot(kind).includes('gravity stays on'), kind);
  assert.deepEqual(Object.keys(FREE), ['bunny', 'rocket']);
});
// What the page remembers, as it was before walls and gravity were two switches.
const opened = async (saved) => {
  kept.set('city-ride-ui', JSON.stringify({ ...FALLBACK, v: 3, ...saved }));
  await loadConfig();
  const { ui } = await import('../../web/src/config.ts');
  return [ui.float, ui.walls];
};
test('someone new starts with gravity and solid buildings', async () => {
  await loadConfig();
  const { ui } = await import('../../web/src/config.ts');
  assert.deepEqual([ui.float, ui.walls], [false, true]);
});
test('older choices stay: gravity stays off for who had it off, and buildings are solid unless someone chose otherwise', async () => {
  assert.deepEqual(await opened({ float: true, walls: true }), [true, true]);
  assert.deepEqual(await opened({ float: false, walls: true }), [false, true]);
  assert.deepEqual(await opened({ float: true, walls: false }), [true, false]);
  put({ h: 5 });
  await opened({ float: true });
  assert.equal(solid(), true, 'the bunny too');
});
test('a card folds up far away, not while it is in view, and opens again near the home', () => {
  assert.equal(folds(false, 300, 20, 0), false);
  assert.equal(folds(false, 450, 20, 0), true);
  assert.equal(folds(false, 450, 20, 100), false, 'from higher up it can still be seen');
  assert.equal(folds(false, 900, 800, 0), false, 'opened from far off');
  assert.equal(folds(false, 1150, 800, 0), true);
  assert.equal(folds(true, 300, 20, 0), true, 'no flicker at the edge');
  assert.equal(folds(true, 200, 20, 0), false);
});
