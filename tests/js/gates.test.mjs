// Gates: which ones are near, that they are as wide as the map says, and that they are open when someone gets there.
import './fake-canvas.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../web/vendor/three.module.min.js';
import { MOST, REACH, gateways, near, part, pose, shown, work } from '../../web/src/gates.ts';
import { tiles } from '../../web/src/world.ts';

const TYPES = ['gate', 'swing', 'sliding', 'lift', 'foot', 'bollard'],
  file = (squares) => ({ source: 'Made up', url: '', licence: '', types: TYPES, squares }),
  one = (kind, w, open = 0, side = 1) => ({ kind, w, open, side, x: 0, y: 0, a: 0, z: 0 });
// Every part of a gate as a box in its own metres: across, along and up.
function boxes(g) {
  const out = [];
  pose(g, (name, x, y, { turn = 0, tilt = 0, from = 0, long = 1, tall = 1, up = 0 } = {}) => {
    const geometry = part(name),
      m = new T.Matrix4()
        .makeTranslation(x, up, -y)
        .multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(0, turn, tilt, 'YZX')))
        .multiply(new T.Matrix4().makeTranslation(from, 0, 0))
        .multiply(new T.Matrix4().makeScale(long, tall, 1)),
      v = new T.Vector3(),
      b = { name, x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, top: -1e9 };
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m);
      b.x0 = Math.min(b.x0, v.x);
      b.x1 = Math.max(b.x1, v.x);
      b.y0 = Math.min(b.y0, -v.z);
      b.y1 = Math.max(b.y1, -v.z);
      b.top = Math.max(b.top, v.y);
    }
    out.push(b);
  });
  return out;
}
const solid = (b) => b.top > 0.3;
test('closed, every kind reaches across its opening, and its posts stand outside', () => {
  for (const kind of ['gate', 'swing', 'sliding', 'lift', 'foot'])
    for (const w of [1.8, 4.5, 8, 12]) {
      const all = boxes(one(kind, w)).filter(solid),
        posts = all.filter((b) => ['post', 'pillar', 'motor'].includes(b.name)),
        leaves = all.filter((b) => !posts.includes(b));
      for (const p of posts)
        assert.ok(p.x1 <= -w / 2 + 0.05 || p.x0 >= w / 2 - 0.05, `${kind} ${w}: a post in the way`);
      // No gap wide enough to look open.
      let to = -w / 2;
      for (const b of leaves.sort((a, b) => a.x0 - b.x0)) {
        assert.ok(b.x0 - to < 0.3, `${kind} ${w}: a gap at ${to}`);
        to = Math.max(to, b.x1);
      }
      assert.ok(w / 2 - to < 0.3, `${kind} ${w}: ends at ${to}`);
    }
});
test('open, nothing is in the way of who goes through', () => {
  for (const kind of ['gate', 'swing', 'sliding', 'lift', 'foot'])
    for (const w of [1.8, 4.5, 8])
      for (const side of [1, -1])
        for (const b of boxes(one(kind, w, 1, side)).filter(solid)) {
          const middle = w / 2 - Math.max(0.3, w * 0.13);
          // The arm of a lift gate may reach in above.
          if (b.name === 'arm' && b.top > 2 && b.x0 < -middle) continue;
          assert.ok(
            b.x1 <= -middle || b.x0 >= middle || b.name === 'arm',
            `${kind} ${w} ${b.name}: ${b.x0} to ${b.x1}`,
          );
        }
  for (const b of boxes(one('bollard', 8, 1))) assert.ok(b.top < 0, 'bollards in a street are in the ground');
  assert.ok(boxes(one('bollard', 1.8, 1)).every((b) => b.top > 0.8));
});
test('a kind the map has no name for is a plain gate', () => {
  assert.deepEqual(boxes(one('something new', 4.5)), boxes(one('gate', 4.5)));
});
test('only the near ones, each once, and those that are there stay as they are', () => {
  const d = file({
    '0_0': [
      [0, 5000, 100, 90, 80],
      [3, 100, 100, 0, 45],
    ],
    '1_0': [[0, -119, 100, 90, 80]], // the first one again, from the county next door
  });
  const all = near(d, 490, 10);
  assert.equal(all.length, 1);
  assert.deepEqual([all[0].x, all[0].y, all[0].w, all[0].kind], [500, 10, 8, 'gate']);
  assert.equal(all[0].a, Math.PI / 2);
  all[0].open = 0.5;
  assert.equal(near(d, 480, 10, all)[0], all[0]);
  assert.equal(near(d, 500 + REACH + 1, 10).length, 0);
  const many = file({ '0_0': Array.from({ length: 200 }, (_, n) => [0, 20 * n, 100, 0, 45]) });
  assert.equal(near(many, 200, 10).length, MOST);
});
const ride = (v, kind = 'gate', from = -200) => {
  const g = one(kind, 4.5),
    me = { x: 0, y: from, v, z: 0 },
    dt = 1 / 60;
  while (me.y < -0.5) {
    me.y += v * dt;
    work([g], dt, me, []);
  }
  return g;
};
test('it is open when a rider gets there, slow or fast, and its leaves swing away from them', () => {
  for (const v of [3, 9, 40, 120]) assert.equal(ride(v).open, 1, `${v} m/s`);
  assert.equal(ride(9).side, 1);
  const g = one('gate', 4.5);
  work([g], 0.1, { x: 0, y: 5, v: 3, z: 0 }, []);
  assert.equal(g.side, -1);
});
test('it is open for a rider who speeds up right before it', () => {
  const g = one('gate', 4.5),
    me = { x: 0, y: -40, v: 0, z: 0 },
    dt = 1 / 60;
  let before = 0;
  while (me.y < -3) {
    me.v += 80 * dt;
    me.y += me.v * dt;
    work([g], dt, me, []);
    assert.ok(g.open >= before, 'never back on the way');
    before = g.open;
  }
  assert.equal(g.open, 1);
});
test('it opens for cars, closes behind them, and stays shut for who flies over', () => {
  const g = one('gate', 8),
    far = { x: 0, y: -100, v: 0, z: 0 };
  assert.equal(work([g], 0.1, { ...far, y: 0, z: 60 }, []), false);
  for (let n = 0; n < 20; n++) work([g], 0.1, far, [{ x: 0, y: -15, a: 0 }]);
  assert.equal(g.open, 1);
  for (let n = 0; n < 40; n++) work([g], 0.1, far, []);
  assert.equal(g.open, 0);
  assert.equal(work([g], 0.1, far, []), false, 'nothing to draw again');
  for (const c of [
    { x: 0, y: -8, a: Math.PI / 2 }, // on the street in front of it
    { x: 12, y: -8, a: 0 }, // on another one beside it
  ])
    assert.equal(work([g], 0.1, far, [c]), false);
});
test('drawn on the ground of its square once that is there, and not from high up', () => {
  const scene = new T.Scene(),
    g = gateways(scene),
    me = { x: 90, y: 10, v: 0, z: 0 },
    group = scene.children[0],
    drawn = () => group.children.reduce((n, o) => n + (o.visible ? o.count : 0), 0);
  g.show(file({ '0_0': [[1, 1000, 200, 30, 45]] }));
  g.look(me);
  assert.equal(drawn(), 0);
  tiles.set('0_0', { i: 0, j: 0, H: new Float32Array(1089).fill(7) });
  g.look(me);
  const n = drawn();
  assert.equal(shown.all.length, 1, 'one gate for the X-ray view, of whatever many parts');
  assert.ok(group.children.every((o) => o.name === 'mapped gate'));
  assert.ok(n > 2 && n < 12);
  const at = new T.Vector3().setFromMatrixPosition(
    new T.Matrix4().fromArray(group.children.find((o) => o.count === 2).instanceMatrix.array),
  );
  assert.ok(Math.abs(at.y - 7.14) < 1e-5);
  // Half the opening and a bit from the middle, at a right angle to the way through.
  assert.ok(Math.abs(Math.hypot(at.x - 100, -at.z - 20) - 2.37) < 1e-4);
  assert.ok(Math.abs((at.x - 100) * Math.sin(Math.PI / 6) + (-at.z - 20) * Math.cos(Math.PI / 6)) < 1e-4);
  for (let i = 0; i < 90; i++) g.step(1 / 60, me, []);
  assert.equal(g.all[0].open, 1);
  assert.equal(drawn(), n);
  g.look({ ...me, z: 300 });
  assert.equal(group.visible, false);
  assert.equal(shown.all.length, 0);
  g.show(null);
  g.look(me);
  assert.equal(group.visible, false);
  tiles.clear();
});
test('a whole district of gates fits', () => {
  const scene = new T.Scene(),
    g = gateways(scene);
  tiles.set('0_0', { i: 0, j: 0, H: new Float32Array(1089) });
  g.show(file({ '0_0': Array.from({ length: 80 }, (_, n) => [n % 6, 300 + 20 * n, 100 + 30 * (n % 9), n, 120]) }));
  g.look({ x: 100, y: 20, z: 0 });
  for (const o of scene.children[0].children) {
    assert.ok(o.count <= o.instanceMatrix.count);
    assert.ok(o.instanceMatrix.array.slice(0, o.count * 16).every(Number.isFinite));
    for (let i = 0; i < o.count; i++) assert.equal(o.instanceMatrix.array[i * 16 + 15], 1, 'none was lost in growing');
  }
  tiles.clear();
});
