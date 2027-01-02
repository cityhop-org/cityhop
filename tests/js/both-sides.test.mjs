// What is said about the two sides of a line: only what is on record, close by and lately, and nothing about which is better. And whether a
// click is on a line. All made up.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MILE, named, soldNear, taught, whyNot } from '../../web/src/both-sides.ts';
import { note, rows } from '../../web/src/sides-panel.ts';
import { struck } from '../../web/src/border-tap.ts';
import { across } from '../../web/src/border-signs.ts';
const make = document.createElement;
document.createElement = (t) => ({ ...make(t), append() {} });
const sale = (x, y, price, month) => [x, y, price, month, 0, '1 Oak Street'],
  west = (x) => x < 100;

test('homes sold count on their own side, within a mile, and from the last twelve months on record', () => {
  const d = {
    source: 'A county',
    newest: '2026-06-30',
    squares: {
      '0_0': [
        sale(50, 50, 300, '2026-06'),
        sale(60, 50, 500, '2025-07'),
        sale(70, 50, 900, '2025-06'), // a month too old
        sale(150, 50, 100, '2026-06'), // across the line
      ],
      '-4_0': [sale(0, 50, 700, '2026-05')], // 2 km away
    },
  };
  assert.deepEqual(soldNear(d, [60, 50], west), { n: 2, middle: 400, from: '2025-07', to: '2026-06' });
  assert.deepEqual(
    soldNear(d, [60, 50], (x) => !west(x)),
    { n: 1, middle: 100, from: '2025-07', to: '2026-06' },
  );
  assert.ok(MILE > 1600);
});
test('one price for many homes is homes sold, but no price', () => {
  const deal = Array.from({ length: 4 }, (_, i) => sale(i, 5, 9000, '2026-01'));
  assert.deepEqual(soldNear({ newest: '2026-01', squares: { '0_0': deal } }, [0, 0], west), {
    n: 4,
    middle: null,
    from: '2025-02',
    to: '2026-01',
  });
  const mixed = soldNear(
    { newest: '2026-01', squares: { '0_0': [...deal, sale(9, 5, 400, '2026-01')] } },
    [0, 0],
    west,
  );
  assert.deepEqual([mixed.n, mixed.middle], [5, 400]);
});
test('without public records there is no number, and that is not none', () => {
  assert.equal(soldNear({}, [0, 0], west), null);
  assert.equal(soldNear({ newest: '2026-01', squares: {} }, [0, 0], west).n, 0);
  assert.match(whyNot('08031', true), /No public/);
  assert.match(whyNot('', true), /see the buildings/, 'New York has them, in another place');
  assert.match(whyNot('08031', false), /Switched off/);
});
const school = (name, pupils, ratio, district, county) => [
    0,
    0,
    name,
    2,
    'K-5',
    pupils,
    ratio,
    '',
    district,
    '1',
    ...(county ? [county] : []),
  ],
  list = {
    source: 'A list',
    url: 'https://example.org/',
    years: { public: '2025-26', private: '2023-24' },
    levels: ['', 'prekindergarten', 'elementary'],
    districts: [
      ['0000001', 'Oak District'],
      ['0000002', 'Elm District'],
    ],
    schools: [
      school('Oak One', 300, 10, 0),
      school('Oak Two', 100, 20, 0),
      school('Oak Three', 50, null, 0),
      school('Oak Far', 999, 1, 0, '00003'),
      school('Elm One', 200, 12, 1),
    ],
  };
test('students per teacher is over all students and teachers of a district, not the middle of its schools', () => {
  const t = taught(list, { code: '0000001', name: 'Oak District', low: 'PK', high: '12' });
  assert.deepEqual([t.schools, t.pupils], [3, 450], 'a school in the next county is counted there');
  assert.ok(Math.abs(t.ratio - 400 / 35) < 1e-9);
  assert.equal(taught(null, { code: '1', name: 'X', low: '', high: '' }).schools, 0);
});
const facts = (county, zip, value, more = {}) => ({
  names: { counties: county, districts: '', highs: '', cities: 'Acorn', zips: zip },
  zip: { name: zip, value, rent: 2000 },
  tract: null,
  sold: null,
  unsold: 'No public sale records',
  districts: [],
  closest: [],
  sources: [],
  ...more,
});
test('what differs stands over each side, and what is the same is said once', () => {
  const both = [facts('Elm County', '00002', 500000), facts('Oak County', '00001', 400000)];
  assert.deepEqual(named(both), { only: [['Elm County'], ['Oak County']], same: ['Acorn'] });
  const town = [
    facts('Elm County', '00001', 1),
    { ...facts('Elm County', '00001', 1), names: { counties: 'Elm County', cities: '', zips: '00001' } },
  ];
  assert.deepEqual(named(town).only, [['Acorn'], ['outside Acorn']]);
});
test('a zip code or a district is the name of a side when nothing larger differs', () => {
  assert.deepEqual(named([facts('Elm County', '00002', 1), facts('Elm County', '00001', 1)]), {
    only: [['Zip 00002'], ['Zip 00001']],
    same: ['Elm County', 'Acorn'],
  });
});
test('a row that neither side can fill is left out, and one that only one side can says so for the other', () => {
  const sold = { n: 12, middle: 640, from: '2025-07', to: '2026-06' },
    labels = (r) => r.map((x) => x.label);
  assert.deepEqual(labels(rows([facts('A', '1', 1), facts('B', '2', 2)])), ['Typical home']);
  const r = rows([facts('A', '1', 1, { sold }), facts('B', '2', 2)]).at(-1);
  assert.match(r.label, /sold within a mile/);
  assert.equal(r.cells.length, 2);
});
test('in miles and feet unless someone chose kilometers', () => {
  assert.match(note(true), /a hundred feet/);
  assert.match(note(false), /tens of meters/);
  const sold = { n: 1, middle: 1, from: '2025-07', to: '2026-06' },
    words = [note(), ...rows([facts('A', '1', 1, { sold }), facts('B', '2', 2)]).map((r) => r.label)].join(' ');
  assert.doesNotMatch(words, /\b(met(er|re)s?|km|m)\b/);
});
test('no side is called better', () => {
  for (const f of ['sides-panel.ts', 'both-sides.ts']) {
    const code = readFileSync(new URL(`../../web/src/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\b(better|worse|best|worst|winner|cheaper|safer|good|bad)\b/i, f);
  }
});
test('a click counts on the line and a few pixels beside it, not farther', () => {
  const runs = [
      {
        kind: 'counties',
        from: 0,
        points: [
          [0, -50],
          [0, 50],
        ],
      },
    ],
    from = [60, 0, 10],
    to = (x, y) => {
      const v = [x - from[0], y - from[1], 0.3 - from[2]],
        l = Math.hypot(...v);
      return { from, way: v.map((q) => q / l) };
    },
    hit = struck(runs, to(0, 7), 0.01, new Map());
  assert.ok(hit && hit.x === 0 && Math.abs(hit.y - 7) <= 1);
  assert.equal(struck(runs, to(20, 7), 0.01, new Map()), null);
  // The side of the rider is this side, whichever way the border was drawn.
  const c = across({ x: 60, y: 0 }, hit);
  assert.ok(c.here[0] > 0 && c.there[0] < 0);
});
