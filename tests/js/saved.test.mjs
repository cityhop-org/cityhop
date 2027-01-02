// Saved homes: what is kept, what comes back from a damaged list, and what two homes look like side by side. All places are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import * as saved from '../../web/src/saved.ts';
import { amount, asText, compare, glance, nameOf } from '../../web/src/saved-words.ts';
const { add, BLANK, KEY, MOST, NOTE, VERSION } = saved;
const JAN = Date.UTC(2027, 0, 1, 12),
  FEB = Date.UTC(2027, 1, 1, 12);
let box = {},
  refuse = false;
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k) => box[k] ?? null,
    setItem(k, v) {
      if (refuse) throw Error('full');
      box[k] = v;
    },
  },
});
const facts = (o = {}) => ({ ...BLANK, title: '12 Maple St', kind: 'House', ...o }),
  sale = (price, o = {}) => ({ price, month: 'Sep 2025', unit: '', doubt: false, ...o }),
  home = (n = 0, o = {}) => ({
    at: [40 + n / 1000, -100],
    flat: '',
    stand: null,
    town: '20135',
    county: 'Ness County, KS',
    facts: facts(o),
  }),
  names = () => saved.savedHomes().map(nameOf),
  stored = () => JSON.parse(box[KEY]);
function empty() {
  box = {};
  refuse = false;
  saved.reread();
}
test.beforeEach(empty);

test('a home is kept with its version and its day, the newest first', () => {
  assert.equal(add(home(0, { title: 'A' }), JAN), '');
  assert.equal(add(home(1, { title: 'B' }), JAN), '');
  saved.reread();
  assert.deepEqual(names(), ['B', 'A']);
  const [b, a] = saved.savedHomes();
  assert.notEqual(a.id, b.id, 'saved in the same moment');
  assert.equal(stored().v, VERSION);
  assert.deepEqual([a.saved, a.seen, a.note], [JAN, JAN, '']);
});
test('the list and a note have a limit', () => {
  for (let n = 0; n < MOST; n++) assert.equal(add(home(n), JAN), '');
  assert.match(add(home(MOST), JAN), /Remove one first/);
  assert.equal(stored().homes.length, MOST);
  const [{ id }] = saved.savedHomes();
  saved.write(id, 'x'.repeat(NOTE + 50));
  saved.reread();
  assert.equal(saved.savedHomes()[0].note.length, NOTE);
});
test('a removed home comes back to its place, with its note', () => {
  for (const title of ['A', 'B', 'C']) add(home(0, { title }), JAN);
  const { id } = saved.savedHomes()[1];
  saved.write(id, 'Quiet street');
  saved.remove(id);
  assert.deepEqual(names(), ['C', 'A']);
  assert.equal(saved.removed().note, 'Quiet street');
  assert.ok(saved.restore());
  assert.deepEqual(names(), ['C', 'B', 'A']);
  assert.equal(saved.savedHomes()[1].note, 'Quiet street');
  assert.equal(saved.restore(), false, 'only once');
});
test('a full list has no room for the one that was removed', () => {
  for (let n = 0; n < MOST; n++) add(home(n), JAN);
  saved.remove(saved.savedHomes()[0].id);
  add(home(MOST), JAN);
  assert.equal(saved.restore(), false);
  assert.equal(saved.savedHomes().length, MOST);
});
test('damaged storage: what is good stays', () => {
  for (const text of ['', '{', 'null', '[]', '7', '{"v":"1","homes":[]}', '{"v":1,"homes":{}}'])
    assert.deepEqual(saved.opened(text), { homes: [], newer: false }, text);
  add(home(0, { title: 'A', built: '1987', near: { park: 100 } }), JAN);
  const [good] = stored().homes,
    read = (...homes) => saved.opened(JSON.stringify({ v: 1, homes })).homes;
  assert.deepEqual(read(good), [good]);
  assert.deepEqual(read(null, 3, {}, { ...good, at: [400, 0] }, { ...good, id: '<b>' }, { ...good, town: '../x' }), []);
  assert.equal(read(good, good).length, 1, 'the same one twice');
  const { flat, ...before } = { ...good, flat: '12 1 C' };
  assert.equal(read({ ...before, flat })[0].flat, '12 1 C');
  assert.equal(read(before)[0].flat, '', 'a list from before flats had a place of their own');
  const [mended] = read({
    ...good,
    note: 'n'.repeat(900),
    seen: 'yesterday',
    stand: [1],
    facts: { ...good.facts, built: 1987, near: { park: 'far' }, sale: { price: '$1' } },
  });
  assert.equal(mended.note.length, NOTE);
  assert.equal(mended.seen, 0);
  assert.equal(mended.stand, null);
  assert.deepEqual(
    [mended.facts.title, mended.facts.built, mended.facts.near, mended.facts.sale],
    ['A', '', null, null],
  );
  assert.equal(read(...Array.from({ length: 80 }, (_, n) => ({ ...good, id: 'a' + n }))).length, MOST);
});
test('a list from a newer version is left alone', () => {
  box[KEY] = JSON.stringify({ v: VERSION + 1, homes: ['?'] });
  saved.reread();
  const before = box[KEY];
  assert.match(add(home(), JAN), /newer version/);
  assert.equal(box[KEY], before);
});
test('without storage the list lasts for the visit, and says so', () => {
  refuse = true;
  assert.equal(add(home(0, { title: 'A' }), JAN), '');
  add(home(1, { title: 'B' }), JAN);
  assert.deepEqual(names(), ['B', 'A']);
  assert.equal(saved.stays(), false);
  refuse = false;
  add(home(2, { title: 'C' }), JAN);
  assert.equal(stored().homes.length, 3, 'all of them once there is room again');
});
test('another tab is not overwritten', () => {
  add(home(0, { title: 'A' }), JAN);
  const other = { ...stored().homes[0], id: 'other', facts: facts({ title: 'From the other tab' }) };
  box[KEY] = JSON.stringify({ v: 1, homes: [other, ...stored().homes] });
  add(home(1, { title: 'B' }), JAN);
  assert.deepEqual(names(), ['B', 'From the other tab', 'A']);
});
test('going there brings the facts up to date, but never to less than before', () => {
  add(home(0, { sale: sale('$412K'), near: { park: 100 } }), JAN);
  const [{ id }] = saved.savedHomes(),
    now = () => saved.savedHomes()[0];
  saved.write(id, 'Mine');
  assert.equal(saved.refresh(id, facts({ near: { park: 100 } }), FEB), false, 'the sales are switched off');
  assert.equal(saved.refresh(id, facts({ sale: sale('$500K') }), FEB), false, 'the places did not come');
  assert.equal(now().seen, JAN);
  assert.ok(saved.refresh(id, facts({ sale: sale('$500K'), near: { park: 90 } }), FEB));
  assert.deepEqual([now().facts.sale.price, now().seen, now().saved, now().note], ['$500K', FEB, JAN, 'Mine']);
  assert.equal(saved.refresh('nobody', facts(), FEB), false);
});
const side = (...list) => {
  empty();
  for (const o of list.toReversed()) add(home(0, o), JAN);
  const rows = compare(saved.savedHomes());
  return Object.fromEntries(rows.map((r) => [r.label, r.cells]));
};
const best = (cells) => cells.map((c) => c.best);
test('prices as numbers', () => {
  assert.deepEqual(['$412K', '$1.5M', '$2,100/mo', '$950', '', 'Sold'].map(amount), [
    412e3,
    15e5,
    2100,
    950,
    null,
    null,
  ]);
});
test('side by side: the lowest and the closest are marked, a gap says so', () => {
  const r = side(
    {
      sale: sale('$1.2M', { unit: 'Unit 4B' }),
      typical: '$900K',
      rent: '$3,100/mo',
      near: { park: 100, grocery: 5000 },
    },
    { sale: sale('$655K'), typical: '$598K', built: '1987', near: { park: 110, grocery: 300 } },
    {},
  );
  assert.deepEqual(best(r['Last sale']), [false, true, false]);
  assert.equal(r['Last sale'][0].more, 'Sep 2025, Unit 4B');
  assert.deepEqual(r['Last sale'][2], { text: '', more: '', unsure: false, best: false });
  assert.deepEqual(best(r['Zip typical']), [false, true, false]);
  assert.deepEqual(best(r['Zip rent']), [false, false, false], 'the only one known is not the lowest');
  assert.deepEqual(best(r.Groceries), [false, true, false]);
  assert.deepEqual(best(r.Park), [false, false, false], 'both read ~2 min walk');
  assert.deepEqual(
    r.Built.map((c) => c.text),
    ['', '1987', ''],
  );
  assert.deepEqual([r.Type[2].text, r.Park[2].text], ['House', '']);
});
test('side by side: a walk is told as on the card, and a guess has its ~', () => {
  const near = { grocery: 300, park: 500, cafe: 200 };
  const r = side({ near, walks: { grocery: [840, 1100], park: null } }, { near });
  const said = (row) => r[row].map((c) => c.text);
  assert.deepEqual(said('Groceries'), ['14 min walk', '~5 min walk']);
  assert.deepEqual(best(r.Groceries), [false, true], 'the shorter way, and not the same straight line');
  assert.deepEqual(said('Park'), ['~1 min drive', '~8 min walk'], 'no way on foot');
  assert.deepEqual(said('Coffee'), ['~3 min walk', '~3 min walk']);
});
test('side by side: trips by car come before what is nearby, the quickest is marked, and the text has them', () => {
  add(home(0, { title: 'A' }), JAN);
  add(home(1, { title: 'B', near: { park: 100 } }), FEB);
  const rush = { name: 'Atlanta, GA', usual: 1.3, bad: 2, when: '' },
    drives = [
      {
        name: 'Work',
        trips: [
          { drive: { seconds: 1200, metres: 9e3 }, rush },
          { drive: { seconds: 900, metres: 8e3 }, rush },
        ],
      },
      {
        name: 'Family',
        trips: [
          { drive: { far: true }, rush: null },
          { drive: undefined, rush: null },
        ],
      },
    ],
    homes = saved.savedHomes(),
    rows = compare(homes, drives),
    row = (label) => rows.find((r) => r.label === label);
  assert.deepEqual(
    row('Work, by car').cells.map((c) => [c.text, c.more, c.best]),
    [
      ['20 min', 'Rush hour 26\u201340 min', false],
      ['15 min', 'Rush hour 20\u201330 min', true],
    ],
  );
  assert.deepEqual(
    row('Family, by car').cells.map((c) => [c.text, c.more]),
    [
      ['', 'Too far to work out here'],
      ['\u2026', ''],
    ],
  );
  const labels = rows.map((r) => r.label);
  assert.ok(labels.indexOf('Work, by car') < labels.indexOf('Park'));
  assert.match(asText(homes, drives), /without traffic\.\n[^]*\nWork, by car: 20 min \(Rush hour 26\u201340 min\)/);
  assert.doesNotMatch(asText(homes), /by car/);
});
test('a list from before there were walks keeps all it has', () => {
  add(home(0, { near: { park: 100 } }), JAN);
  const old = JSON.parse(localStorage.getItem(KEY));
  delete old.homes[0].facts.walks;
  localStorage.setItem(KEY, JSON.stringify(old));
  saved.reread();
  const { facts: f } = saved.savedHomes()[0];
  assert.deepEqual([f.near, f.walks, f.title], [{ park: 100 }, null, '12 Maple St']);
});
test('side by side: what is known of none of them has no row, what is known of one has', () => {
  const labels = (...list) => Object.keys(side(...list));
  assert.deepEqual(labels({}, {}), ['Type', 'County']);
  assert.deepEqual(labels({}, { built: '1987' }), ['Type', 'Built', 'County']);
  assert.deepEqual(labels({ size: '900 sq ft' }, { beds: '2' }), ['Type', 'Size', 'Bedrooms', 'County']);
  // The line above a group is drawn by the first row that is left of it.
  side({ rent: '$950/mo', kind: '', beds: '3' }, { kind: '', near: { school: 200 } });
  assert.deepEqual(
    compare(saved.savedHomes()).map((r) => [r.label, r.first]),
    [
      ['Zip rent', true],
      ['Bedrooms', true],
      ['School', true],
      ['County', true],
    ],
  );
});
test('side by side: an unsure price is no lowest price, and neither is one that is alike', () => {
  const doubt = side({ sale: sale('$300K', { doubt: true }) }, { sale: sale('$400K') });
  assert.deepEqual(best(doubt['Last sale']), [false, false]);
  assert.equal(doubt['Last sale'][0].unsure, true);
  assert.deepEqual(best(side({ sale: sale('$400K') }, { sale: sale('$400K') })['Last sale']), [false, false]);
  const [unclear] = side({ sale: sale('') }, {})['Last sale'];
  assert.deepEqual([unclear.text, unclear.more, unclear.unsure], ['Not clear', 'sold Sep 2025', true]);
});
test('the list in short, and as text', () => {
  assert.equal(glance(facts({ sale: sale('$412K', { doubt: true }) })), '$412K ~, sold Sep 2025');
  assert.equal(glance(facts({ typical: '$416K' })), '$416K typical in this zip');
  assert.equal(glance(BLANK), 'Price unknown');
  add(home(0, { title: '', kind: 'House' }), JAN);
  add(home(1, { about: true, sale: sale('$412K'), zip: '00000' }), JAN);
  saved.write(saved.savedHomes()[0].id, 'Ask about the roof');
  const text = asText(saved.savedHomes());
  assert.match(text, /^Saved homes.*\n\n12 Maple St \(estimated address\)\nLast sale: \$412K \(Sep 2025\)\n/);
  assert.match(text, /\nLast sale: Unknown\n/);
  assert.doesNotMatch(text, /Size/, 'nobody knows it');
  assert.match(
    text,
    /County: Ness County, KS \(zip 00000\)\nNote: Ask about the roof\nFacts from Jan 1, 2027\n\nHouse without an address\n/,
  );
  assert.doesNotMatch(text, /http|-100|undefined|null/);
});
test('side by side: the value for tax has its year below it, and none is the lowest', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-02') }); // or these years get old
  const homes = [
    { lot: '6,210 sq ft', worth: '$412K, 2026', tax: '$5,120, 2025' },
    { lot: '1.2 acres', worth: '$90K, 2024' },
    { worth: '$80K, 2021' },
  ].map((f) => ({ county: '', facts: { ...BLANK, ...f } }));
  const of = (label) =>
    compare(homes)
      .find((r) => r.label === label)
      ?.cells.map((c) => [c.text, c.more, c.best]);
  assert.deepEqual(of('Lot'), [
    ['6,210 sq ft', '', false],
    ['1.2 acres', '', false],
    ['', '', false],
  ]);
  assert.deepEqual(of('Value for tax'), [
    ['$412K', '2026', false],
    ['$90K', '2024', false],
    ['$80K', '2021, old number', false],
  ]);
  assert.deepEqual(of('Property tax'), [
    ['$5,120', '2025', false],
    ['', '', false],
    ['', '', false],
  ]);
});
