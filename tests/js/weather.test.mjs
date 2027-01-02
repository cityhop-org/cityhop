import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../web/vendor/three.module.min.js';
import { FALLBACK, WEATHERS, merge } from '../../web/src/config.ts';
import { SIGNS, clockWords, showSky } from '../../web/src/skybutton.ts';
import { hourIn, zoneOf } from '../../web/src/zones.ts';
import { sky } from '../../web/src/sky.ts';
import { mBuild, mPool, mRoad } from '../../web/src/materials.ts';
import { inWords, isDark, question, sunHour } from '../../web/src/there.ts';
globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 1);
globalThis.matchMedia ??= () => ({ matches: false });
const chunk = (n) => `#include <${n}>`;
// What a material makes of a shader with the lines that we change.
function shaderOf(m) {
  const s = {
    uniforms: {},
    vertexShader: ['common', 'color_vertex', 'begin_vertex', 'project_vertex'].map(chunk).join('\n'),
    fragmentShader: ['common', 'color_fragment', 'normal_fragment_maps', 'emissivemap_fragment', 'opaque_fragment']
      .map(chunk)
      .join('\n'),
  };
  m.onBeforeCompile(s, null);
  return s;
}
const rider = { x: 0, y: 0, z: 0, a: 0, h: 10 };

test('the hour and the weather are kept, midnight too, and only real ones', () => {
  assert.equal(merge(FALLBACK, { hour: 0 }).hour, 0);
  assert.equal(merge(FALLBACK, { hour: 21.25, weather: 'snow' }).hour, 21.25);
  assert.equal(merge(FALLBACK, { weather: 'snow' }).weather, 'snow');
  const bad = merge(FALLBACK, { hour: 'late', weather: 'hail' });
  assert.deepEqual([bad.hour, bad.weather], [13, 'clear']);
  assert.ok(merge(FALLBACK, { hour: 99 }).hour < 24);
});
test('the time in words', () => {
  assert.deepEqual([0, 12, 13.25, 23.75, 23.999, 9.99].map(clockWords), [
    '12:00 am',
    '12:00 pm',
    '1:15 pm',
    '11:45 pm',
    '12:00 am',
    '9:59 am',
  ]);
});
test('every weather has a sign, and a clear night shows the moon', () => {
  for (const w of WEATHERS) assert.ok(SIGNS[w]);
  const set = {},
    button = {
      querySelector: () => ({ setAttribute: (_, d) => (set.d = d) }),
      lastElementChild: { replaceChildren: (t) => (set.time = t) },
      setAttribute: (_, v) => (set.name = v),
    };
  showSky(button, 22, 'clear');
  assert.deepEqual(set, { d: SIGNS.night, time: '10:00 pm', name: 'Time and weather: 10:00 pm, clear' });
  showSky(button, 22, 'rain');
  assert.equal(set.d, SIGNS.rain);
});
test('the time zone of a county, also where a state has two', () => {
  const zones = {
    null: 'America/New_York', // New York, which is a town of its own
    '06073': 'America/Los_Angeles', // San Diego
    '08031': 'America/Denver',
    12033: 'America/Chicago', // Pensacola, in a state that is mostly on eastern time
    12086: 'America/New_York', // Miami
    21111: 'America/New_York', // Louisville
    47037: 'America/Chicago', // Nashville
    47093: 'America/New_York', // Knoxville
    48141: 'America/Denver', // El Paso
    16055: 'America/Los_Angeles', // Coeur d'Alene
    '04013': 'America/Phoenix',
    '02020': 'America/Anchorage',
    15003: 'Pacific/Honolulu',
  };
  for (const [code, zone] of Object.entries(zones)) assert.equal(zoneOf(code === 'null' ? null : code), zone, code);
});
test('the time there, with summer time where there is any', () => {
  const summer = new Date('2027-07-01T18:30:00Z'),
    winter = new Date('2027-01-01T18:30:00Z');
  assert.deepEqual([hourIn('America/New_York', winter), hourIn('America/New_York', summer)], [13.5, 14.5]);
  assert.deepEqual([hourIn('America/Phoenix', winter), hourIn('America/Phoenix', summer)], [11.5, 11.5]);
  assert.equal(hourIn('America/New_York', new Date('2027-01-01T05:00:00Z')), 0, 'midnight is 0, not 24');
});
test('clear weather is the light the game always had, and the others turn into it and back', () => {
  const scene = new T.Scene(),
    light = sky(scene),
    sun = scene.children.find((o) => o.isDirectionalLight),
    seen = () => [scene.background.getHexString(), scene.fog.near, scene.fog.far, sun.intensity];
  light.setTime(13);
  light.follow(rider, 0);
  const clear = seen();
  assert.deepEqual(clear, ['b9d3e6', 350, 1150, 2.2]);
  light.setWeather('fog', false);
  light.follow(rider, 0.4);
  assert.ok(scene.fog.far < 1150 && scene.fog.far > 400, 'half way');
  light.follow(rider, 5);
  assert.ok(scene.fog.far < 300 && sun.intensity < 0.3);
  light.setWeather('clear', false);
  light.follow(rider, 5);
  assert.deepEqual(seen(), clear);
  light.setWeather('snow', true);
  assert.equal(light.air.snow, 1, 'at once before the first picture');
  // Lights in the windows on a dark day do not light the street lamps.
  light.setWeather('rain', true);
  assert.equal(mPool.visible, false);
});
test('the shaders change only while the weather is not clear, and every place to change is found', async () => {
  const { weather } = await import('../../web/src/weather.ts'),
    scene = new T.Scene(),
    light = sky(scene),
    cam = new T.PerspectiveCamera(),
    g = new T.BufferGeometry(),
    plain = new T.MeshLambertMaterial(),
    dry = new T.MeshLambertMaterial(),
    mine = new T.MeshLambertMaterial(),
    me = new T.Group();
  me.add(new T.Mesh(g, mine));
  scene.add(me, new T.Mesh(g, mBuild), new T.Mesh(g, mRoad), new T.Mesh(g, plain));
  scene.add(Object.assign(new T.Mesh(g, dry), { name: 'dry' }));
  const all = [mBuild, mRoad, plain, dry, mine],
    was = all.map((m) => m.onBeforeCompile),
    keys = all.map((m) => m.customProgramCacheKey()),
    texts = all.map((m) => shaderOf(m).fragmentShader),
    made = [],
    chip = { compileAsync: (group) => Promise.resolve(made.push(...group.children.map((o) => o.material.type))) },
    falls = weather(scene, cam, chip, light.air, me),
    settle = async () => {
      for (let i = 0; i < 30; i++) {
        falls.move(0.02);
        await new Promise((ok) => setTimeout(ok, 5));
      }
    };
  await settle();
  assert.deepEqual(
    all.map((m) => m.onBeforeCompile),
    was,
    'clear',
  );
  light.setWeather('fog', true);
  await settle();
  assert.deepEqual(
    all.map((m) => m.onBeforeCompile),
    was,
    'fog lies on nothing',
  );
  light.setWeather('snow', true);
  await settle();
  assert.deepEqual(
    made,
    [...Array(3).fill('ShaderMaterial'), ...Array(3).fill('MeshLambertMaterial')],
    'clouds, rain, flakes, and a stand-in for each shader: once, before the real ones change',
  );
  assert.deepEqual(
    all.map((m, i) => m.onBeforeCompile !== was[i]),
    [true, true, true, false, false],
  );
  assert.equal(new Set(all.slice(0, 3).map((m) => m.customProgramCacheKey())).size, 3);
  const s = shaderOf(mBuild);
  assert.match(s.vertexShader, /vWx=\(modelMatrix/);
  assert.match(s.fragmentShader, /uSnow>0\./);
  assert.match(s.fragmentShader, /bricks/, 'what it had is still there');
  light.setWeather('clear', true);
  for (let i = 0; i < 400; i++) falls.move(0.05);
  assert.deepEqual(
    all.map((m) => shaderOf(m).fragmentShader),
    texts,
    'every shader says again what it did',
  );
  assert.deepEqual(
    all.map((m) => m.customProgramCacheKey()),
    keys,
  );
});

test('the sun of the game stands where the real one does, in summer and winter', () => {
  const ny = (at) => sunHour(40.7, -74, new Date(at)),
    near = (a, b) => assert.ok(Math.abs(a - b) < 0.15, `${a} is not about ${b}`);
  near(ny('2027-01-02T21:39:00Z'), 18); // sunset at 4:39 pm
  near(ny('2027-01-02T12:20:00Z'), 6); // sunrise at 7:20 am
  near(ny('2027-01-02T17:00:00Z'), 12);
  near(ny('2027-07-01T00:31:00Z'), 18); // and at 8:31 pm in summer
  near(ny('2027-07-01T09:28:00Z'), 6);
  assert.ok(
    isDark(ny('2027-01-02T22:45:00Z')) && !isDark(ny('2027-07-01T22:45:00Z')),
    'chosen by the sun, not by the hour',
  );
  assert.ok(!isDark(sunHour(61.2, -149.9, new Date('2027-06-21T07:00:00Z'))), 'eleven at night in June in Anchorage');
  for (let h = 0; h < 24; h++)
    for (const lat of [18, 40, 71])
      assert.ok(Number.isFinite(sunHour(lat, -100, new Date(Date.UTC(2027, 11, 21, h)))), `${lat} ${h}`);
});
test('the question says only which few miles, and the answer fits in a line', () => {
  assert.equal(question(40.740929, -73.988288), 'us/weather/40.7,-74.0.json');
  const r = { kind: 'snow', at: '2027-01-02T02:25:00.000Z', station: 'Buffalo Airport', c: 1 };
  assert.equal(inWords(r, 'America/New_York', false), 'snow, 34\u00b0F, at 9:25 pm in Buffalo Airport');
  assert.equal(inWords(r, 'America/New_York', true), 'snow, 1\u00b0C, at 9:25 pm in Buffalo Airport');
  assert.equal(
    inWords({ kind: 'cloudy', at: '2027-01-02T02:00:00.000Z' }, 'America/Anchorage', false),
    'cloudy, by the forecast for 5:00 pm',
  );
});
test('real is on until someone picked by hand, also before there was a real one', () => {
  assert.equal(merge(FALLBACK, {}).real, true);
  assert.equal(merge(FALLBACK, { real: false }).real, false);
  assert.equal(merge(FALLBACK, { real: 'no' }).real, true);
});
