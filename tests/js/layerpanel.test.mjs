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
