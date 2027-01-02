// The higher graphics settings, without a browser: that their changes find their lines in our materials, and go on and off beside the weather.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../web/vendor/three.module.min.js';
import { ShaderLib } from 'three';
import { FALLBACK, merge } from '../../web/src/config.ts';
import { change, kindOf, swap } from '../../web/src/fine/light.ts';
import { LOOKS } from '../../web/src/fine/looks.ts';
import { ground, mBuild, mLeaf, mRoad, mTree } from '../../web/src/materials.ts';
import { LONG, SLOW, watch } from '../../web/src/graphics.ts';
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
      change(look, kind)(s);
      assert.ok(s.fragmentShader.includes('sunlit(vFw,fN'), kind);
      assert.ok(s.vertexShader.includes('vFw=(modelMatrix'), kind);
    }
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
      before = m.onBeforeCompile,
      key = m.customProgramCacheKey(),
      seen = [],
      other = first === 'light' ? 'weather' : 'light';
    wear(m, 'weather', 'rain', () => seen.push('weather'));
    wear(m, 'light', 'high', () => seen.push('light'));
    shaderOf(m);
    assert.deepEqual(seen, ['light', 'weather'], 'always in the same order');
    const both = m.customProgramCacheKey();
    strip(first);
    assert.ok(!wears(m, first) && wears(m, other));
    assert.notEqual(m.customProgramCacheKey(), both);
    strip(other);
    assert.equal(m.onBeforeCompile, before);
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
  assert.deepEqual(seen, ['light', 'weather']);
  wear(m, 'light', 'high', () => {});
  assert.equal(twin.customProgramCacheKey(), m.customProgramCacheKey(), 'and it made the shader that m needs');
  strip('light');
  strip('weather');
});
