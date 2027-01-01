import test from 'node:test';
import assert from 'node:assert/strict';
import { versionTag, LINKS } from '../../web/src/project.ts';
test('a published copy names its day and links to its exact code', () => {
  const c = '1a2b3c4' + '0'.repeat(33);
  assert.deepEqual(versionTag({ day: '2026.12.31', commit: c }), {
    text: '2026.12.31 · 1a2b3c4',
    href: LINKS.source + '/commit/' + c,
  });
});
test('a copy on your own computer says dev', () => assert.equal(versionTag().text, 'dev'));
