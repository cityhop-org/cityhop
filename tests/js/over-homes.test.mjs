// What shows over homes: the list of choices, the colors and how they come off again, which homes pass, and the choice in a link. Made-up
// homes only.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FALLBACK, firstChoice, lend, merge, setConfig, ui } from '../../web/src/config.ts';
import { FILTERS, passes, records } from '../../web/src/filter.ts';
import { whyNot } from '../../web/src/filterpanel.ts';
import { known, lookUp, passing, say } from '../../web/src/home-lens.ts';
import { AREAS, LENSES, lensOf, spread, stepOf } from '../../web/src/lenses.ts';
import { lensNeeded, showing } from '../../web/src/over-need.ts';
import { dye, inkOf, paintItem, paintTile, unpaint } from '../../web/src/paint.ts';
import { choiceLink, sharedChoice } from '../../web/src/share.ts';
import { tiles } from '../../web/src/world.ts';
import * as T from '../../web/vendor/three.module.min.js';

test('each choice has a name and an id that can be kept, and nothing is about the people who live there', () => {
  const ids = LENSES.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.equal(merge(FALLBACK, { show: id }).show, id);
  assert.equal(merge(FALLBACK, { show: 'people' }).show, 'sold');
  const words = [
    ...LENSES.map((l) => `${l.id} ${l.name} ${l.over}`),
    ...FILTERS.map((f) => `${f.id} ${f.label}`),
  ].join();
  assert.doesNotMatch(
    words,
    /\b(race|racial|ethnic\w*|income|age|aged|famil\w+|resident\w*|renters?|owners?|religio\w*)\b/i,
  );
});
test('a scale gets darker with each step, so that color is not needed to tell them apart', () => {
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return r * 0.3 + g * 0.59 + b * 0.11;
  };
  for (const { scale, id } of LENSES) {
    if (!scale) continue;
    assert.equal(scale.steps.length, scale.below.length + 1, id);
    scale.steps.forEach((s, i, all) => i && assert.ok(light(all[i - 1].color) - light(s.color) > 20, `${id} ${i}`));
  }
  const { scale } = lensOf('year');
  assert.deepEqual(
    [1924, 1940, 1999, 2000, 2024].map((y) => stepOf(scale, y)),
    [0, 1, 2, 3, 4],
  );
});
test('two areas beside each other never have the same color', () => {
  const at = spread([0, 1, 2, 3, 4, 5, 6, 7], (a, b) => Math.abs(a - b) < 4);
  for (const [a, n] of at) {
    assert.ok(n < AREAS.length);
    for (const [b, m] of at) if (a !== b && Math.abs(a - b) < 4) assert.notEqual(n, m, `${a} and ${b}`);
  }
});
// Two buildings of four corners each. Close to the rider the second has a mesh of its own.
const mesh = (corners) => {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(corners * 3), 3));
  g.setAttribute(
    'color',
    new T.BufferAttribute(
      Uint8Array.from({ length: corners * 4 }, (_, i) => (i * 37) % 256),
      4,
      true,
    ),
  );
  return { geometry: g };
};
test('colors are written into the meshes that stand, and come off again to the last bit', () => {
  const far = mesh(8),
    own = mesh(4);
  far.geometry.setIndex(new T.BufferAttribute(Uint32Array.from([0, 1, 2, 0, 2, 3, 0, 0, 0, 0, 0, 0]), 1));
  const t = {
      far,
      close: 1,
      items: [
        { n: 0, start: 0, count: 6, mesh: null },
        { n: 1, start: 6, count: 6, mesh: own, keep: Uint32Array.from([4, 5, 6, 4, 6, 7]) },
      ],
    },
    { color, position } = far.geometry.attributes,
    before = [color.array.slice(), own.geometry.attributes.color.array.slice()],
    blue = inkOf('#2466ae'),
    coat = { of: (n) => (n ? blue : null), row: () => undefined };
  for (const _ of paintTile(t, coat));
  const grey = [...color.array.slice(0, 3)],
    dyed = [...color.array.slice(16, 19)];
  assert.ok(grey[0] === grey[1] && grey[1] === grey[2], 'without a value it is grey');
  assert.ok(dyed[2] > dyed[1] && dyed[1] > dyed[0], 'with one it is blue');
  assert.notDeepEqual(own.geometry.attributes.color.array, before[1], 'the one close by too');
  assert.equal(far.geometry.attributes.position, position);
  const once = color.array.slice();
  for (const _ of paintTile(t, coat));
  paintItem(t.items[1], coat);
  assert.deepEqual(color.array, once, 'a second time changes nothing');
  unpaint(t);
  assert.deepEqual([color.array, own.geometry.attributes.color.array], before);
});
test('a dyed wall keeps its light and dark', () => {
  const own = Uint8Array.from([60, 60, 60, 255, 220, 220, 220, 255]),
    out = own.slice(),
    ink = inkOf('#3aa6bd');
  dye(own, out, 0, ink);
  dye(own, out, 4, ink);
  assert.ok(out[5] > out[1] + 20);
  assert.equal(out[3], 255);
});
const square = (x, y, s) => [
  [x, y],
  [x + s, y],
  [x + s, y + s],
  [x, y + s],
];
test('homes pass by what the records say, and one that they do not know does not', async () => {
  tiles.clear();
  setConfig({ show: 'year', filter: {} });
  const t = {
    i: 0,
    j: 0,
    H: new Float32Array(1089),
    entries: [60, 60, 60].map((h) => [h, 1, 0, []]),
    outlines: [100, 200, 300].map((x) => square(x, 100, 12)),
    years: [1924, 2005, 0],
  };
  tiles.set('0_0', t);
  const [old, young, none] = known(t).homes;
  const nothing = () => {};
  assert.deepEqual(
    [old, young, none].map((k) => say('year', k, nothing)?.text),
    ['1924', '2005', undefined],
  );
  assert.equal(say('size', old, nothing), null);
  await lookUp(t, nothing);
  const left = (filter) => {
    setConfig({ filter });
    return [old, young, none].map(passing);
  };
  assert.deepEqual(left({}), [true, true, true]);
  assert.deepEqual(left({ year: [2000, null] }), [false, true, false]);
  assert.deepEqual(left({ size: [1000, null] }), [true, true, true], 'what no record here ever says filters nothing');
  assert.deepEqual(left({ within: 3 }), [false, false, false], 'none of them was sold');
  setConfig(firstChoice());
  tiles.clear();
});
test('a filter on rooms counts from, and one on the year needs the year', () => {
  const [r] = records([[1, 1, 500, '2026-10', 0, '1 Made Up Street']], '2026-10');
  setConfig({ filter: { beds: 3 } });
  assert.equal(passes(r), true, 'nobody here says how many');
  r.beds = null;
  assert.equal(passes(r), false);
  r.beds = 4;
  assert.equal(passes(r), true);
  r.beds = 2;
  assert.equal(passes(r), false);
  setConfig({ filter: {} });
});
test('a link carries the choice, and nothing odd gets in with one', () => {
  const show = 'year',
    filter = { year: [2000, null], price: [null, 750], within: 3 },
    link = choiceLink({ show, filter });
  assert.equal(link, '&show=year&only=year.2000.,price..750,within.3');
  assert.deepEqual(sharedChoice('?town=08031' + link), { show, filter });
  assert.equal(choiceLink({ show: 'sold', filter: {} }), '');
  assert.equal(sharedChoice('?town=08031'), null);
  lend(sharedChoice('?show=people&only=__proto__.1,year.2000.2010.5,price.-5.,beds.x,within.'));
  assert.equal(ui.show, 'sold');
  assert.deepEqual(ui.filter, {});
  setConfig(firstChoice());
});
test('what a link chose is for this visit, until someone chooses here', () => {
  const kept = {};
  globalThis.localStorage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => (kept[k] = v), removeItem: () => {} };
  const saved = () => JSON.parse(kept['city-ride-ui']);
  setConfig({ show: 'size', filter: { price: [500, null] } });
  lend({ show: 'year', filter: {} });
  assert.equal(ui.show, 'year');
  setConfig({ units: 'km/h' });
  assert.deepEqual([saved().show, saved().filter, saved().units], ['size', { price: [500, null] }, 'km/h']);
  setConfig({ filter: { year: [2000, null] } });
  assert.deepEqual([saved().show, saved().filter], ['year', { year: [2000, null] }]);
  setConfig({ ...firstChoice(), units: 'mph' });
  delete globalThis.localStorage;
});
test('who had homes sold switched off still sees none, and the rest is only fetched when it is needed', () => {
  assert.equal(showing({ show: 'sold', listings: false }), 'none');
  assert.equal(showing({ show: 'year', listings: false }), 'year');
  const needs = (c) => {
    setConfig(c);
    return lensNeeded();
  };
  assert.equal(needs({ show: 'sold', filter: { within: 3 } }), false);
  assert.equal(needs({ show: 'sold', filter: { year: [2000, null] } }), true);
  assert.equal(needs({ show: 'typical', filter: {} }), true);
  assert.equal(needs(firstChoice()), false);
});
test('a choice that cannot show here says why', () => {
  assert.equal(whyNot('sold', 0, {}, 0), 'No public sales records here yet');
  assert.equal(whyNot('sold', null, {}, 0), undefined, 'still looking');
  assert.equal(whyNot('sold', 5, null, 0), '');
  assert.equal(whyNot('year', 5, null, 0), undefined);
  assert.equal(whyNot('year', 5, { year: 'No open tax records here yet' }, 0), 'No open tax records here yet');
  assert.match(whyNot('work', 5, { work: '' }, 0), /^Add a place/);
  assert.equal(whyNot('work', 5, { work: '' }, 1), '');
  assert.match(whyNot('second', 5, { second: '' }, 1), /^Add a place/);
  assert.equal(whyNot('none', 0, null, 0), '');
});
