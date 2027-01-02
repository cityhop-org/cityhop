// Sound: what plays when, where it comes from, and that nothing new is made while someone rides. The browser's audio is a stand-in.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeAudio } from './fake-audio.mjs';
import { around } from '../../web/src/sound/around.ts';
import { hear, nothing } from '../../web/src/sound/ears.ts';
import { fill, LOUD } from '../../web/src/sound/noise.ts';
import { breeze, CARS, chirping, closest, singing, swell } from '../../web/src/sound/places.ts';
import { engine, GROUNDS, windOf } from '../../web/src/sound/riding.ts';
import { sound } from '../../web/src/sound/sound.ts';
const dice = () => {
  let n = 5;
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
};
const rider = (o) => ({ x: 0, y: 0, a: 0, v: 0, h: 0, dist: 0, z: 0, vz: 0, floor: 0, held: false, ...o });
// A square with a street along x = 100, trees around 30, 30 when asked for, and water east of x = 400.
function square({ trees = 0, water = false, sea = false, shops = 0 } = {}) {
  const wet = new Uint8Array(1024);
  if (water) for (let n = 0; n < 1024; n++) wet[n] = n % 32 >= 25 ? 1 : 0;
  return {
    i: 0,
    j: 0,
    g: {},
    sea,
    wet,
    cells: Array.from({ length: trees }, (_, i) => [15 + (i % 5), 15 + Math.floor(i / 5)]).flat(),
    roads: [
      [
        'Main Street',
        [
          [100, 0],
          [100, 512],
        ],
      ],
    ],
    places: Array.from({ length: shops }, (_, i) => ({ x: 120, y: 30 + i, z: 0, name: 'Shop', cat: 'cafe' })),
  };
}
function town({
  me,
  kind = 'bunny',
  sun = 12,
  weather = 'clear',
  dark = 0,
  cars = [],
  people = 1,
  city = false,
  ...of
} = {}) {
  const now = { sun, hour: sun, weather };
  return {
    me: rider({ x: 40, y: 40, ...me }),
    tiles: new Map([['0_0', square(of)]]),
    kind: () => kind,
    gait: { n: 0, hard: 1 },
    cars: () => cars,
    shown: () => now,
    dark: () => dark,
    people: () => people,
    city: () => city,
    mph: () => 70,
    now,
  };
}
const car = (x, y, v = 12) => ({ x, y, v });
function play(w, seconds = 2) {
  const ctx = new FakeAudio(),
    s = sound(ctx, w, dice()),
    go = (time) => {
      for (let i = 0; i < time * 60; i++) {
        ctx.currentTime += 1 / 60;
        s.step(1 / 60);
      }
      return s.levels();
    };
  return { ctx, s, go, first: go(seconds) };
}
test('a sound is quieter far away, comes from its side, and is duller behind', () => {
  const me = rider(),
    at = (x, y) => ({ ...hear(me, x, y, 10, 100, nothing()) });
  assert.ok(at(0, 5).gain > at(0, 20).gain && at(0, 20).gain > at(0, 80).gain);
  assert.equal(at(0, 100).gain, 0);
  assert.ok(at(30, 0).pan > 0.5 && at(-30, 0).pan < -0.5); // they look north
  assert.ok(Math.abs(at(0, 30).pan) < 1e-9);
  assert.ok(at(0, -30).cut < at(0, 30).cut && at(0, -30).gain < at(0, 30).gain);
  assert.ok(Math.abs(hear(rider({ a: Math.PI / 2 }), 30, 0, 10, 100, nothing()).pan) < 1e-9, 'turned to it');
  assert.ok(hear(rider({ z: 90 }), 0, 1, 10, 100, nothing()).gain < 0.02, 'from up there');
});
test('noise is as loud as it should be, and has no seam', () => {
  for (const colour of ['white', 'pink', 'brown', 'drops']) {
    const x = fill(new Float32Array(40000), colour, 8000, dice()),
      rms = Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length);
    assert.ok(Math.abs(rms - LOUD) < 0.01, `${colour}: ${rms}`);
  }
  const x = fill(new Float32Array(40000), 'brown', 8000, dice());
  let step = 0;
  for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
  assert.ok(Math.abs(x[0] - x.at(-1)) <= step * 1.5, 'from its end to its beginning is a step like any other');
});
test('it finds the trees, the water and the shops, and what is underfoot', () => {
  const look = (o) => {
    const w = town(o),
      a = around(w, dice());
    for (let i = 0; i < 4; i++) a.look();
    return a.near;
  };
  assert.equal(look({ trees: 12 }).trees, 12);
  assert.ok(look({ trees: 12 }).perches[0] > 20);
  assert.equal(look({}).water.d, Infinity);
  const sea = look({ water: true, sea: true, me: { x: 380 } });
  assert.ok(sea.water.sea && sea.water.d < 40, `${sea.water.d}`);
  assert.equal(look({ shops: 9, me: { x: 100 } }).shops.n, 9);
  assert.equal(look({ shops: 9, me: { x: 400 } }).shops.n, 0);
  assert.equal(look({}).under, 'grass');
  assert.equal(look({ city: true }).under, 'street');
  assert.equal(look({ me: { x: 103 } }).under, 'street');
  assert.equal(look({ me: { floor: 9, z: 9 } }).under, 'roof');
  assert.equal(look({ weather: 'snow' }).under, 'snow');
  assert.equal(look({ water: true, me: { x: 450 } }).under, 'water');
  // Water is looked for before the ground, so sand is known by then.
  assert.equal(look({ water: true, sea: true, me: { x: 380 } }).under, 'sand');
});
test('birds sing by day near trees, most in the morning, and crickets at night', () => {
  assert.ok(singing(20, 7.5, 0, 'clear') > singing(20, 13, 0, 'clear'));
  assert.equal(singing(0, 9, 0, 'clear'), 0);
  assert.equal(singing(20, 23, 1, 'clear'), 0);
  assert.ok(singing(20, 9, 0, 'rain') < 0.2 * singing(20, 9, 0, 'clear'));
  assert.equal(chirping(20, 0, 'clear'), 0);
  assert.ok(chirping(20, 1, 'clear') > 0.9);
  assert.equal(chirping(20, 1, 'snow'), 0);
  assert.equal(chirping(0, 1, 'clear'), 0);
});
test('waves come and go, and never jump', () => {
  let most = 0;
  for (let t = 0; t < 30; t += 0.05) {
    assert.ok(swell(t, 9) >= 0 && swell(t, 9) <= 1);
    most = Math.max(most, Math.abs(swell(t + 0.05, 9) - swell(t, 9)));
  }
  assert.ok(most < 0.05, `${most}`);
});
test('only the closest cars are heard by themselves', () => {
  const all = [90, 10, 200, 50, 30, 20, 400].map((d) => car(d, 0)),
    out = [null, null, null, null],
    n = closest(all, 0, 0, out, new Float64Array(4));
  assert.deepEqual(
    out.map((c) => c.x),
    [10, 20, 30, 50],
  );
  assert.equal(n, 6);
});
test('an engine goes up in each gear, and only rides that have one sound like it', () => {
  const of = (kind, mph, v) => engine(kind, mph, v, { hz: 0, tone: 0, loud: 0, tyres: 0, roar: 0 });
  assert.ok(of('car', 70, 5).hz > of('car', 70, 1).hz);
  assert.ok(of('car', 70, 6.5).hz < of('car', 70, 5.9).hz, 'the next gear');
  for (const [kind, mph] of [
    ['bunny', 1000],
    ['bird', 240],
    ['feet', 12],
    ['wheels', 15],
  ])
    assert.equal(of(kind, mph, 6).loud, 0);
  assert.ok(of('wheels', 28, 6).loud > 0);
  assert.ok(of('rocket', 150, 6).roar > 0);
});
test('wind comes with speed and height', () => {
  assert.equal(windOf(0, 0), 0);
  assert.ok(windOf(40, 0) > windOf(10, 0));
  assert.ok(windOf(0, 200) > 0.1);
  assert.ok(windOf(447, 300) <= 1);
  assert.ok(breeze('snow') > breeze('clear'));
});
test('what plays follows what the game knows', () => {
  const quiet = play(town()).first;
  for (const k of ['cars', 'hum', 'water', 'people', 'rain', 'birds', 'crickets', 'engine', 'steps'])
    assert.equal(quiet[k], 0, k);
  assert.ok(play(town({ cars: [car(50, 40), car(60, 40)] })).first.cars > 0.2);
  assert.ok(play(town({ weather: 'rain' })).first.rain > 0.1);
  assert.ok(play(town({ trees: 20, sun: 8 })).first.birds > 0.5);
  const night = play(town({ trees: 20, sun: 23, dark: 1 })).first;
  assert.ok(night.crickets > 0.5 && !night.birds);
  assert.ok(play(town({ water: true, sea: true, me: { x: 380 } })).first.water > 0.1);
  assert.ok(play(town({ shops: 25, me: { x: 100 } })).first.people > 0.05);
  assert.equal(play(town({ shops: 25, me: { x: 100 }, people: 0 })).first.people, 0);
  assert.ok(play(town({ kind: 'car', me: { v: 12 } })).first.engine > 0);
  assert.ok(play(town({ me: { v: 200, z: 100 } })).first.wind > 0.5);
});
test('at speed the place is gone in the wind', () => {
  const w = town({ trees: 20, sun: 8 }),
    { go, first } = play(w);
  w.me.v = 150;
  assert.ok(go(1).birds < 0.05 * first.birds);
});
test('a voice fades before it goes from one car to another', () => {
  // As many as there are voices, so a new one has to wait for the one that left.
  const cars = Array.from({ length: CARS }, () => car(45, 40)),
    { go, first } = play(town({ cars })),
    one = first.cars / CARS;
  assert.ok(one > 0.3);
  cars.pop();
  cars.push(car(45, 40));
  assert.ok(Math.abs(go(0.2).cars - one * (CARS - 1)) < 0.05, 'it still fades');
  assert.ok(Math.abs(go(0.6).cars - first.cars) < 0.05);
  cars.length = 0;
  assert.equal(go(0.2).cars, 0);
});
test('each hop is heard once, on the ground only, and so is a landing', () => {
  const w = town({ me: { v: 8 } }),
    { s, go } = play(w, 0.5),
    steps = () => s.levels().steps;
  for (let n = 1; n <= 3; n++) {
    w.gait.n = n + 0.1;
    go(0.1);
    assert.equal(steps(), n);
  }
  Object.assign(w.me, { z: 5, floor: 0, vz: -12 });
  w.gait.n = 4.1;
  go(0.1);
  assert.equal(steps(), 3, 'not in the air');
  Object.assign(w.me, { z: 0, vz: 0 });
  go(0.1);
  assert.equal(steps(), 4, 'it lands');
  go(0.5);
  assert.equal(steps(), 4);
  assert.notDeepEqual(GROUNDS.grass, GROUNDS.street);
});
test('everything is made at the start, and a place that stays the same turns few knobs', () => {
  const cars = Array.from({ length: 40 }, (_, i) => car(40 + i * 3, 45)),
    w = town({ cars, trees: 20, shops: 25, water: true, sea: true, weather: 'rain', me: { x: 90, v: 8 } }),
    { ctx, go } = play(w),
    made = { ...ctx.made };
  for (let i = 0; i < 100; i++) {
    w.gait.n += 1;
    w.me.y += 1;
    go(0.1);
  }
  assert.deepEqual(ctx.made, made);
  const still = play(town());
  still.ctx.turns = 0;
  still.go(10);
  assert.ok(still.ctx.turns < 10 * 60, `${still.ctx.turns} in ten seconds`);
});
test('it opens slowly, and the volume and the small sounds work', () => {
  const ctx = new FakeAudio(),
    s = sound(ctx, town(), dice());
  s.open(0.5);
  s.tick();
  s.saved();
  assert.equal(s.levels().clicks, 2);
  s.close();
});
