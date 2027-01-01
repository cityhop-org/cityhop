// web/vendor/three.module.min.js holds only the parts of three.js that the code names. A new one has to be put in, with `make three`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REVISION } from 'three';
import { readFileSync } from 'node:fs';
import * as ours from '../../web/vendor/three.module.min.js';
import { used } from '../../tools/three.mjs';
test('every part of three.js that is used is in our copy, and nothing else', () => {
  assert.deepEqual(Object.keys(ours).sort(), used(), 'run: make three');
});
test('our copy is the version that the types are of', () => {
  const text = readFileSync(new URL('../../web/vendor/three.module.min.js', import.meta.url), 'utf8');
  assert.ok(text.startsWith(`// three.js r${REVISION},`), 'run: make three');
});
