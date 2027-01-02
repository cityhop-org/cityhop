// web/vendor/three.module.min.js holds only the parts of three.js that the code names. A new one has to be put in, with `make three`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REVISION } from 'three';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ours from '../../web/vendor/three.module.min.js';
import { used } from '../../tools/three.mjs';
const ROOT = join(import.meta.dirname, '../..');
test('every part of three.js that is used is in our copy, and nothing else', () => {
  assert.deepEqual(Object.keys(ours).sort(), used(), 'run: make three');
});
test('our copy is the version that the types are of', () => {
  const text = readFileSync(new URL('../../web/vendor/three.module.min.js', import.meta.url), 'utf8');
  assert.ok(text.startsWith(`// three.js r${REVISION},`), 'run: make three');
});
// What tools/three.mjs takes out of the renderer. Used all the same, it would do nothing, or stop the page.
test('nothing is used that our copy has not got', () => {
  const has = ['MeshBasic', 'MeshLambert', 'LineBasic', 'Points', 'Sprite', 'Shader'].map((m) => `${m}Material`);
  assert.deepEqual(
    used().filter((n) => /\w(Mat|Material)$/.test(n) && !has.includes(n)),
    [],
  );
  const gone =
    /\b(castShadow|receiveShadow|shadowMap|envMap|environment|morphTargets|morphAttributes|SkinnedMesh|BatchedMesh|clippingPlanes|bumpMap|normalMap|specularMap|aoMap|lightMap|displacementMap)\b|\.xr\./;
  for (const f of globSync('web/src/**/*.ts', { cwd: ROOT })) {
    const found = gone.exec(readFileSync(join(ROOT, f), 'utf8').replace(/\/\/.*$/gm, ''));
    assert.ok(!found, `${f} uses ${found?.[0]}: see WITHOUT and IDLE in tools/three.mjs`);
  }
});
