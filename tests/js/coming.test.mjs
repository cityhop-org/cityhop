// The land where squares are still to come: it has no holes, meets its neighbours, goes when they come, and nobody on it is thrown about.
import './fake-canvas.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {} } });
globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;
globalThis.ImageBitmap ??= class {};
globalThis.HTMLCanvasElement ??= class {};
const { horizon, painted, pattern } = await import('../../web/src/horizon.ts'),
  { tiles, world, plain, at } = await import('../../web/src/world.ts'),
  { step, me, pick, RIDES } = await import('../../web/src/rider.ts'),
  { appear, sunk } = await import('../../web/src/appear.ts'),
  { Scene, PerspectiveCamera, Mesh } = await import('../../web/vendor/three.module.min.js');
const hill = (x, y) => 40 + 9 * Math.sin(x / 150) + 7 * Math.cos(y / 110),
  square = (i, j, height = hill) => ({
    i,
    j,
    H: new Float32Array(1089).map((_, n) => height(i * 512 + (n % 33) * 16, j * 512 + Math.floor(n / 33) * 16)),
    g: {},
  }),
  stand = (t) => tiles.set(`${t.i}_${t.j}`, t);
let scene, land;
const draw = (n = 400) => {
  for (let k = 0; k < n; k++) land(me);
};
beforeEach(() => {
  tiles.clear();
  const set = new Set();
  for (let i = -9; i < 9; i++) for (let j = -9; j < 9; j++) set.add(`${i}_${j}`);
  world.idx = { set };
  Object.assign(me, { x: 256, y: 256, a: 0, v: 0, z: 0, vz: 0, h: null, floor: 0, held: false });
  scene = new Scene();
  land = horizon(scene, tiles);
});
test('a piece covers its square once, and all of it looks up', () => {
  const { at, index, skin } = pattern();
  let all = 0;
  for (let q = 0; q < index.length; q += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at[index[q + k]]),
      twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    assert.ok(twice > 0, `triangle ${q / 3}`);
    if (q < skin) all += twice / 2;
  }
  assert.equal(all, 512 * 512);
});
test('there is land wherever no square stands, and it meets those that do', () => {
  stand(square(0, 0));
  stand(square(0, 1));
  draw();
  for (let x = -700; x < 1200; x += 90)
    for (let y = -700; y < 1200; y += 90)
      assert.equal(plain.height(x, y) === null, at(x, y) !== null, `at ${x}, ${y} is one of the two`);
  for (let y = 0; y <= 1024; y += 8) {
    const here = at(511.999, Math.min(y, 1023.99));
    assert.ok(Math.abs(plain.height(512.001, Math.min(y, 1023.99)) - here) < 0.05, `at ${y}`);
  }
});
test('it goes where a square comes, and lies again where one went', () => {
  stand(square(0, 0));
  draw();
  const mesh = scene.children[0],
    drawn = () => mesh.geometry.groups[0].count + mesh.geometry.groups[1].count,
    before = drawn();
  assert.ok(plain.height(700, 100) !== null);
  stand(square(1, 0));
  land(me);
  assert.equal(plain.height(700, 100), null, 'in the same frame');
  assert.equal(drawn(), before - pattern().index.length);
  tiles.delete('1_0');
  draw();
  assert.ok(plain.height(700, 100) !== null);
});
test('after a jump far away the land goes on as it was until something is there', () => {
  stand(square(0, 0, () => 25));
  draw();
  tiles.clear();
  me.x = 3000;
  draw();
  assert.ok(Math.abs(plain.height(3000, 256) - 25) < 0.01);
});
test('a rider on it is not thrown when the real square is lower or higher', () => {
  const cam = new PerspectiveCamera();
  for (const kind of ['bunny', 'wheels', 'feet'])
    for (const [real, z] of [
      [34, 0],
      [46, 0],
      [34, 60],
      [46, 60],
    ]) {
      if (z && kind !== 'bunny') continue; // they would fall
      tiles.clear();
      pick(RIDES.findIndex((r) => r.kind === kind));
      stand(square(0, 0, () => 40));
      me.held = z > 0;
      Object.assign(me, { x: 600, y: 256, z, vz: 0, h: null, v: 0 });
      draw();
      step(0.016, cam);
      assert.ok(Math.abs(me.h - 40) < 0.01, 'stands on the land');
      stand(square(1, 0, () => real));
      let high = me.h + me.z,
        most = 0;
      for (let n = 0; n < 200; n++) {
        step(0.016, cam);
        most = Math.max(most, Math.abs(me.h + me.z - high));
        high = me.h + me.z;
        assert.ok(high >= real - 0.01, `${kind} is in the ground`);
        assert.ok(me.z <= z + 0.01, `${kind} was thrown to ${me.z}`);
      }
      assert.ok(Math.abs(me.h - real) < 0.1, `${kind} got to ${me.h}, not ${real}`);
      if (z || real < 40) assert.ok(most < 0.5, `${kind} moved ${most} m in one frame`);
    }
});
test('one can ride on where a square is to come or did not come, and not off the map', () => {
  const cam = new PerspectiveCamera();
  pick(RIDES.findIndex((r) => r.kind === 'bunny'));
  stand(square(0, 0));
  Object.assign(me, { x: 500, a: Math.PI / 2 });
  for (let n = 0; n < 60; n++) {
    me.v = 40;
    step(0.016, cam);
  }
  assert.ok(me.x > 530);
  Object.assign(me, { x: -4600, a: -Math.PI / 2 });
  for (let n = 0; n < 60; n++) {
    me.v = 40;
    step(0.016, cam);
  }
  assert.ok(me.x >= -4608 && me.v === 0, 'the last one on the list');
});
test('houses come up out of the ground, while someone rides', async () => {
  const { built } = await import('../../web/src/world.ts'),
    rise = appear(),
    [house, ground] = [new Mesh(), new Mesh()],
    t = { ...square(3, 3), g: { children: [house, ground] } };
  ground.renderOrder = -2;
  const came = () => {
    for (const f of built) f(t);
  };
  stand(t);
  came();
  assert.equal(house.position.y, 0, 'at the start they stand at once');
  world.firstMs = 1;
  came();
  assert.ok(house.position.y < -10 && ground.position.y === 0);
  let y = house.position.y;
  for (let n = 0; n < 50; n++) {
    rise(0.016);
    assert.ok(house.position.y >= y);
    y = house.position.y;
  }
  assert.equal(y, 0);
  assert.equal(sunk(9), 0);
  tiles.set('3_3', { ...t });
  came();
  assert.equal(house.position.y, 0, 'nor one that is only made again');
  world.firstMs = 0;
});
test('it has the colour that the ground shader makes of the picture', () => {
  const lawn = [0.1, 0.18, 0.05],
    gravel = [0.3, 0.27, 0.22],
    warm = ([r, g, b]) => r > g && g > b;
  assert.ok(painted(lawn, 0, 0, 1)[1] > painted(lawn, 0, 0, 1)[0], 'a lawn is green');
  assert.ok(painted(lawn, 1, 0, 1)[1] > painted(lawn, 1, 0, 1)[0], 'also in a city');
  assert.ok(warm(painted(gravel, 0, 1, 1)) && warm(painted(gravel, 0, 2, 1)), 'a desert is sand');
  const [r, , b] = painted(gravel, 1, 0, 1);
  assert.ok(Math.abs(r - b) < 0.05, 'between the houses of a city it is paved');
});
