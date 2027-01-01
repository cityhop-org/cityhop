import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { needs } from '../../tools/needs-mac.mjs';
const asks = (...files) => Object.values(needs(files)).map(Number).join('');
test('only what cannot change the page skips the checks on a Mac', () => {
  for (const f of [
    'docs/world.md',
    'README.md',
    'pipeline/AGENTS.md',
    'tests/js/net.test.mjs',
    'tests/python/test_geo.py',
  ])
    assert.equal(asks(f), '00', f);
  for (const f of [
    'pipeline/us_schools.py',
    'pipeline/towns/nyc.json',
    'tests/python/made_up_town.py',
    'sources/sold/ct.json',
  ])
    assert.equal(asks(f), '10', f);
  for (const f of [
    'web/src/main.ts',
    'web/index.html',
    'worker/index.ts',
    'public-data/nyc/water.json.gz',
    'pipeline/site.py',
    'pipeline/keep.py',
    'tests/smoke/ride.test.mjs',
    'tests/golden/map.jpg',
    'tests/fixtures/lines/08031.pack',
    'tools/golden.mjs',
    'package.json',
    'pnpm-lock.yaml',
    '.github/workflows/tests.yml',
    'something/new.txt',
  ])
    assert.equal(asks(f), '11', f);
});
test('one file that needs a check is enough, and an empty list runs them all', () => {
  assert.equal(asks('docs/a.md', 'pipeline/geo.py'), '10');
  assert.equal(asks('docs/a.md', 'pipeline/geo.py', 'web/style.css'), '11');
  assert.equal(asks(), '11');
});
test('it reads the list git gives it', () => {
  const out = execFileSync('node', ['tools/needs-mac.mjs'], { input: 'docs/world.md\npipeline/geo.py\n' });
  assert.equal(String(out), 'browser=true\npictures=false\n');
});
