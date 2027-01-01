// The rules of the simulated traffic, on small made-up road networks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Network,
  Traffic,
  busyness,
  level,
  darkness,
  guessClass,
  pathAt,
  SIDE,
  MAIN,
  FAST,
  LANE,
  GONE,
} from '../../web/src/traffic-model.js';
const seeded =
  (s = 1) =>
  () =>
    ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) | 0) >>> 0) / 2 ** 32;
const AWAY = { x: 0, y: 400, a: 0, v: 0 },
  line = (x0, y0, x1, y1, n = 8) =>
    Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
// A simulator that adds no cars by itself, on one straight main road going east from x=-400 to 400.
function empty(roads = [['Test Road', line(-400, 0, 400, 0)]]) {
  const t = new Traffic(seeded());
  t.net.add('0_0', roads, 0, 0);
  t.next = Infinity;
  t.lx = AWAY.x;
  t.ly = AWAY.y;
  return t;
}
const eastbound = (t) => t.net.lanes.find((L) => !L.rev),
  run = (t, s, me, f) => {
    for (let i = 0; i < s * 30; i++) {
      t.step(1 / 30, me);
      f?.(i / 30);
    }
  };
// Overlap between two cars' rectangles, by how close their middles are along and across the first car.
const hit = (a, b) => {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    f = dx * Math.sin(a.a) + dy * Math.cos(a.a),
    r = dx * Math.cos(a.a) - dy * Math.sin(a.a);
  return Math.cos(a.a - b.a) > 0.8 && Math.abs(f) < (a.len + b.len) / 2 - 0.2 && Math.abs(r) < 1.6;
};

test('the day has two rush hours and a quiet night', () => {
  for (const h of [7.5, 8, 17, 18]) assert.equal(level(h), 'heavy', `at ${h}`);
  for (const h of [0, 2, 3, 4, 24]) assert.equal(level(h), 'almost none', `at ${h}`);
  assert.ok(busyness(13) < busyness(8) * 0.7);
  assert.ok(busyness(13) > busyness(3) * 10);
  for (let h = 0; h < 24; h += 0.25) {
    assert.ok(busyness(h) > 0 && busyness(h) <= 1);
    assert.ok(Math.abs(busyness(h) - busyness(h + 0.25)) < 0.13, `jump at ${h}`);
  }
});

test('dark at night, light at noon', () => {
  assert.equal(darkness(12), 0);
  assert.equal(darkness(3), 1);
  assert.ok(darkness(18) > 0.3 && darkness(18) < 1);
});

test('road class comes from the name and the length', () => {
  assert.equal(guessClass('Mount Vernon Road', 100), MAIN);
  assert.equal(guessClass('Ashford Mill Road Northeast', 100), MAIN);
  assert.equal(guessClass('Leiden Court', 300), SIDE);
  assert.equal(guessClass('Roberts Drive', 2000), MAIN);
  assert.equal(guessClass('Atlanta Bypass / The Perimeter', 10), FAST);
});

test('roads join across a tile border, split at junctions, and unload cleanly', () => {
  const n = new Network();
  n.add(
    '0_0',
    [
      [
        'A Road',
        [
          [0, 100],
          [256, 100],
          [512, 100],
        ],
      ],
      [
        'B Court',
        [
          [256, 100],
          [256, 300],
        ],
      ],
    ],
    0,
    0,
  );
  n.add(
    '1_0',
    [
      [
        'A Road',
        [
          [0, 100],
          [512, 100],
        ],
      ],
    ],
    512,
    0,
  );
  const border = n.nodes.get('5120,1000');
  assert.equal(border.ins.length, 2);
  assert.equal(border.outs.length, 2);
  assert.equal(border.junction, false);
  assert.equal(n.nodes.get('2560,1000').junction, true);
  assert.equal(n.lanes.length, 8);
  n.remove('1_0');
  assert.equal(border.outs.length, 1);
  assert.equal(n.roads.get('A Road').metres, 512);
  n.remove('0_0');
  assert.equal(n.nodes.size, 0);
  assert.equal(n.roads.size, 0);
});

test('halves of a divided road are one-way, ordinary roads are not', () => {
  const n = new Network();
  n.add(
    '0_0',
    [
      [
        'Big Parkway',
        [
          [0, 100],
          [500, 100],
        ],
      ],
      [
        'Big Parkway',
        [
          [500, 115],
          [0, 115],
        ],
      ],
      [
        'Small Court',
        [
          [0, 300],
          [100, 300],
        ],
      ],
    ],
    0,
    0,
  );
  for (const L of n.lanes) assert.equal(L.closed, L.road.name === 'Big Parkway' && L.rev);
});

test('cars keep right in both directions', () => {
  const t = empty();
  const e = t.place(eastbound(t), 100),
    w = t.place(eastbound(t).back, 100);
  run(t, 1, AWAY);
  assert.ok(Math.abs(e.y + LANE) < 0.01);
  assert.ok(Math.abs(w.y - LANE) < 0.01);
  assert.ok(Math.sin(e.a) > 0.99);
  assert.ok(Math.sin(w.a) < -0.99);
});

test('a car crosses a tile border without a jump', () => {
  const t = empty([['A Road', line(0, 0, 512, 0)]]);
  t.net.add('1_0', [['A Road', line(0, 0, 512, 0)]], 512, 0);
  const c = t.place(t.net.tiles.get('0_0')[0], 480, 12);
  let x = c.x;
  run(t, 8, { x: 500, y: 300, a: 0, v: 0 }, () => {
    assert.ok(c.x - x >= 0 && c.x - x < 1, `step ${c.x - x}`);
    x = c.x;
  });
  assert.ok(c.x > 560);
  assert.ok(Math.abs(c.y + LANE) < 0.01);
});

test('a fast car queues behind a stopped one', () => {
  const t = empty(),
    L = eastbound(t),
    a = t.place(L, 300, 0),
    b = t.place(L, 100, 16);
  run(t, 25, AWAY, () => {
    a.s = 300;
    a.v = 0;
    assert.ok(!hit(a, b));
  });
  assert.ok(b.v < 0.3);
  const gap = a.s - b.s - (a.len + b.len) / 2;
  assert.ok(gap > 1 && gap < 4, `gap ${gap}`);
});

test('cars follow a slow rider in the lane and never touch', () => {
  const t = empty(),
    L = eastbound(t),
    c = t.place(L, 100, 16),
    me = { x: -250, y: -LANE, a: Math.PI / 2, v: 5 };
  run(t, 40, me, () => {
    me.x += me.v / 30;
    assert.ok(me.x - c.x > c.len / 2 + 3, `distance ${me.x - c.x}`);
  });
  assert.ok(Math.abs(c.v - 5) < 0.7, `speed ${c.v}`);
  assert.ok(me.x - c.x < 30);
});

test('cars edge past a rider parked on the centre line', () => {
  const t = empty(),
    c = t.place(eastbound(t), 100, 16),
    me = { x: -200, y: 0, a: Math.PI / 2, v: 0 };
  let near = 99;
  run(
    t,
    30,
    me,
    () =>
      (near = Math.min(
        near,
        Math.hypot(Math.max(0, Math.abs(c.x - me.x) - c.len / 2), Math.max(0, Math.abs(c.y) - 0.93)),
      )),
  );
  assert.ok(c.x > me.x + 20);
  assert.ok(near > 1, `clearance ${near}`);
});

test('an oncoming car stops for a rider in its lane', () => {
  const t = empty(),
    c = t.place(eastbound(t), 100, 16),
    me = { x: -150, y: -LANE, a: -Math.PI / 2, v: 0 };
  run(t, 20, me);
  assert.ok(c.v < 0.2);
  assert.ok(me.x - c.x > c.len / 2 + 1);
});

test('a dead end is a smooth turn back', () => {
  const t = empty([
      [
        'Short Court',
        [
          [0, 0],
          [80, 0],
        ],
      ],
    ]),
    c = t.place(eastbound(t), 40, 8);
  let x = c.x,
    y = c.y,
    a = c.a;
  run(t, 14, AWAY, () => {
    assert.ok(Math.hypot(c.x - x, c.y - y) < 0.9);
    assert.ok(Math.cos(c.a - a) > 0.8, 'heading jump');
    x = c.x;
    y = c.y;
    a = c.a;
  });
  assert.ok(c.route[0].rev);
  assert.ok(c.y > 1);
});

test('busy crossing: cars get through and do not overlap', () => {
  const t = new Traffic(seeded(7)),
    me = { x: 30, y: 30, a: 0, v: 0 };
  t.net.add(
    '0_0',
    [
      [
        'Main Road',
        [
          [-450, 0],
          [0, 0],
          [450, 0],
        ],
      ],
      [
        'Cross Road',
        [
          [0, -450],
          [0, 0],
          [0, 450],
        ],
      ],
      [
        'Side Court',
        [
          [200, 0],
          [200, 200],
        ],
      ],
    ],
    0,
    0,
  );
  t.setHour(8);
  let bad = 0,
    pairs = 0,
    through = 0;
  const seen = new Set();
  run(t, 150, me, (s) => {
    if (s < 4) return;
    for (const c of t.cars) {
      if (c.prev && c.prev.to.phases) seen.add(c);
      for (const d of t.cars)
        if (c !== d) {
          pairs++;
          bad += hit(c, d);
        }
    }
  });
  through = seen.size;
  assert.ok(t.cars.length > 25, `cars ${t.cars.length}`);
  assert.ok(through > 12, `through ${through}`);
  assert.ok(bad / pairs < 1e-4, `overlaps ${bad} of ${pairs}`);
});

test('rush hour has far more cars than night, and main roads more than side streets', () => {
  const count = (h) => {
    const t = new Traffic(seeded(3));
    t.net.add(
      '0_0',
      [
        ['Main Road', line(-450, 0, 450, 0)],
        ['Quiet Lane', line(-450, 200, 450, 200)],
      ],
      0,
      0,
    );
    t.setHour(h);
    run(t, 3, { x: 0, y: 60, a: 0, v: 0 });
    return [MAIN, SIDE].map((k) => t.cars.filter((c) => c.route[0].road.cls === k).length);
  };
  const [rush, side] = count(8),
    [night] = count(3);
  assert.ok(rush > 30, `rush ${rush}`);
  assert.ok(night <= 2, `night ${night}`);
  assert.ok(side * 3 < rush);
});

test('after the first fill, cars only appear and vanish out of sight', () => {
  const t = new Traffic(seeded(5)),
    me = { x: -1400, y: 0, a: Math.PI / 2, v: 12 };
  t.net.add('0_0', [['Main Road', line(-2000, 0, 2000, 0, 40)]], 0, 0);
  t.setHour(13);
  run(t, 5, me, () => (me.x += 0.4));
  const P = new Map();
  const snap = () => {
    P.clear();
    for (const c of t.cars) P.set(c, c.x);
  };
  snap();
  run(t, 60, me, () => {
    me.x += 0.4;
    const now = new Set(t.cars);
    for (const c of now)
      if (!P.has(c)) {
        const d = c.x - me.x;
        assert.ok(d > 400 || d < -100, `appeared at ${d}`);
      }
    for (const [c, x] of P)
      if (!now.has(c)) {
        const d = x - me.x;
        assert.ok(d > 400 || d < -100, `vanished at ${d}`);
      }
    snap();
  });
  assert.ok(t.cars.every((c) => Math.hypot(c.x - me.x, c.y - me.y) <= GONE + 2));
});

test('pathAt gives finite points far ahead', () => {
  const t = empty(),
    c = t.place(eastbound(t), 200, 10);
  run(t, 0.1, AWAY);
  for (const d of [-9, 0, 40, 4000]) {
    const p = pathAt(c, d);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.a));
  }
});
