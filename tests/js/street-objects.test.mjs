import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  model,
  near,
  streetObjects,
  spans,
  wires,
  looks,
  pointedAt,
  wordFor,
  photosAt,
  REACH,
  HIGH,
} from '../../web/src/street-objects.ts';
import { tiles } from '../../web/src/world.ts';
const read = (p) => JSON.parse(gunzipSync(readFileSync(new URL('../../' + p, import.meta.url)))),
  files = [read('public-data/nyc/objects.json.gz'), read('tests/fixtures/counties/06073.objects.json.gz')];
test('everything in the files has a model, a source and a licence', () => {
  for (const f of files) {
    assert.equal(f.source, 'Mapillary');
    assert.match(f.licence, /BY-SA/);
    assert.ok(f.types.length > 4);
    for (const t of f.types) assert.ok(model(t), t);
    for (const l of Object.values(f.squares))
      for (const [t, x, y, h] of l)
        assert.ok(f.types[t] && x >= 0 && x <= 5120 && y >= 0 && y <= 5120 && h >= 0 && h < 360);
  }
  assert.equal(model('sofa'), null);
});
test('models stand on the ground, are of a believable size and light', () => {
  const size = {
    light: [8, 9.5],
    pole: [9, 11.5],
    signal: [5.5, 7],
    bin: [0.8, 1.2],
    hydrant: [0.6, 1],
    stop: [2.4, 3.2],
    'speed 25': [2.4, 3.2],
  };
  for (const [k, [lo, hi]] of Object.entries(size)) {
    const g = model(k).geometry(),
      y = g.attributes.position.array.filter((_, i) => i % 3 === 1);
    assert.ok(Math.min(...y) >= 0 && Math.min(...y) < 0.1, k);
    assert.ok(Math.max(...y) > lo && Math.max(...y) < hi, k);
    assert.ok(y.length < 900, `${k} ${y.length}`);
  }
});
test('lamps and arms reach over the street, which is on the left', () => {
  for (const k of ['light', 'signal'])
    assert.ok(
      Math.min(
        ...model(k)
          .geometry()
          .attributes.position.array.filter((_, i) => i % 3 === 0),
      ) < -2,
    );
});
const data = {
  types: ['light', 'bin'],
  squares: {
    '0_0': [
      [0, 1000, 1000, 0],
      [0, 4000, 1000, 0],
      [1, 1000, 2500, 90],
    ],
    '1_0': [[1, 100, 1000, 0]],
  },
};
test('near ones only, also from the next square', () => {
  const n = near(data, 500, 100);
  assert.equal(n.bin.length, 1);
  assert.equal(n.bin[0][0], 522);
  assert.equal(n.light.length, 1);
  assert.equal(near(data, 5000, 5000).light, undefined);
  const many = { types: ['bin'], squares: { '0_0': Array.from({ length: 400 }, (_, i) => [0, i * 3, 0, 0]) } };
  const b = near(many, 0, 0).bin;
  assert.equal(b.length, 120);
  assert.ok(Math.max(...b.map((q) => q[3])) < 37);
});
test('they wait for their square, are drawn once it is there, and go away high up', () => {
  const made = [],
    me = { x: 20, y: 100, z: 0 },
    update = streetObjects(
      {
        add: (m) => {
          made.push(m);
          m.removeFromParent = () => (m.gone = true);
        },
      },
      data,
    ),
    count = () => made.reduce((s, m) => s + ((!m.gone && m.visible && m.count) || 0), 0);
  update(me);
  assert.equal(count(), 0, 'no square, no height');
  tiles.set('0_0', { i: 0, j: 0, H: new Float32Array(1089).fill(7) });
  update(me);
  assert.equal(count(), 1);
  const y = made.find((m) => m.count).instanceMatrix.array[13];
  assert.ok(Math.abs(y - 7.1) < 0.01);
  me.y = 200;
  update(me);
  assert.equal(count(), 2);
  me.z = HIGH + 1;
  update(me);
  assert.equal(count(), 0);
  me.z = 0;
  update(me);
  assert.equal(count(), 2);
  tiles.clear();
  assert.ok(REACH.light > 100);
});
test('a wire runs from pole to pole along the street, once, and not across it or too far', () => {
  const row = [
      [0, 0, 0],
      [2, 40, 180],
      [0, 80, 5],
    ],
    side = [30, 40, 0],
    far = [0, 230, 0];
  assert.deepEqual(
    spans([...row, side, far])
      .map((p) => p.join())
      .sort(),
    ['0,1', '1,2'],
  );
  assert.deepEqual(
    spans([
      [0, 0, 0],
      [0, 40, 90],
    ]),
    [],
    'the next pole stands along another street',
  );
});
test('wires hang between the tops and never cross over', () => {
  const p = [
      [0, 0, 0],
      [0, 40, 180],
    ],
    w = wires(p, [10, 12]),
    y = w.filter((_, i) => i % 3 === 1),
    x = w.filter((_, i) => i % 3 === 0);
  assert.equal(w.length, 4 * 6 * 2 * 3);
  assert.ok(Math.min(...y) > 14 && Math.max(...y) < 12 + 9.95 * looks(0, 40).tall + 0.01);
  for (let k = 0; k < 4; k++) {
    const one = x.slice(k * 12, k * 12 + 12);
    assert.ok(Math.max(...one) - Math.min(...one) < 0.01, 'a wire stays on its side');
  }
  assert.deepEqual(wires(p, [10, null]), [], 'no wire to a pole whose ground is not loaded');
});
test('poles differ, but a pole always looks the same', () => {
  const l = Array.from({ length: 60 }, (_, i) => looks(i * 41, i * 13));
  assert.ok(new Set(l.map((q) => q.tall)).size > 3);
  const cans = l.filter((q) => q.can).length;
  assert.ok(cans > 8 && cans < 35, `${cans}`);
  assert.deepEqual(looks(5, 9), looks(5, 9));
});
test('a click finds the closest thing on its line, and the link leads to its photos', () => {
  const here = {
      pole: [
        [0, 20, 0, 20],
        [0, 40, 0, 40],
      ],
      bin: [[3, 10, 0, 10]],
      can: [[0, 5, 0, 5]],
    },
    eye = (way, z = 2) => ({ from: [0, 0, z], way }),
    flat = () => 0;
  assert.equal(pointedAt(eye([0, 1, 0]), here, flat).y, 20);
  assert.equal(pointedAt(eye([0.3, 1, -0.13]), here, flat).type, 'bin');
  assert.equal(pointedAt(eye([1, 0, 0]), here, flat), null);
  assert.equal(pointedAt(eye([0, 1, 0.6]), here, flat), null, 'over the top');
  assert.equal(
    pointedAt(eye([0, 1, 0]), here, () => null),
    null,
  );
  for (const f of files) for (const t of f.types) assert.notEqual(wordFor(t), 'Something on the street', t);
  assert.equal(wordFor('speed 35'), 'Speed limit sign, 35 mph');
  assert.equal(photosAt([33.9, -84.3]), 'https://www.mapillary.com/app/?lat=33.900000&lng=-84.300000&z=19');
});
test('switched off, nothing is drawn', () => {
  const made = [],
    me = { x: 100, y: 100, z: 0 };
  tiles.set('0_0', { i: 0, j: 0, H: new Float32Array(1089) });
  const update = streetObjects(
      {
        add: (m) => {
          made.push(m);
          m.removeFromParent = () => (m.gone = true);
        },
      },
      data,
    ),
    count = () => made.reduce((s, m) => s + ((!m.gone && m.visible && m.count) || 0), 0);
  update(me);
  assert.ok(count() > 0);
  update.clear();
  assert.equal(count(), 0);
  update(me);
  assert.ok(count() > 0);
  tiles.clear();
});
