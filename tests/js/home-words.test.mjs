// What the card and the label over the roof say about a home, for each kind of home and each thing we may not know.
import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { tiles } from '../../web/src/world.ts';
import { soldHomes } from '../../web/src/sold-homes.ts';
import { soldFloors } from '../../web/src/sold.ts';
import { buildings, facts } from '../../web/src/homes.ts';
import { AGES } from '../../web/src/filter.ts';
import { words } from '../../web/src/home-words.ts';
import { place, shorten } from '../../web/src/home-label.ts';

const P = [
  [100, 100],
  [120, 100],
  [120, 120],
  [100, 120],
];
const ZIP = { zip: '00000', prices: { month: '2026-11', zips: { '00000': { value: 416000, rent: 2100 } } } };
// One building on flat ground: kind 1 is a house, 0 is one the map says nothing about.
function building(kind, { sales, flats, v = [], roads } = {}) {
  const b = [[80, kind, 0, []]],
    t = { i: 0, j: 0, H: new Float32Array(1089).fill(5), entries: b, taxed: v, outlines: [P], roads };
  if (sales) soldHomes(t, [{ sales, newest: '2025-09' }], b, [P], () => 5);
  if (flats) soldFloors(t, { b, s: [[0, 20, flats]] }, [P], () => 5);
  tiles.clear();
  tiles.set('0_0', t);
  return buildings(t)[0];
}
const say = (q, known) => words(facts(q, known)),
  sale = (x, y, address = '12 Maple St') => [[x, y, 412, '2025-09', 0, address]];

test('a home that was sold: its own price, and the zip only as a second', () => {
  const w = say(building(1, { sales: sale(110, 110) }), { ...ZIP, sold: { source: 'Records', url: 'https://x.test' } });
  assert.deepEqual(w.label, ['12 Maple St', 'Sold $412K, Sep 2025']);
  assert.deepEqual(w.title, { text: '12 Maple St', why: undefined });
  assert.deepEqual(w.prices, [
    { label: 'Sold Sep 2025', big: '$412K', colour: AGES[0][1], why: undefined },
    { label: 'Typical here', big: '$416K' },
  ]);
  assert.equal(w.note, '');
  assert.deepEqual(w.facts, [{ text: 'House', why: undefined }]);
  assert.deepEqual(
    w.sources.find((s) => s.from === 'Records'),
    { what: 'Address, kind, last sale', from: 'Records', url: 'https://x.test' },
  );
});
test('a sale that may be of the house next door is marked everywhere', () => {
  const w = say(building(1, { sales: sale(110, 90) }), ZIP);
  assert.deepEqual(w.label, ['12 Maple St ~', 'Sold $412K, Sep 2025 ~']);
  assert.match(w.title.why, /next door/);
  assert.match(w.prices[0].why, /next door.*Source: /);
});
test('the sale across the street is not the price of this home', () => {
  const w = say(building(1, { sales: sale(110, 90, '13 Maple St') }), { ...ZIP, number: '12 Maple St' });
  assert.deepEqual(w.label, ['12 Maple St ~', 'Zip typical: $416K']);
  assert.deepEqual(
    w.prices.map((p) => p.label),
    ['Typical home', 'Typical rent'],
  );
  assert.match(w.note, /^in this zip, not this (house|building)$/);
  const near = w.facts.find((f) => f.text.startsWith('A sale close by'));
  assert.match(near.why, /13 Maple St.*next door or across/);
});
test('without a sale the price says that it is of the zip, never of the home', () => {
  const w = say(building(1), { ...ZIP, number: '12 Maple St' });
  assert.deepEqual(w.label, ['12 Maple St ~', 'Zip typical: $416K']);
  assert.deepEqual(w.prices, [
    { label: 'Typical home', big: '$416K' },
    { label: 'Typical rent', big: '$2,100/mo' },
  ]);
  assert.equal(w.note, 'in this zip, not this house');
  assert.match(w.title.why, /Estimated.*Source: US Census/);
  assert.equal(w.facts[0].text, 'House');
  assert.equal(w.facts[0].why, 'From its tag or size. Source: OpenStreetMap.');
  assert.ok(w.sources.some((s) => /Zillow/.test(s.from)));
});
test('with nothing known it is named after what it is, and says nothing about the rest', () => {
  const w = say(building(1));
  assert.equal(w.title.text, 'House');
  assert.ok(w.title.why);
  assert.deepEqual(w.label, ['House ~', '']);
  assert.deepEqual(w.prices, []);
  assert.equal(w.note, '');
  assert.deepEqual(w.facts, []);
  assert.deepEqual(w.sources, [{ what: 'Map, nearby, kind', from: 'OpenStreetMap', url: undefined }]);
  assert.doesNotMatch(JSON.stringify(w), /not known|undefined/i);
  const road = [
    [90, 90],
    [200, 90],
  ];
  const street = say(building(1, { roads: [['Maple St', road]] }));
  assert.deepEqual(street.label, ['On or near Maple St', 'House']);
  assert.equal(street.title.why, undefined);
});
test('an office is no home, so its label gives no price of homes', () => {
  const w = say(building(0), { ...ZIP, number: '1 Market Sq' });
  assert.deepEqual(w.label, ['1 Market Sq ~', 'Homes or offices']);
  assert.match(w.facts[0].why, /^The map does not say which/);
  assert.deepEqual(
    w.prices.map((p) => p.label),
    ['Typical home', 'Typical rent'],
  );
  assert.match(w.note, /^in this zip, not this (house|building)$/);
});
test('a building with flats: the newest sale with its unit, and how many', () => {
  const two = say(
    building(0, {
      flats: [
        ['15A', 15, 1500, '2026-07'],
        ['12', 0, 800, '2026-02'],
      ],
    }),
    { ...ZIP, number: '1 Market Sq' },
  );
  assert.deepEqual(two.label, ['1 Market Sq ~', 'Unit 15A sold $1.5M, Jul 2026']);
  assert.equal(two.prices[0].label, 'Sold Jul 2026 \u00b7 Unit 15A');
  assert.deepEqual(
    two.facts.map((f) => f.text),
    ['Condo or co-op'],
  );
  assert.deepEqual(two.sales, [
    { name: '15A', price: '$1.5M', month: 'Jul 2026', colour: AGES[0][1] },
    { name: '12', price: '$800K', month: 'Feb 2026', colour: AGES[2][1] },
  ]);
  const same = say(building(0, { flats: [1, 2, 3, 4].map((n) => ['P' + n, n, 55700, '2026-07']) }));
  assert.equal(same.label[1], 'Sold Jul 2026, price not clear');
  assert.equal(same.prices[0].big, 'Price not clear');
  assert.match(same.prices[0].why, /one price for all of them/);
});
test('tax records give short facts, and the tax value says what it is', () => {
  const w = say(building(1, { v: [[110, 110, 410, 1987, 3, 1, '7 Oak Ln']] }));
  assert.deepEqual(
    w.facts.map((f) => f.text),
    ['House', 'Built 1987', '3 bed', 'Tax value: $410K'],
  );
  assert.match(w.facts[3].why, /Not an asking price/);
  assert.deepEqual(w.label, ['7 Oak Ln', 'House']);
});
test('the sidewalk of the street: yes or no, and nothing where the map does not say', () => {
  const said = (sw) => {
    const q = building(1);
    if (sw !== undefined) q.t.walkways = { r: [[80, 0, 0, [0, 900, 5120, 0]]], names: ['Made-up Street'], sw };
    const w = say(q);
    return [w.sidewalk, w.sources.some((s) => /sidewalk/i.test(s.what))];
  };
  assert.deepEqual(said('a'), ['Sidewalk: yes', true]);
  assert.deepEqual(said('5'), ['Sidewalk: no', true]);
  assert.deepEqual(said(''), ['', false]);
  assert.deepEqual(said(), ['', false], 'a map from before anyone asked');
});
test('the label stands above the roof, and stays inside the free part of the window', () => {
  const free = { left: 8, top: 100, right: 900, bottom: 700 },
    out = { x: 0, y: 0, line: false },
    at = (x, y, high = y) => {
      place(out, x, y, high, 200, 50, free);
      return { ...out };
    };
  assert.deepEqual(at(500, 400, 380), { x: 500, y: 354, line: true });
  assert.equal(at(-300, 400).x, 108);
  assert.equal(at(2000, 400).x, 800);
  assert.deepEqual(at(500, -50), { x: 500, y: 150, line: false }, 'a tower ends above the window: no line');
  assert.equal(at(500, 3000).y, 700);
});
test('a long address is cut to what fits', () => {
  const wide = (s) => s.length * 10;
  assert.equal(shorten('12 Maple St', 200, wide), '12 Maple St');
  assert.equal(shorten('12 Maple Street North', 120, wide), '12 Maple St…');
});
test.after(() => tiles.clear());
