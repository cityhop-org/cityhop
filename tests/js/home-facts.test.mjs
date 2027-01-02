// What the tax office wrote down about a home: which record is of which building, and what the card makes of it. Made-up homes only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import './fake-canvas.mjs';
import { tiles, world } from '../../web/src/world.ts';
import { toLatLon, toLocal } from '../../web/src/geo.ts';
import { buildings, facts } from '../../web/src/homes.ts';
import { words } from '../../web/src/home-words.ts';
import { now } from '../../web/src/county.ts';
import { saved } from '../../web/src/read.ts';
import { isFacts, isPiece, recordIn, recordOf } from '../../web/src/home-facts.ts';

const P = [
  [100, 100],
  [120, 100],
  [120, 120],
  [100, 120],
];
const SOURCE = {
  name: 'Maple County',
  url: 'https://example.org/',
  licence: 'CC0',
  licence_url: 'https://example.org/cc0',
  date: '2026-11-12',
};
const file = (more = {}) => ({ source: SOURCE, match: 'land', squares: { '0_0': [0, 9, 2] }, ...more });
// The first is in the building above, the second far from it.
const piece = (more = {}) => ({
  x: [1100, 3000],
  y: [1100, 3000],
  year: [1956, 2001],
  area: [1556, 900],
  beds: [3, 0],
  baths: [1.5, 1],
  storeys: [2, 1],
  address: ['12 Maple St', '14 Maple St'],
  ...more,
});
const same = (p) => p,
  record = (more, f) => recordIn(piece(more), P, same, file(f));
function building(kind = 1) {
  const t = { i: 0, j: 0, H: new Float32Array(1089).fill(5), entries: [[80, kind, 0, []]], taxed: [], outlines: [P] };
  tiles.clear();
  tiles.set('0_0', t);
  return buildings(t)[0];
}
const say = (r, known = {}, kind = 1) => words(facts(building(kind), { ...known, record: r }));
const line = (w) => w.facts.map((f) => f.text).join(' \u00b7 ');

test('the record whose point lies in the building is its own, and two of them are none', () => {
  const r = record();
  assert.deepEqual([r.year, r.area, r.beds, r.baths, r.stories, r.homes], [1956, 1556, 3, 1.5, 2, 1]);
  assert.equal(record({ x: [900, 3000] }), null, 'beside it is not in it');
  assert.equal(record({ x: [1100, 1150], y: [1100, 1150] }), null);
  // A county next door counts from another middle.
  assert.equal(recordIn(piece({ x: [100, 3000] }), P, ([x, y]) => [x + 100, y], file()).address, '12 Maple St');
});
test('the card says it in one line, in American words, and leaves out what is not known', () => {
  assert.equal(
    line(say(record())),
    'House \u00b7 Built 1956 \u00b7 3 bed \u00b7 1.5 bath \u00b7 1,556 sq ft \u00b7 2 stories',
  );
  assert.equal(
    line(say(record({ beds: [0, 0], baths: undefined, storeys: [1, 1] }))),
    'House \u00b7 Built 1956 \u00b7 1,556 sq ft \u00b7 1 story',
  );
  assert.equal(
    line(say(record({ storeys: [1.5, 1] })))
      .split(' \u00b7 ')
      .at(-1),
    '1.5 stories',
  );
  assert.equal(line(say(null)), '', 'without a record there is nothing to say but what it is, which is the title');
});
test('rooms and size of several homes are those of all, and of single flats nothing is said', () => {
  const some = { homes: [3, 1], beds: [7, 0], area: [3200, 900] };
  assert.equal(
    line(say(record(some), {}, 0)),
    'Building with 3 homes \u00b7 Built 1956 \u00b7 7 bed in all \u00b7 1.5 bath in all \u00b7 3,200 sq ft in all \u00b7 2 stories',
  );
  const flats = { homes: [120, 1], beds: [0, 0], baths: [0, 0], area: [0, 0], storeys: [0, 0], address: ['', ''] };
  const w = say(record(flats), {}, 0);
  assert.equal(w.title.text, 'Building with 120 homes');
  assert.equal(line(w), 'Built 1956');
});
test('its address is the title where the land is known or the number is the one we had, and else ours stays', () => {
  const near = { number: '16 Maple St' },
    title = (r, known) => say(r, known).title;
  assert.deepEqual(title(record(), near), { text: '12 Maple St', why: undefined });
  const point = record({}, { match: 'point' });
  assert.equal(title(point, near).text, '16 Maple St');
  assert.match(title(point, near).why, /a few doors off/);
  assert.deepEqual(title(point, { number: '12 Maple Street' }), { text: '12 Maple St', why: undefined });
  assert.deepEqual(title(point, { ...near, asked: '12 maple st' }), { text: '12 Maple St', why: undefined });
  assert.equal(say(point, near).facts[1].text, 'Built 1956', 'the rest of the record counts all the same');
});
test('the sources name the office, the date and the terms', () => {
  const s = say(record()).sources.find((s) => /Maple County/.test(s.from));
  assert.deepEqual(s, {
    from: 'Maple County, tax records, Nov 12, 2026',
    what: 'Address, kind, year built, bedrooms, bathrooms, size, stories',
    url: 'https://example.org/',
    terms: ['CC0', 'https://example.org/cc0'],
  });
});
test('a source that asks for its own words gets all of them, and its own terms are linked', () => {
  const source = { ...SOURCE, licence: 'Own terms', credit: 'Maple data are a product of Maple.' },
    s = say(record({}, { source })).sources.find((s) => /Maple County/.test(s.from));
  assert.deepEqual([s.terms, s.credit], [['its own', 'https://example.org/cc0'], 'Maple data are a product of Maple.']);
});
test('a file without its source is refused, and so is a piece with a list that is too short', () => {
  assert.ok(isFacts(file()) && isPiece(piece()) && isPiece(piece({ beds: undefined })));
  assert.ok(!isFacts(file({ source: { ...SOURCE, licence: '' } })) && !isFacts(file({ match: undefined })));
  assert.deepEqual(Object.keys(saved(isFacts, file({ squares: { a: [0, 1, 1], b: ['x'] } })).squares), ['a']);
  assert.ok(!isPiece(piece({ beds: [3] })) && !isPiece(piece({ year: ['1956', 0] })));
});
test('only the list and one square are asked for, once, and a card asks again after a failure', async (t) => {
  const asked = [],
    data = gzipSync(JSON.stringify(piece())),
    had = now.county;
  let broken = true;
  t.mock.method(globalThis, 'fetch', async (u, how) => {
    asked.push(`${u}`.replace(/.*\//, ''));
    if (/versions/.test(u)) return new Response('{}');
    if (broken) return new Response('', { status: 503 });
    if (/json\.gz/.test(u))
      return new Response(gzipSync(JSON.stringify(file({ squares: { '0_0': [5, data.length, 2] } }))));
    assert.equal(how.headers.Range, `bytes=5-${4 + data.length}`);
    return new Response(data, { status: 206 });
  });
  t.mock.method(console, 'warn', () => {});
  t.after(() => (now.county = had));
  now.county = '01001';
  const q = building();
  assert.equal(await recordOf(q), null);
  broken = false;
  asked.length = 0;
  assert.equal((await recordOf(q)).address, '12 Maple St');
  assert.equal((await recordOf(q)).year, 1956);
  assert.deepEqual(asked, ['01001.facts.json.gz', '01001.facts.pack?5-129']);
});
test('over the county line the record is found in the file of that county, which counts from another middle', async (t) => {
  const here = [40, -100],
    there = [40.05, -100.07],
    from = (origin, f) => {
      world.idx = { origin };
      const made = f();
      world.idx = { origin: here };
      return made;
    };
  const q = (from(here, () => null), building()),
    [x, y] = toLocal(...toLatLon(...q.at), there),
    [i, j] = [x, y].map((v) => Math.floor(v / 512)),
    data = gzipSync(
      JSON.stringify(piece({ x: [Math.round((x - i * 512) * 10), 0], y: [Math.round((y - j * 512) * 10), 0] })),
    );
  const list = { name: 'Elm', state: 'AL', origin: there, bytes: 0, squares: {} };
  t.mock.method(globalThis, 'fetch', async (u) => {
    if (/versions/.test(u)) return new Response('{}');
    if (/facts\.json/.test(u))
      return new Response(gzipSync(JSON.stringify(file({ squares: { [`${i}_${j}`]: [0, data.length, 2] } }))));
    return new Response(/pack/.test(u) ? data : gzipSync(JSON.stringify(list)), { status: 200 });
  });
  now.beyond = {
    at: () => '01003',
    codes: () => ['01001', '01003'],
    move: { spot: (_, p) => toLocal(...from(there, () => toLatLon(...p))) },
  };
  t.after(() => {
    now.beyond = null;
    world.idx = null;
  });
  assert.ok(i !== 0 || j !== 0, 'another square than on this page');
  assert.equal((await recordOf(q)).address, '12 Maple St');
});

// Lot, value for tax and tax came later (#218): an older file has none of them, and an older page does not ask.
const money = { lot: [6210, 65300], worth: [412000, 90000], tax: [5120, 0] },
  once = { years: { worth: 2026, tax: 2025 }, note: 'The estimate of the county.' };
test('the lot stands beside the size, and the value for tax behind a click, with its year and called what it is', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-02') }); // or these years get old
  const w = say(record(money, once));
  assert.match(line(w), /1,556 sq ft \u00b7 6,210 sq ft lot$/);
  assert.deepEqual(w.more, [
    '2 stories',
    'Value for property tax, 2026: $412K. Not an asking price.',
    'The estimate of the county.',
    'Property tax, 2025: $5,120.',
  ]);
  assert.doesNotMatch(line(w), /\$/, 'no money among the facts, where it reads like a price');
  assert.deepEqual(w.prices, []);
  assert.match(w.sources.find((s) => /Maple County/.test(s.from)).what, /lot, value for property tax, property tax$/);
});
test('a large lot is in acres', () => {
  const lot = (feet) => line(say(record({ lot: [feet, 0] }))).match(/[\d.,]+ [a-z ]+ lot/)?.[0];
  assert.deepEqual(
    [lot(21700), lot(21780), lot(43560), lot(54500), lot(5227200), lot(0)],
    ['21,700 sq ft lot', '0.5 acre lot', '1 acre lot', '1.3 acre lot', '120 acre lot', undefined],
  );
});
test('money without its year is not shown, and a year of its own goes before that of the county', () => {
  assert.deepEqual(say(record(money)).more, []);
  const own = record({ ...money, worth_year: [2024, 2026] }, once);
  assert.deepEqual(
    [own.worth, own.tax],
    [
      { dollars: 412000, year: 2024 },
      { dollars: 5120, year: 2025 },
    ],
  );
});
test('a lot that was measured says so', () => {
  assert.match(say(record(money, { ...once, lot: 'outline' })).more.at(-1), /measured on the map of the county/);
});
test('an older file is read as before, and a strange new field does not lose the rest', () => {
  const r = record();
  assert.deepEqual([r.lot, r.worth, r.tax, say(r).more], [0, null, null, []]);
  assert.ok(!isPiece(piece({ lot: [1] })) && !isPiece(piece({ worth: ['1', 2] })));
  const f = saved(isFacts, file({ years: 'x', note: 5, lot: 1 }));
  assert.deepEqual([f.years, f.note, f.lot, f.match], [undefined, undefined, undefined, 'land']);
});
test('a number that is more than three years old says so', () => {
  const of = (back) => {
    const year = new Date().getFullYear() - back;
    return say(record(money, { years: { worth: year, tax: year } })).more.slice(1);
  };
  assert.ok(of(3).every((s) => !/old/i.test(s)));
  const [worth, tax] = of(4);
  assert.match(worth, /: \$412K\. Old number\. Not an asking price\.$/);
  assert.match(tax, /: \$5,120\. Old number\.$/);
});
