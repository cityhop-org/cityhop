// What all panels have in common is written once. A file that makes its own again is found here, before there are fifteen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const ROOT = join(import.meta.dirname, '../..');
// Comments say what they like.
const files = globSync('web/src/**/*.ts', { cwd: ROOT }).map((f) => [
  f.slice('web/src/'.length),
  readFileSync(join(ROOT, f), 'utf8').replace(/^\s*\/\/.*$/gm, ''),
]);
const where = (what, home) => files.filter(([f, code]) => f !== home && what.test(code)).map(([f]) => f);
test('there is one helper that makes a piece of the page: el() in element.ts', () => {
  // Whatever it is called, such a helper takes the name of an element as a type.
  assert.deepEqual(where(/extends keyof HTMLElementTagNameMap/, 'element.ts'), []);
  assert.deepEqual(where(/\b(?:const|let|function)\s+el\b\s*[=(<]/, 'element.ts'), []);
});
test('there is one X that closes a panel: shutter() in panel.ts', () => {
  assert.deepEqual(where(/className:\s*['"`]x\b/, 'panel.ts'), []);
  assert.deepEqual(
    where(/(?:textContent|title|ariaLabel):\s*['"`](?:\\u00d7|×|✕)|(?:title|ariaLabel):\s*['"`]Close\b/, 'panel.ts'),
    [],
  );
});
test('panels and large windows are made by panel() and dialog() in panel.ts', () => {
  assert.deepEqual(where(/el\(\s*'dialog'/, 'panel.ts'), []);
  // The card about a home is no panel: it follows the ride, and has a label in the city. Nor is the line it folds to. Their X is the shared one.
  assert.deepEqual(where(/el\(\s*'aside'/, 'panel.ts').sort(), ['home-card.ts', 'home-far.ts']);
});
