import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { choose } from '../../tools/chrome.mjs';
const ROOT = join(import.meta.dirname, '../..');
test('your own Chrome is left alone when there is another browser, except on GitHub', () => {
  assert.equal(choose(false, true), 'chromium');
  assert.equal(choose(false, false), 'chrome');
  assert.equal(choose(true, true), 'chrome');
});
test('everything that starts a browser asks tools/chrome.mjs which one', () => {
  const files = String(execFileSync('git', ['ls-files', 'tests/smoke', 'tools'], { cwd: ROOT }))
    .split('\n')
    .filter((f) => f.endsWith('.mjs'));
  let found = 0;
  for (const f of files) {
    const text = readFileSync(join(ROOT, f), 'utf8'),
      starts = text.match(/chromium\.launch\(/g)?.length ?? 0;
    if (f === 'tools/chrome.mjs' || !starts) continue;
    found += starts;
    assert.equal(text.match(/channel: CHANNEL\b/g)?.length, starts, f);
  }
  assert.ok(found > 10);
});
