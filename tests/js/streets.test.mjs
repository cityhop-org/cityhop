import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { pieceFor, suggest, streetOf } from '../../web/src/streets.ts';
import { start, streetKey, spellOut, addressIndex } from '../../web/src/addresses.ts';
import { blockOf } from '../../web/src/howaddress.ts';
const us = {
  zips: {
    '00501': ['01001', 30, -90],
    '00502': ['01001', 30, -90],
    '00777': ['02003', 30.1, -90],
    '00888': ['01005', 30.2, -90],
  },
  towns: [
    ['Smallville', 'GA', '01001', 30, -90],
    ['Big City', 'AL', '02003', 30, -90],
  ],
  counties: { '01001': 'Main County, GA', '01005': 'Next County, GA', '02003': 'Far County, AL' },
};
const files = {
    mai: { '': 6 },
    main_s: {
      'Main St': [
        ['01001', '00501', 1, 199],
        ['02003', '00777', 1, 99],
        ['01005', '00888', 1, 99],
      ],
    },
    cam: { 'Cmt Arenoso': [['02003', '00777', 3000, 3099]], 'Camden Rd': [['01001', '00501', 1, 9]] },
  },
  asked = [];
const get = async (s) => {
    asked.push(s);
    return files[s] || {};
  },
  titles = async (q, here) => (await suggest(q, us, get, here)).rows.map((r) => `${r.title} ${r.sub}`);
test('the Census spelling and the usual one are the same street', () => {
  assert.equal(streetKey('Cmt Arenoso'), streetKey('Caminito Arenoso'));
  assert.equal(streetKey('W Cll Uno'), streetKey('West Calle Uno'));
  assert.equal(streetKey('Cam'), 'cam', 'half a word stays as typed');
  assert.equal(spellOut('Cmt Arenoso'), 'Caminito Arenoso');
  assert.equal(spellOut('Camden Rd'), 'Camden Rd');
  assert.equal(
    addressIndex([['Cmt Arenoso', '00777', [3001, 98, 0, 0, 0, 0, 100]]])('3003 caminito aren', { x: 0, y: 0 })[0]
      .title,
    '3003 Caminito Arenoso',
  );
});
test('the letters say which file to open, and a cut file sends you deeper', async () => {
  assert.equal(start('oak street', 6), 'oak_st');
  assert.equal(start('elm', 6), 'elm___');
  assert.deepEqual(await pieceFor('ca', get), { names: {}, more: true });
  asked.length = 0;
  const p = await pieceFor('main street', get);
  assert.ok(p.names['Main St'] && !p.more);
  assert.deepEqual(asked, ['mai', 'main_s']);
  assert.equal((await pieceFor('main', get)).more, true);
});
test('half an address finds streets in other states, the closest first', async () => {
  assert.deepEqual(await titles('3003 caminit', '01001'), ['3003 Caminito Arenoso 00777, Far County, AL']);
  assert.deepEqual(await titles('5000 caminit'), []);
  assert.deepEqual(
    (await titles('12 main st', '02003')).map((t) => t.slice(-2)),
    ['AL', 'GA', 'GA'],
  );
  assert.match((await titles('12 main st', '01005'))[1], /Main County, GA/, 'then the same state');
  assert.match((await titles('12 main st'))[0], /Main County/, 'else where most zip codes are');
  assert.equal(await suggest('main st', us, get), null);
  assert.equal((await suggest('12 main st', us, get)).rows[0].ask, '12 Main St, 00501');
});
test('a town, county or state after the street narrows it, with or without a comma', async () => {
  for (const q of ['12 main st big city', '12 Main St, Big Ci', '12 main st, al', '12 main st far county'])
    assert.deepEqual(await titles(q), ['12 Main St 00777, Far County, AL'], q);
  assert.deepEqual(await titles('3003 caminito big city'), ['3003 Caminito Arenoso 00777, Far County, AL']);
  assert.deepEqual(await titles('12 main st nowhere'), []);
});
test('the block that holds a number, and how far along', () => {
  const list = [['Cmt Arenoso', '00777', [3001, 98, 1, 0, 0, 0, 100, 3000, 98, 0, 0, 0, 0, 100]]];
  assert.deepEqual(blockOf(list, 3050, 'Caminito Arenoso', '00777'), {
    low: 3000,
    high: 3098,
    share: 50 / 98,
    right: false,
  });
  assert.equal(blockOf(list, 3003, 'Caminito Arenoso', '00777').right, true);
  assert.equal(blockOf(list, 9, 'Caminito Arenoso', '00777'), null);
  assert.equal(blockOf(list, 3003, 'Caminito Arenoso', '00501'), null);
});
test('a street without that number is offered as the street, and one with a similar name is not', async () => {
  const list = {
      oak: {
        'Oak Trace': [['01001', '00501', 0, 0]],
        'Oak Trail NE': [['01001', '00502', 1, 99]],
        'Oak Trace Ct': [['01001', '00502', 1, 99]],
      },
    },
    ask = (q) => suggest(q, us, async (s) => list[s] || {}).then((r) => r.rows);
  const [street, longer, ...none] = await ask('12 Oak Trace');
  assert.equal(street.title, 'Oak Trace');
  assert.ok(street.without);
  assert.equal(street.href, '?town=01001&near=30,-90&on=Oak%20Trace');
  assert.equal(longer.title, '12 Oak Trace Ct');
  assert.deepEqual(none, []);
  assert.deepEqual(
    (await ask('12 Oak Trail')).map((r) => r.title),
    ['12 Oak Trail NE'],
  );
  assert.deepEqual(await ask('12 Oak Trap'), []);
  const at = ['01001', 30, -90],
    find = (zip, street = 'oak trace') => streetOf({ street, zip, at }, us, async (s) => list[s] || {});
  assert.equal((await find('00501')).title, 'Oak Trace');
  assert.ok(await find('00502'), 'its zip was only read off the map');
  assert.equal(await find('00501', 'oak trail'), null, 'the Census knows the zip');
  assert.equal(await find('99999'), null);
});
