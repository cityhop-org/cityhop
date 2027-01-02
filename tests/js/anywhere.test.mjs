import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { candidates, lookFor } from '../../web/src/anywhere.ts';
import { fullAddress } from '../../web/src/full-address.ts';
import { exactStreet } from '../../web/src/addresses.ts';
const us = {
  zips: {
    '00501': ['01001', 30, -90],
    '00777': ['01003', 30.1, -90],
    '00888': ['01005', 30.2, -90],
    '09999': ['02001', 60, -150],
  },
  towns: [['Smallville', 'GA', '01001', 30, -90]],
  counties: { '01001': 'Main County, GA', '01003': 'Next County, GA' },
};
// Zip 00501 lies mostly in 01001, but Border Rd is over the line in 01003.
const lists = {
    '01001': [['Main St', '00501', [1, 98, 0, 0, 0, 0, 200]]],
    '01003': [
      ['Border Rd', '00501', [1, 98, 1, 5000, 0, 5000, 200]],
      ['Main St', '00777', [1, 98, 0, 9, 9, 9, 99]],
    ],
  },
  asked = [];
const numbers = async (c) => {
  asked.push(c);
  if (!lists[c]) throw Error('404');
  return lists[c];
};
test('a full address has a number, a street and a zip or a town with its state', () => {
  assert.deepEqual(fullAddress('12 Main St, Smallville, GA 00501', us).at, ['01001', 30, -90]);
  assert.equal(fullAddress('12 Main St, smallville, ga', us).at[0], '01001');
  const own = fullAddress('12 Main St, Smallville, GA 12121', us);
  assert.equal(own.at[0], '01001');
  assert.equal(own.zip, '', 'a zip on no map is left out');
  for (const q of [
    '12 Main St',
    'Main St, Smallville, GA 00501',
    '12 Main St, Nowhere, GA',
    '12 Main St, X, GA 12121',
    '00501',
  ])
    assert.equal(fullAddress(q, us), null, q);
});
test('the counties around come after the one that holds the zip', () =>
  assert.deepEqual(candidates(us.zips['00501'], us.zips, 3), ['01001', '01003', '01005']));
test('an address is found, with the way there and the name of the house', async () => {
  asked.length = 0;
  const { found } = await lookFor('51 Main Street Apt 3, Smallville, GA 00501-1234', us, numbers);
  assert.equal(found.title, '51 Main St');
  assert.equal(found.sub, '00501, Main County, GA');
  assert.match(found.href, /^\?town=01001&at=.*&home=51%20Main%20St$/);
  assert.deepEqual(asked, ['01001']);
});
test('a zip that crosses the border is followed into the next county', async () => {
  const { found } = await lookFor('51 Border Rd, Smallville, GA 00501', us, numbers);
  assert.match(found.href, /town=01003&at=5000%2C/);
});
test('a number that is not known offers the street and the zip, and never a street elsewhere', async () => {
  const { found, missing } = await lookFor('5000 Main St, Smallville, GA 00501', us, numbers);
  assert.equal(found, undefined);
  assert.deepEqual(
    missing.map((r) => r.title),
    ['Main St', '00501'],
  );
  assert.match(missing[0].href, /town=01001&at=0%2C200%2C0/, 'the end with the closest number');
  assert.match(missing[0].sub, /5000 is not on record, 99 is the closest/);
  assert.deepEqual(
    (await lookFor('5 Lost Ln, Smallville, GA 00501', us, numbers)).missing.map((r) => r.title),
    ['00501'],
  );
  assert.equal(await lookFor('hello', us, numbers), null);
});
test('the same address one zip over is offered, not chosen', async () => {
  const near = { ...us, zips: { ...us.zips, '00502': ['01001', 30, -90] } },
    { found, missing } = await lookFor('51 Main St, Smallville, GA 00502', near, numbers);
  assert.equal(found, undefined);
  assert.equal(missing[0].title, '51 Main St');
  assert.match(missing[0].sub, /^00501/);
});
test('a zip that is on no map must at least look alike before an address is chosen', async () => {
  assert.equal((await lookFor('51 Main St, Smallville, GA 00599', us, numbers)).found.title, '51 Main St');
  const { found, missing } = await lookFor('51 Main St, Smallville, GA 98765', us, numbers);
  assert.equal(found, undefined);
  assert.equal(missing[0].title, '51 Main St');
  const city = { ...us, towns: [['New York', 'NY', '36047', 40.6, -73.9]], zips: { 10001: ['36061', 40.7, -74] } };
  assert.equal(fullAddress('350 5th Ave, New York, NY', city).at[0], '36061');
});
// Exact numbers, as exactOf in files.ts gives them.
const source = {
    name: 'Main County',
    url: 'https://x.test',
    licence: 'CC BY',
    licence_url: 'https://y.test',
    edited: '',
  },
  points =
    (...rows) =>
    async (c) =>
      c === '01001' ? { source, streets: rows.map(exactStreet) } : null;
test('an exact number is the answer, and the long list of ranges is not even fetched', async () => {
  asked.length = 0;
  const exact = points(['Main St', '00501', [51], [30], [-40]]),
    { found } = await lookFor('51 Main St, Smallville, GA 00501', us, numbers, undefined, exact);
  assert.equal(found.href, '?town=01001&at=30%2C-40%2C0&home=51%20Main%20St&exact=1');
  assert.deepEqual([found.how, found.from], ['exact', source]);
  assert.deepEqual(asked, []);
});
test('without an exact number the range answers, and says so', async () => {
  for (const exact of [
    undefined,
    async () => null,
    async () => {
      throw Error('no network');
    },
    points(['Main St', '00501', [53], [30], [-40]]),
  ]) {
    const { found } = await lookFor('51 Main St, Smallville, GA 00501', us, numbers, undefined, exact);
    assert.equal(found.how, 'about here');
    assert.ok(!found.href.includes('exact') && !found.from);
  }
});
test('one address in two places is for a person to choose', async () => {
  const exact = points(['Main St', '00501', [51, 0], [0, 10], [0, 900]]),
    { found, missing } = await lookFor('51 Main St, Smallville, GA 00501', us, numbers, undefined, exact);
  assert.equal(found, undefined);
  assert.deepEqual(
    missing.map((r) => [r.title, r.how, r.twin]),
    [
      ['51 Main St', 'exact, the southern one', true],
      ['51 Main St', 'exact, the northern one', true],
    ],
  );
  assert.equal(new Set(missing.map((r) => r.name)).size, 2);
});
test('without a zip code it is the street in the town that was named', async () => {
  const two = { ...us, zips: { ...us.zips, '00502': ['01001', 30.3, -90] } },
    exact = points(['Main St', '00502', [51], [1], [1]], ['Main St', '00501', [51], [9000], [1]]);
  assert.match(
    (await lookFor('51 Main St, Smallville, GA', two, numbers, undefined, exact)).found.sub,
    /^00501/,
    'though the other one is closer to the middle of the county',
  );
});
