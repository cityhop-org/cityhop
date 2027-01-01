import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const page = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8');
// The switches were once only at the bottom of the menu, where nobody found them.
test('the map layers have a button beside the search box, and a key in the list', () => {
  const form = page.slice(page.indexOf('<form id="go"'), page.indexOf('</form>'));
  assert.match(form, /<button id="lay" type="button"/);
  assert.match(page, /<kbd>L<\/kbd><\/dt><dd>map layers/);
});
test('the map itself has no switch, since it cannot be turned off', () => {
  const panel = readFileSync(new URL('../../web/src/sourcepanel.js', import.meta.url), 'utf8');
  assert.match(panel, /s\.base\s*\?\s*el\(\s*'li',\s*\{ className: 'fixed' \}/);
  assert.doesNotMatch(panel, /disabled/);
});
test('a switch for things that are far away says how far', async () => {
  const { closest, whereabouts } = await import('../../web/src/sourcepanel.js'),
    data = { squares: { '0_0': [[0, 1000, 0, 0]], '1_0': [[0, 0, 0, 0]] } };
  assert.equal(closest(data, 0, 0), 100);
  assert.equal(closest(data, 512, 0), 0);
  assert.equal(whereabouts(closest({ squares: {} }, 0, 0)), '');
  assert.equal(whereabouts(50), '');
  assert.match(whereabouts(217), /nearest is 700 ft away/);
  assert.match(whereabouts(3218), /2\.0 mi/);
});
