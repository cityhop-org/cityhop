import test from 'node:test';
import assert from 'node:assert/strict';
import { LINUX, allTests, filesFor } from '../../tools/smoke-files.mjs';
import { drawing } from '../../tools/chrome.mjs';
test('every browser test runs exactly once, on one of the machines', () => {
  const all = allTests(),
    runs = ['mac', ...Object.keys(LINUX)].flatMap((w) => filesFor(w, all));
  assert.ok(all.length > 25);
  assert.deepEqual(
    runs.sort(),
    all.map((n) => `tests/smoke/${n}.test.mjs`),
  );
});
test('a new test runs on the Mac until someone says otherwise', () => {
  assert.ok(filesFor('mac', [...allTests(), 'brand-new']).includes('tests/smoke/brand-new.test.mjs'));
});
test('a machine without tests and a test that is gone are mistakes, not an empty list', () => {
  assert.throws(() => filesFor('windows', allTests()), /No tests/);
  assert.throws(
    () =>
      filesFor(
        'a',
        allTests().filter((n) => n !== 'home-card'),
      ),
    /home-card/,
  );
});
test('a Mac always draws with its chip', () => {
  assert.deepEqual(drawing('darwin', 'lavapipe'), ['--use-angle=metal']);
  assert.ok(drawing('linux', undefined).includes('--use-angle=swiftshader'));
  assert.ok(drawing('linux', 'lavapipe').includes('--use-angle=vulkan'));
});
