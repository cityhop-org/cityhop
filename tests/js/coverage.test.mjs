import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { rows, totals, levels, shades, outline, countyAt, date, linkTo } from '../../web/src/coverage.js';
const data = {
    dates: ['2026-12-30', '2024'],
    sources: [
      { id: 'map', name: 'Streets', unit: 'buildings', part: 'map' },
      { id: 'hills', name: 'Hills', unit: 'squares', part: 'map' },
      { id: 'sold', name: 'Homes sold', unit: 'sales', part: 'sold' },
      { id: 'trees', name: 'Trees', unit: 'trees', part: null },
      { id: 'objects', name: 'Lights', unit: 'objects', part: 'objects', planned: true },
    ],
    places: {
      '01001': { name: 'A County', state: 'AL', has: { 0: [1200, 0, 0], 1: [1, null, 0] } },
      '01003': { name: 'B County', state: 'AL', has: { 0: [300, 0, 0], 2: [5, 1, null] } },
      nyc: { name: 'New York', state: 'NY', has: { 0: [7, 0, 0], 3: [4, 1, 0] } },
    },
    shapes: { '01001': [[0, 0, 10, 0, 0, 10, -10, 0]], '01003': [[10, 0, 10, 0, 0, 10, -10, 0]] },
    size: [20, 10],
  },
  by = (r, id) => r.find((r) => r.id === id);
test('a row says how much, how old and when, and owns up to what it does not know', () => {
  const r = rows(data, '01001');
  assert.deepEqual(
    [by(r, 'map').amount, by(r, 'map').from, by(r, 'map').built],
    ['1,200 buildings', 'Dec 30, 2026', 'Dec 30, 2026'],
  );
  assert.equal(by(r, 'hills').from, 'Not known');
  assert.equal(by(r, 'hills').amount, '1 square');
  assert.equal(by(r, 'sold').there, false);
  assert.equal(by(r, 'sold').amount, 'Not here yet');
  assert.equal(by(r, 'objects').amount, 'Planned');
  assert.equal(rows(data, 'nowhere').filter((r) => r.there).length, 0);
});
test('the live list has the last word', () => {
  const r = rows(data, '01001', (p) => p === 'objects' || p === 'map');
  assert.equal(by(r, 'objects').amount, 'Here, not counted yet');
  assert.ok(by(r, 'map').there && by(r, 'hills').there);
  assert.ok(
    !by(
      rows(data, '01003', () => false),
      'sold',
    ).there,
  );
  assert.equal(
    by(
      rows(data, '01003', () => true),
      'hills',
    ).there,
    false,
    'the map file is there and was counted without hills',
  );
});
test('totals count counties, and name the towns beside them', () => {
  const t = totals(data);
  assert.deepEqual([t[0].counties, t[0].of, t[0].sum], [2, 2, 1500]);
  assert.deepEqual(t[3].towns, ['New York']);
  assert.equal(t[3].counties, 0);
  assert.equal(t[3].sum, 4);
  assert.equal(t[2].newest, '2024');
});
test('levels and colours go from few to many', () => {
  const l = levels(data);
  assert.deepEqual([l.by['01001'], l.low, l.high], [2, 2, 2]);
  assert.deepEqual(levels(data, 2).by, { '01001': 0, '01003': 1 });
  const c = shades(5, 7, '#000', '#00ff00');
  assert.equal(c.length, 3);
  assert.equal(c[2], 'rgb(0,255,0)');
  assert.equal(shades(6, 6, '#000', '#fff')[0], 'rgb(255,255,255)');
});
test('a click finds its county, and links lead there', () => {
  const s = Object.entries(data.shapes).map(([code, r]) => {
    const rings = r.map(outline),
      x = rings[0].map((p) => p[0]),
      y = rings[0].map((p) => p[1]);
    return { code, rings, x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) };
  });
  assert.equal(countyAt(s, 5, 5), '01001');
  assert.equal(countyAt(s, 15, 5), '01003');
  assert.equal(countyAt(s, 5, 50), null);
  assert.equal(linkTo('01001'), '?town=01001');
  assert.equal(linkTo('nyc'), './');
});
test('dates of any length', () =>
  assert.deepEqual(['2026-11', '2020 to 2024', null].map(date), ['Nov 2026', '2020 to 2024', 'Not known']));
