// web/vendor/three.module.min.js holds only the parts of three.js that the code names. A new one has to be put in, with `make three`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REVISION, ShaderChunk } from 'three';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ours from '../../web/vendor/three.module.min.js';
import { idle, used } from '../../tools/three.mjs';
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
    assert.ok(!found, `${f} uses ${found?.[0]}: see WITHOUT and NEVER in tools/three.mjs`);
  }
});
// One piece too many left out, and no shader compiles: then the sky is all there is.
test('a piece of shader is only left out when it says nothing for us', () => {
  assert.ok(idle('#ifdef USE_ENVMAP\n  // a word\n  float a;\n  #ifdef X\n  #else\n  #endif\n#endif\n'));
  assert.ok(idle('#if defined( USE_ENVMAP ) || NUM_CLIPPING_PLANES > 0\nfloat a;\n#endif'));
  for (const [why, text] of [
    ['it sets a value first', 'float a;\n#ifdef USE_ENVMAP\na = 1.;\n#endif'],
    ['it does something else without', '#ifdef USE_ENVMAP\n#else\nfloat a;\n#endif'],
    ['it is about something we have', '#ifdef USE_MAP\nfloat a;\n#endif'],
    ['only without', '#ifndef USE_ENVMAP\nfloat a;\n#endif'],
    ['only without, said otherwise', '#if ! defined( USE_ENVMAP )\nfloat a;\n#endif'],
    ['nothing at all', ''],
  ])
    assert.ok(!idle(text), why);
  assert.ok(!idle(ShaderChunk.specularmap_fragment), 'this one gives specularStrength its value');
  assert.ok(!idle(ShaderChunk.emissivemap_fragment), 'signs are lit by it');
});
test('every piece of shader that our copy asks for is in it', () => {
  const text = readFileSync(join(ROOT, 'web/vendor/three.module.min.js'), 'utf8'),
    asked = new Set(
      [...text.matchAll(/#include <(\w+)>/g), ...text.matchAll(/\.((?:\w+_)?pars_fragment)\b/g)].map((m) => m[1]),
    );
  assert.ok(
    asked.has('fog_fragment') && asked.has('colorspace_pars_fragment'),
    'also those the renderer adds by itself',
  );
  // The list of pieces is an object: name:text.
  const missing = [...asked].filter((n) => n in ShaderChunk && !text.includes(`${n}:`));
  assert.deepEqual(missing, []);
});
