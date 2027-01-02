import test from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { merge, FALLBACK } from '../../web/src/config.ts';
import { layout, typeOf } from '../../web/src/markers.ts';
test('bad or old settings cannot break the page', () => {
  const m = merge(FALLBACK, {
    markers: 'sideways',
    distance: 'far',
    scale: 99,
    types: { food: false, made_up: true },
    extra: 1,
  });
  assert.equal(m.markers, 'near');
  assert.equal(m.distance, 250);
  assert.equal(m.scale, 1.6);
  assert.equal(m.types.food, false);
  assert.equal(m.types.made_up, undefined);
  assert.equal(m.extra, undefined);
  assert.equal(FALLBACK.types.food, true);
  assert.deepEqual(merge(FALLBACK, null), FALLBACK);
});
test('nearer places win, crowded names fall back to icons', () => {
  const a = { x: 100, y: 100, w: 80, d: 20 },
    b = { x: 105, y: 102, w: 80, d: 30 },
    c = { x: 170, y: 100, w: 80, d: 40 },
    far = { x: 400, y: 100, w: 80, d: 200 };
  const r = layout([a, b, c, far], 'near');
  assert.deepEqual(
    r.map((o) => o.m),
    [a, far],
  );
  assert.equal(r[0].named, true);
  assert.equal(r[1].named, false);
  assert.equal(layout([a, c], 'icons').length, 2);
});
test('place types', () => {
  assert.equal(typeOf('cafe'), 'coffee');
  assert.equal(typeOf('courthouse'), 'civic');
});
// index.html sizes the panels before the code is there, so it has to go by the same setup as ui.json.
test('the page is laid out for the default setup before the code arrives', () => {
  const html = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8'),
    ui = JSON.parse(readFileSync(new URL('../../web/ui.json', import.meta.url), 'utf8'));
  for (const said of [
    `is('theme','${ui.theme}')`,
    `is('hud','${ui.hud}')`,
    `is('bigMap',${ui.bigMap})`,
    `is('scale',${ui.scale})`,
    `<em id="vu">${ui.units}</em>`,
  ])
    assert.ok(html.includes(said), `index.html does not say ${said}`);
  for (const k of ['minimap', 'position', 'speed', 'data', 'prices', 'compass'])
    assert.equal(ui[k], true, `index.html takes ${k} as on`);
});
// People in the US read this. Names in the code may be spelled as they like, so only what has a space in it counts as text.
test('what is on the screen is spelled the American way', () => {
  const british = /\b(colours?|neighbour\w*|centres?|grey|licences?|kilometres?|metres)\b/i,
    found = globSync('web/src/**/*.ts', { cwd: new URL('../..', import.meta.url) }).flatMap((f) =>
      readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\/?\*)|console\.|Error\(|timed\(/.test(line))
        .flatMap((line) => line.match(/'(?:[^'\\]|\\.)*'/g) ?? [])
        .filter((text) => / /.test(text) && british.test(text))
        .map((text) => `${f}: ${text}`),
    );
  assert.deepEqual(found, []);
});
