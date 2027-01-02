// The higher graphics settings, without a browser: that their changes find their lines in our materials, and go on and off beside the weather.
import './fake-canvas.mjs';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../web/vendor/three.module.min.js';
import { ShaderLib } from 'three';
import { FALLBACK, merge } from '../../web/src/config.ts';
import { VALUES, change, kindOf, swap } from '../../web/src/fine/light.ts';
import * as extra from '../../web/src/fine/most/index.ts';
import { LOOKS } from '../../web/src/fine/looks.ts';
import { mPaint } from '../../web/src/paint.ts';
import { ground, mBuild, mLeaf, mRoad, mTree } from '../../web/src/materials.ts';
import { LONG, SLOW, fewer, lately, watch } from '../../web/src/graphics.ts';
import { copy, strip, wear, wears } from '../../web/src/wardrobe.ts';
const shaderOf = (m) => {
  const s = {
    uniforms: {},
    vertexShader: ShaderLib.lambert.vertexShader,
    fragmentShader: ShaderLib.lambert.fragmentShader,
  };
  m.onBeforeCompile(s, null);
  return s;
};
const soil = ground(new T.Texture()),
  all = { build: mBuild, road: mRoad, leaf: mLeaf, tree: mTree, ground: soil, thing: new T.MeshLambertMaterial() };
test('every change finds its line in every material', () => {
  for (const look of Object.values(LOOKS))
    for (const [kind, m] of Object.entries(all)) {
      assert.equal(kindOf(m), kind);
      const s = shaderOf(m);
      change(look, kind, extra)(s);
      assert.ok(s.fragmentShader.includes('sunlit(vFw,fN'), kind);
      assert.ok(s.vertexShader.includes('vFw=(modelMatrix'), kind);
    }
  const odd = { uniforms: {}, vertexShader: 'void main(){}', fragmentShader: 'void main(){}' },
    warned = mock.method(console, 'warn', () => {});
  change(LOOKS.high, 'thing', null)(odd);
  assert.equal(odd.fragmentShader, 'void main(){}', 'a shader without our lines stays as it is');
  assert.equal(warned.mock.callCount(), 1);
  warned.mock.restore();
  assert.throws(() => swap('a b', 'c', 'd'), /no single "c"/);
});
test('the setting is kept, and anything else is Normal', () => {
  assert.equal(merge(FALLBACK, { graphics: 'ultra' }).graphics, 'ultra');
  assert.equal(merge(FALLBACK, { graphics: 'best' }).graphics, 'normal');
  assert.equal(FALLBACK.graphics, 'normal');
});
test('light and weather come off in any order, and leave the material as it was', () => {
  for (const first of ['light', 'weather']) {
    const m = all.thing,
      key = m.customProgramCacheKey(),
      seen = [],
      other = first === 'light' ? 'weather' : 'light';
    wear(m, 'weather', 'rain', () => seen.push('weather'));
    wear(m, 'light', 'high', () => seen.push('light'));
    shaderOf(m);
    assert.deepEqual(seen, ['weather', 'light'], 'always in the same order');
    const both = m.customProgramCacheKey();
    strip(first);
    assert.ok(!wears(m, first) && wears(m, other));
    assert.notEqual(m.customProgramCacheKey(), both);
    strip(other);
    seen.length = 0;
    shaderOf(m);
    assert.deepEqual(seen, [], 'its own shader again');
    assert.equal(m.customProgramCacheKey(), key);
  }
});
test('a shader that is used again finds its values, whatever was on in between', () => {
  const m = new T.MeshLambertMaterial(),
    sun = { value: 1 },
    rain = { value: 2 };
  wear(m, 'light', 'high', (s) => (s.uniforms.uSun = sun));
  shaderOf(m);
  strip('light');
  // three.js makes a new shader for this one, and keeps only the values it has now.
  wear(m, 'weather', 'rain', (s) => (s.uniforms.uWet = rain));
  const last = shaderOf(m).uniforms;
  assert.equal(last.uWet, rain);
  assert.equal(last.uSun, sun, 'High is used again without being made again');
  strip('weather');
  assert.equal(shaderOf(m).uniforms.uSun, sun, 'also when its own shader is made only after them');
});
test('no value of ours has the name of one that a material has', () => {
  for (const [kind, m] of Object.entries(all))
    for (const name of Object.keys(shaderOf(m).uniforms)) assert.ok(!(name in VALUES), `${kind}: ${name}`);
});
test('it is called slow only after some seconds in a row, and not when Normal was as slow', () => {
  const slow = watch(16.7);
  for (let i = 1; i < LONG; i++) assert.equal(slow(SLOW + 5), false);
  assert.equal(slow(16.7), false, 'one good second begins anew');
  for (let i = 1; i < LONG; i++) assert.equal(slow(SLOW + 5), false);
  assert.equal(slow(SLOW + 5), true);
  const thirty = watch(33.3); // a screen or a battery that allows 30
  for (let i = 0; i < 3 * LONG; i++) assert.equal(thirty(33.4), false);
});
test('a stand-in wears what its material wears, once, whoever comes by', () => {
  const m = new T.MeshLambertMaterial(),
    seen = [];
  wear(m, 'weather', 'rain', () => seen.push('weather'));
  const twin = copy(m);
  assert.ok(wears(twin, 'weather'), 'so weather.ts leaves it alone');
  wear(twin, 'light', 'high', () => seen.push('light'));
  shaderOf(twin);
  assert.deepEqual(seen, ['weather', 'light']);
  wear(m, 'light', 'high', () => {});
  assert.equal(twin.customProgramCacheKey(), m.customProgramCacheKey(), 'and it made the shader that m needs');
  strip('light');
  strip('weather');
});
test('High draws fewer dots when it misses 60 a second, but not for a screen that only shows 30', () => {
  const few = fewer(16.7);
  assert.deepEqual([21, 21, 21, 16.7, 21, 21].map(few), [false, false, true, false, false, false]);
  const thirty = fewer(33.3);
  assert.deepEqual([33.4, 33.4, 33.4, 33.4].map(thirty), [false, false, false, false]);
});
test('the drawings of one picture are spread evenly over a dot', () => {
  const at = Array.from({ length: 128 }, (_, i) => [extra.even(i + 1, 2), extra.even(i + 1, 3)]);
  for (const side of [0, 1]) {
    const mean = at.reduce((s, p) => s + p[side], 0) / at.length;
    assert.ok(Math.abs(mean - 0.5) < 0.01, `${mean}`);
  }
  for (let x = 0; x < 4; x++)
    for (let y = 0; y < 4; y++)
      assert.ok(at.filter(([a, b]) => Math.floor(a * 4) === x && Math.floor(b * 4) === y).length >= 6);
});
test('how fast it is now is not what it was before the last change', () => {
  const gap = new Float32Array(240).fill(30);
  for (let i = 0; i < 40; i++) gap[i] = 16;
  assert.equal(lately({ gap, at: 39 }), 16);
  assert.equal(lately({ gap, at: 20 }), 30);
});
test('painted walls are walls: they get the same light, and never what plain ones wear by then as well', () => {
  assert.equal(kindOf(mPaint), 'build');
  wear(mBuild, 'light', 'high', change(LOOKS.high, 'build', null));
  wear(mPaint, 'light', 'high', change(LOOKS.high, 'build', null));
  const count = (m) => shaderOf(m).fragmentShader.split('varying vec3 vFw;').length - 1;
  assert.deepEqual([count(mBuild), count(mPaint)], [1, 1]);
  strip('light');
  assert.deepEqual([count(mBuild), count(mPaint)], [0, 0]);
});
