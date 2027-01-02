// What is said when the rider comes into another place, and when: rules with a clock of our own, made-up squares, and no page.
import './fake-canvas.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crossing, message } from '../../web/src/crossing.ts';
import { countyAndState, jumps, settled } from '../../web/src/where.ts';
import { namesOf, partsOf, schoolPart } from '../../web/src/place-words.ts';
import { widths } from '../../web/src/place-line.ts';
import { roomFor } from '../../web/src/arrival.ts';
import { area } from '../../web/src/areas.ts';
const NY = { state: 'New York', county: 'New York County', city: 'New York', school: 'District 2' },
  NJ = { state: 'New Jersey', county: 'Hudson County', city: 'Hoboken', school: 'Hoboken School District' },
  SHORT = { 'New York': 'NY', 'New Jersey': 'NJ' };
// A ride as [seconds, names, whether they were put there], looked at four times a second. What is said, and when.
function ride(...legs) {
  const said = [];
  let t = 0;
  const look = crossing(() => t);
  for (const [seconds, names, jumped = false] of legs)
    for (let i = 0; i < seconds * 4; i++, t += 250) {
      const m = look(names, SHORT[names.state], jumped && !i);
      if (m) said.push([t / 1000, m.text, m.large]);
    }
  return said;
}
const texts = (...legs) => ride(...legs).map(([, text]) => text);
test('a state, a county and a city at once are one message, and the start says nothing', () => {
  assert.deepEqual(texts([10, NY], [10, NJ]), ['Now in Hoboken, Hudson County, New Jersey']);
  // Lines that were meant to be one are crossed one after the other.
  assert.deepEqual(texts([10, NY], [0.5, { ...NY, state: NJ.state, county: NJ.county }], [10, NJ]), [
    'Now in Hoboken, Hudson County, New Jersey',
  ]);
});
test('the state has two letters when it is not new, and a county alone is the name', () => {
  const next = { ...NJ, city: 'Union City' };
  assert.deepEqual(texts([5, NJ], [9, next]), ['Now in Union City, Hudson County, NJ']);
  assert.deepEqual(texts([5, NJ], [9, { ...NJ, county: 'Bergen County', city: '' }]), [
    'Now in Bergen County, New Jersey',
  ]);
  const m = message(NJ, 'NJ', new Set(['city', 'state']));
  assert.deepEqual([m.name, m.place, m.large], ['Hoboken', 'Hudson County, New Jersey', true]);
});
test('riding back and forth over a line says it once, and again only minutes later', () => {
  const swing = Array.from({ length: 12 }, (_, i) => [7, i % 2 ? NY : NJ]);
  assert.deepEqual(texts([10, NY], ...swing), ['Now in Hoboken, Hudson County, New Jersey']);
  // Too quick to be said at all: then it is still news the next time.
  assert.deepEqual(texts([10, NY], [0.5, NJ], [5, NY], [5, NJ]), ['Now in Hoboken, Hudson County, New Jersey']);
  assert.equal(texts([10, NY], [400, NJ], [5, NY]).at(-1), 'Now in New York, New York County, New York');
});
test('a flight over many towns says one at a time, and only where the rider still is', () => {
  const towns = Array.from({ length: 20 }, (_, i) => [1.25, { ...NJ, city: `Town ${i}` }]),
    said = ride([10, NY], ...towns);
  assert.ok(said.length >= 4 && said.length <= 8, `${said.length}`);
  said.forEach(([t, text], i) => {
    if (i) assert.ok(t - said[i - 1][0] >= 3.8, 'there is time to read the one before');
    assert.equal(text.match(/Town (\d+)/)[1], String(Math.floor((t - 10) / 1.25)));
  });
});
test('a search or a click on the map says nothing, and neither does a name that comes late', () => {
  assert.deepEqual(texts([10, NY], [1, NY, true], [9, NJ]), [], 'the county is known a moment later');
  const unknown = { state: NY.state, county: NY.county, city: null, school: null };
  assert.deepEqual(texts([5, unknown], [9, NY]), []);
});
test('only another school is no large message, and outside any city is none at all', () => {
  assert.deepEqual(
    ride([5, NJ], [5, { ...NJ, school: 'Weehawken' }]).map((m) => m.slice(1)),
    [['Now in Weehawken', false]],
  );
  assert.deepEqual(texts([5, NJ], [9, { ...NJ, city: '' }]), []);
});
const box = (name, x0, x1) =>
  area(name, [
    [
      [x0, -1000],
      [x1, -1000],
      [x1, 1000],
      [x0, 1000],
    ],
  ]);
test('a street along a line changes nothing, and a place ends where none is', () => {
  const in_ = settled(),
    list = [box('Oak', -1000, 0), box('Elm', 0, 1000)],
    at = (x, jumped = false) => in_({ x, y: 0 }, list, jumped)?.name ?? null;
  assert.deepEqual([at(-50), at(8), at(-8), at(13), at(-8), at(-13)], ['Oak', 'Oak', 'Oak', 'Elm', 'Elm', 'Oak']);
  assert.equal(at(5, true), 'Elm', 'after a jump it is where it is');
  assert.deepEqual([at(1005), at(1013)], ['Elm', null]);
  assert.equal(in_({ x: 0, y: 0 }, undefined, false), undefined, 'not known is not outside');
});
test('the fastest ride is no jump, also on a computer that looks once a second', () => {
  let t = 0;
  const jumped = jumps(() => t),
    go = (x, ms) => ((t += ms), jumped({ x, y: 0 }));
  assert.deepEqual([go(0, 0), go(112, 250), go(560, 1000), go(1000, 250)], [true, false, false, true]);
});
test("a county's title in its parts", () => {
  assert.deepEqual(countyAndState('34017', 'Hudson County, NJ'), {
    county: 'Hudson County',
    short: 'NJ',
    state: 'New Jersey',
  });
  assert.equal(countyAndState(null, 'New York (Manhattan)').county, 'New York County', 'the map that opens first');
  assert.equal(countyAndState('99999', 'Your own town').county, '');
});
const zone = (level, ...names) => ({
    name: names.join(' or ') || 'By choice, no zone',
    level,
    schools: names.map((name) => ({ name, grades: '' })),
  }),
  about = { year: '2024-25', note: 'Some schools are by choice.' },
  plain = { district: { name: 'Oak District' }, high: null, year: '2025-26', zoned: [null, null, null], about: null };
test('the assigned school where zones are published, and the district everywhere else', () => {
  assert.deepEqual(schoolPart(plain), {
    text: 'Oak District',
    tip: 'School district: Oak District. School year 2025-26.',
  });
  assert.doesNotMatch(schoolPart(plain).tip, /assigned/i);
  const zoned = { ...plain, zoned: [zone(0, 'PS 1 Oak'), zone(1, 'Elm Middle'), zone(2)], about };
  assert.deepEqual(schoolPart(zoned), {
    text: 'PS 1 Oak',
    tip: 'Assigned elementary school: PS 1 Oak. Middle: Elm Middle. High: by choice. School district: Oak District. School year 2024-25. Some schools are by choice.',
  });
  // Families choose there, or nobody says anything: no guess at a school.
  for (const z of [zone(0), null]) assert.equal(schoolPart({ ...zoned, zoned: [z, null, null] }).text, 'Oak District');
  assert.deepEqual(schoolPart({ ...plain, district: undefined, year: '' }), { text: '', tip: '' });
});
const here = {
  ...plain,
  jumped: false,
  county: 'Hudson County',
  state: 'New Jersey',
  short: 'NJ',
  city: { name: 'Hoboken' },
  zip: { name: '07030' },
};
test('the line leaves out what is not known, and the small ones in fast flight', () => {
  const said = (h, slow = true) => Object.values(partsOf(h, '', slow)).map((p) => p.text);
  assert.deepEqual(said(here), ['Hoboken', 'Hudson County, NJ', '07030', 'Oak District']);
  assert.deepEqual(said(here, false), ['Hoboken', 'Hudson County, NJ', '', '']);
  assert.deepEqual(said({ ...here, city: null, zip: null }), [
    'Outside any city',
    'Hudson County, NJ',
    '',
    'Oak District',
  ]);
  assert.equal(said({ ...here, city: undefined })[0], '');
  assert.equal(partsOf(here, 'Zip 07030: homes ~$897K', true).zip.tip, 'Zip 07030: homes ~$897K');
  assert.equal(namesOf({ ...here, zoned: [zone(0, 'PS 1 Oak')], about }, true).school, 'PS 1 Oak zone');
});
test('each part has a fixed width, and those at the end go first', () => {
  const wide = widths(2000, 4);
  assert.equal(wide.length, 4);
  assert.deepEqual(
    widths(
      wide.reduce((a, b) => a + b),
      4,
    ),
    wide,
  );
  for (let room = 250; room < 800; room += 10) {
    const all = widths(room, 4);
    assert.ok(all.reduce((a, b) => a + b, 0) <= room && all.length >= 2);
  }
  assert.deepEqual([widths(460, 4).length, widths(310, 4).length, widths(600, 2).length], [4, 3, 2]);
  assert.deepEqual(widths(200, 4), []);
});
test('the large message covers nothing: in the middle, beside what is there, or not at all', () => {
  const rect = (left, top, right, bottom) => ({ left, top, right, bottom }),
    bar = rect(370, 16, 910, 98);
  assert.deepEqual(roomFor(400, 110, 1280, 720, []), [440, 86]);
  const [x, y] = roomFor(400, 110, 1280, 720, [bar]);
  assert.ok(x === 440 && y >= 112);
  const [left] = roomFor(400, 110, 1280, 720, [bar, rect(700, 70, 1264, 600)]);
  assert.ok(left + 400 < 700 && left > 0);
  assert.equal(roomFor(340, 110, 390, 844, [rect(0, 60, 390, 800)]), null);
});
