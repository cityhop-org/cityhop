import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { nameKey, namesFor, places, streets, states, everywhere, blend } from '../../web/src/names.ts';
import { closest, wishedStreet } from '../../web/src/cities.ts';
import worker from '../../worker/index.ts';
const us = {
  names: 'n',
  streets: 's',
  zips: {
    80202: ['08031', 39.75, -105],
    11201: ['36047', 40.69, -73.99],
    10001: ['36061', 40.75, -73.99],
    30303: ['13121', 33.75, -84.39],
    67560: ['20135', 38.45, -99.9],
  },
  towns: [['Denver', 'CO', '08031', 39.7, -105]],
  counties: {
    '08031': 'Denver County, CO',
    36047: 'Kings County, NY',
    36061: 'New York County, NY',
    13121: 'Fulton County, GA',
    20135: 'Ness County, KS',
  },
  states: { TX: ['Texas', '48201', 29.76, -95.37] },
};
const LIST = {
    coo: { 'Coors Field': [['08031', 10, 20, 1.5, 4, 9]], 'Coors Deli': [['20135', 1, 2, 0]] },
    bro: { '': 5, Brooklyn: [['36047', 5, 6, 0, 1, 22]] },
    brook: {
      Brooklyn: [
        ['36047', 5, 6, 0, 1, 22],
        ['20135', 7, 8, 0],
      ],
      'Brooklyn Diner': [['36061', 3, 4, 0]],
    },
    bro__: {},
    sta: {
      Starbucks: [
        ['08031', 1, 1, 0],
        ['13121', 1, 1, 0],
        ['20135', 1, 1, 0],
        ['36061', 1, 1, 0],
      ],
    },
  },
  ROADS = { pea: { 'Peachtree St NE': [['13121', '30303', 1, 1900]], 'Peachtree Ct': [['08031', '80202', 1, 9]] } };
const get = (s) => Promise.resolve(LIST[s] || {}),
  road = (s) => Promise.resolve(ROADS[s] || {}),
  both = (f) => ({ names: () => f, streets: () => f });
test('names are spelled the same way in the list and in the box', () =>
  assert.deepEqual(['The Alamo', 'Peña Blvd', "Trader Joe's", 'St. Louis'].map(nameKey), [
    'alamo',
    'pena boulevard',
    'trader joes',
    'street louis',
  ]));
test('a few letters already find the best known, more letters the rest', async () => {
  assert.deepEqual(Object.keys(await namesFor('bro', get)), ['Brooklyn']);
  assert.deepEqual(Object.keys(await namesFor('brooklyn', get)), ['Brooklyn', 'Brooklyn Diner']);
  assert.deepEqual(await namesFor('br', get), {});
});
test('a place opens on its street, also with the town typed after it', async () => {
  const [p] = await places('coors field', us, get, '20135');
  assert.equal(p.href, '?town=08031&at=10%2C20%2C1.5');
  assert.equal(p.sub, 'Stadium in Denver County, CO');
  assert.equal((await places('coors field denver', us, get))[0].title, 'Coors Field');
  assert.equal((await places('coors field, GA', us, get)).length, 0);
});
test('Manhattan opens the map that has more in it', async () => {
  const l = await places('brooklyn diner', us, get, '20135');
  assert.match(l[0].href, /^\?at=/);
});
test('a chain goes by distance', async () =>
  assert.equal((await places('starbucks', us, get, '20135'))[0].county, '20135'));
test('a street without a number, in the county that has it', async () => {
  const [s] = await streets('peachtree street', us, road, '20135');
  assert.equal(s.title, 'Peachtree Street Northeast');
  assert.equal(s.href, '?town=13121&near=33.75,-84.39&on=Peachtree%20Street%20Northeast');
  assert.equal((await streets('peachtree street', us, road, '13121')).length, 0, 'this county has its own list');
});
test('a state arrives in its largest city', () => {
  assert.equal(states('texas', us)[0].href, '?town=48201&near=29.76,-95.37');
  assert.equal(states('tex', us).length, 0);
});
test('one list that cannot be had leaves the others', async () => {
  const r = await everywhere('coors field', us, {
    names: () => get,
    streets: () => () => Promise.reject(Error('offline')),
  });
  assert.equal(r.places.length, 2 - 1);
  assert.deepEqual(r.streets, []);
});
test('the famous one before a shop with its name, else this county first', async () => {
  const own = [
      { title: 'Brooklyn', sub: 'Place' },
      { title: 'Brooklyn Diner', sub: 'Place' },
    ],
    found = await everywhere('brooklyn', us, { names: () => get, streets: () => road }, '20135');
  assert.deepEqual(
    blend('brooklyn', own, [], found)
      .slice(0, 3)
      .map((r) => [r.title, r.sub]),
    [
      ['Brooklyn', 'Neighbourhood in Kings County, NY'],
      ['Brooklyn', 'Place'],
      ['Brooklyn Diner', 'Place'],
    ],
  );
  assert.equal(
    blend('coors', [{ title: 'Coors Deli', sub: 'Place' }], [], await everywhere('coors', us, both(get)))[0].sub,
    'Place',
  );
  assert.deepEqual(blend('x', [], [], null), []);
});
test('the street they asked for, not the closest one', () => {
  const l = { 'Peachtree Street Northeast': [900, 0, 1], 'Oak Lane': [1, 0, 2] };
  assert.equal(wishedStreet('?near=1,2&on=Peachtree%20St%20NE'), 'Peachtree St NE');
  assert.deepEqual(
    closest(l, [0, 0], () => true, 'Peachtree St NE'),
    [900, 0, 1],
  );
  assert.deepEqual(
    closest(l, [0, 0], () => true, 'Elm'),
    [1, 0, 2],
  );
});
test('the list of places can be asked for, and nothing beside it', async () => {
  const env = { MAPS: { get: async () => ({ body: 'x' }) } },
    code = async (p) => (await worker.fetch(new Request('https://x.test/us/' + p), env)).status;
  assert.equal(await code('names/0123456789/dis.json.gz'), 200);
  for (const p of ['names/0123456789/', 'names/x/dis.json.gz', 'names/0123456789/di.json.gz'])
    assert.equal(await code(p), 404);
});
test('a large city before a neighbourhood with its name', () => {
  const town = (t) => ({ title: t, sub: 'Town', href: '?' }),
    f = {
      places: [{ title: 'Austin', sub: 'Neighbourhood in Cook County, IL', whole: true, fame: 10 }],
      big: ['Austin, TX'],
    };
  assert.deepEqual(
    blend('austin', [], [town('Austin, TX'), town('Austin, MN')], f).map((r) => r.title),
    ['Austin, TX', 'Austin', 'Austin, MN'],
  );
});

test('quotes and emoji in a question do not matter', () =>
  assert.deepEqual(
    ['"Coors Field"', '\u201cCoors Field\u201d', 'Coors Field \u{1F3DF}\uFE0F'].map(nameKey),
    Array(3).fill('coors field'),
  ));
test('a list that could not be had is told apart from one with nothing in it', async () => {
  const bad = await everywhere(
      'coors field',
      us,
      both(() => Promise.reject(Error('503'))),
      '20135',
    ),
    good = await everywhere(
      'coors field',
      us,
      both(async () => ({})),
      '20135',
    );
  assert.equal(bad.failed, true);
  assert.equal(good.failed, false);
});
test('places here are a ride, but the county map of Manhattan counts from another point, so there they stay a link', async () => {
  const { own } = await import('../../web/src/searchbox.ts'),
    two = () => [
      { county: '36061', point: [1, 2, 3], href: 'a' },
      { county: '08031', point: [4, 5, 6], href: 'b' },
    ];
  const ny = two();
  own(ny, '36061', '');
  assert.deepEqual(ny, [
    { county: '36061', point: [1, 2, 3], here: true },
    { county: '08031', href: 'b' },
  ]);
  const county = two();
  own(county, '36061', '36061');
  assert.deepEqual(county, [
    { county: '36061', href: 'a', here: true },
    { county: '08031', href: 'b' },
  ]);
});
