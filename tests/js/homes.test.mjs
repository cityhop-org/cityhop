import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { tiles } from '../../web/src/world.ts';
import { soldHomes, recheck, forget } from '../../web/src/sold-homes.ts';
import { lightWith, soldFloors, soldNear } from '../../web/src/sold.ts';
import { lamps } from '../../web/src/flat-mesh.ts';
import { buildings, facts, hit, homeAt, homeOf, nearest, whatIs } from '../../web/src/homes.ts';
import { numberAt, sides } from '../../web/src/addresses.ts';
import { homeLinks } from '../../web/src/links.ts';

lightWith(lamps);
const square = (x, y, s = 10) => [
  [x, y],
  [x + s, y],
  [x + s, y + s],
  [x, y + s],
];
// Flat ground at 5 m. Each building is [kind, outline, height in m, type].
function town(list, { v = [], sales, flats } = {}) {
  const b = list.map(([k, shape, h = 8, type]) => [h * 10, k, 0, k === 2 ? shape : [], type]),
    outlines = list.map(([k, P]) => (k === 2 ? null : P)),
    t = { i: 0, j: 0, H: new Float32Array(1089).fill(5), entries: b, taxed: v, outlines };
  if (sales) soldHomes(t, [{ sales, newest: '2025-09' }], b, outlines, () => 5);
  if (flats) soldFloors(t, { b, s: flats }, outlines, () => 5);
  tiles.clear();
  tiles.set('0_0', t);
  return buildings(t);
}
const look = (from, to) => {
  const d = to.map((v, i) => v - from[i]),
    l = Math.hypot(...d);
  return [from, d.map((v) => v / l)];
};
const everything = (f) => JSON.stringify(f);

test('a click finds the building in front, from the street and from above', () => {
  const [a, b] = town([
    [1, square(100, 100)],
    [1, square(100, 130)],
  ]);
  assert.equal(hit(...look([105, 60, 7], [105, 100, 8])), a);
  assert.equal(hit(...look([105, 60, 60], [105, 135, 13])), b, 'over the first roof');
  assert.equal(hit(...look([105, 60, 7], [105, 20, 7])), null);
  assert.equal(hit(...look([105, 60, 30], [105, 80, 5])), null);
  assert.equal(
    hit(...look([105, 60, 7], [105, 100, 8]), (x, y) => (y > 70 && y < 80 ? 20 : 5)),
    null,
    'a hill in between',
  );
});
test('an office in front blocks the home behind it, and is never called a home', () => {
  const [office] = town([
    [0, square(100, 100), 30],
    [1, square(100, 130)],
  ]);
  assert.equal(hit(...look([105, 60, 7], [105, 135, 8])), office);
  const w = whatIs(office);
  assert.equal(w.home, null);
  assert.match(w.why, /does not say/);
  assert.equal(w.guess, true);
  assert.deepEqual(
    town([
      [3, square(0, 0)],
      [4, square(20, 0), 8, 'church'],
      [1, square(40, 0, 4)],
    ]).map((q) => whatIs(q).home),
    [false, false, false],
    'shop, church and shed',
  );
});
test('a sale in the street in front does not turn an office into a home', () => {
  const sale = (y) => [[105, y, 300, '2025-05', 1, '1 Main St']];
  assert.equal(whatIs(town([[0, square(100, 100)]], { sales: sale(90) })[0]).home, null);
  const w = whatIs(town([[0, square(100, 100)]], { sales: sale(105) })[0]);
  assert.equal(w.home, true);
  assert.equal(w.word, 'Condo building');
});
test('guessed kinds are marked', () => {
  const q = town([
    [1, square(100, 100)],
    [4, square(130, 100, 20), 12, 'flats'],
    [2, [2000, 1000, 300, 100, 0, 1]],
  ]);
  assert.deepEqual(
    q.map((b) => whatIs(b).word),
    ['House', 'Apartment building', ...Array(4).fill('Townhouse')],
  );
  assert.ok(q.every((b) => whatIs(b).guess && whatIs(b).source === 'OpenStreetMap'));
  assert.equal(homeAt(186, 100).home !== homeAt(213, 100).home, true, 'a row is one home at a time');
});
test('the card gives the last sale, its source, and says when the match is not certain', () => {
  const [q] = town([[1, square(100, 100)]], { sales: [[105, 90, 640, '2025-03', 0, '1 Main St']] }),
    f = facts(q, {
      sold: { source: 'State records', url: 'https://example.org' },
      zip: '06830',
      prices: { month: '2026-11', zips: { '06830': { value: 699246, rent: 2100 } } },
    });
  assert.equal(f.title, '1 Main St');
  assert.equal(f.match, true);
  assert.match(f.note, /next door/);
  assert.deepEqual(
    f.rows.map((r) => [r.label, r.value, r.source, r.guess]),
    [['Last sale', '$640K, Mar 2025', 'State records', 'best match']],
  );
  assert.deepEqual(f.typical, {
    title: 'Typical in zip 06830',
    value: '$699K',
    rent: '$2,100/mo',
    source: 'Zillow Research, 2026-11',
  });
  const sure = facts(town([[1, square(100, 100)]], { sales: [[105, 105, 640, '2025-03', 0, '1 Main St']] })[0]);
  assert.equal(sure.match, false);
  assert.equal(sure.note, '');
  assert.equal(homeOf(tiles.get('0_0').homes[0].P).sales.length, 1, 'its price pin opens the same home');
});
test('a tax record gives address and tax value; year and bedrooms only when they are there', () => {
  const rec = (year, beds) => [[105, 105, 410, year, beds, 1, '7 Oak Ln']],
    labels = (f) => f.rows.map((r) => r.label);
  const f = facts(town([[0, square(100, 100)]], { v: rec(0, 0) })[0]);
  assert.equal(f.address, '7 Oak Ln');
  assert.equal(f.what.home, true);
  assert.deepEqual(labels(f), ['Tax value']);
  assert.match(f.rows[0].more, /Not an asking price/);
  assert.doesNotMatch(everything(f), /[Bb]edroom|[Yy]ear/);
  assert.deepEqual(labels(facts(town([[1, square(100, 100)]], { v: rec(1987, 3) })[0])), [
    'Tax value',
    'Bedrooms',
    'Year built',
  ]);
});
test('New York flats: the newest sale and how many', () => {
  const [q] = town([[0, square(100, 100, 20), 60]], {
      flats: [
        [
          0,
          20,
          [
            ['15A', 15, 1500, '2026-07'],
            ['12', 0, 800, '2026-02'],
          ],
        ],
      ],
    }),
    f = facts(q);
  assert.equal(f.what.home, true);
  assert.equal(f.rows[0].value, '$1.5M, Jul 2026');
  assert.match(f.rows[0].more, /Unit 15A. 2 sold here/);
  assert.match(f.rows[0].source, /NYC Open Data/);
});
test('with nothing known nothing is made up', () => {
  const f = facts(town([[1, square(100, 100)]])[0]);
  assert.equal(f.address, '');
  assert.equal(f.title, '');
  assert.deepEqual(f.rows, []);
  assert.equal(f.typical, null);
  assert.deepEqual(f.links, []);
});
test('an estimated address is marked and searched loosely', () => {
  const [q] = town([[1, square(100, 100)]]),
    f = facts(q, { number: '24 Oak Ln', zip: '06830' });
  assert.equal(f.title, 'About 24 Oak Ln');
  assert.equal(f.guess, true);
  assert.match(f.note, /Estimated/);
  assert.equal(f.source, 'US Census');
  assert.deepEqual(
    f.links.map((l) => l[0]),
    ['Zillow', 'Redfin', 'Search nearby address'],
  );
  assert.ok(!f.links[2][1].includes('%22'));
});
test('the number is read from the right side of the street', () => {
  const s = [['Oak Ln', '06830', [101, 98, 0, 0, 0, 0, 200, 100, 98, 1, 0, 0, 0, 200]]];
  assert.equal(numberAt(s, 20, 100), '150 Oak Ln');
  assert.equal(numberAt(s, -20, 0), '101 Oak Ln');
  assert.equal(numberAt(s, 300, 100), '');
  assert.equal(numberAt([['Cmt Uno', ...s[0].slice(1)]], 20, 100), '150 Caminito Uno');
});
test('the nearest home, ahead first, then the next one; a spot finds its home', () => {
  const [behind, ahead, far] = town([
      [1, square(100, 80)],
      [1, square(100, 130)],
      [1, square(100, 160)],
      [0, square(100, 115)],
    ]),
    me = { x: 105, y: 100, a: 0 };
  assert.equal(nearest(me), ahead);
  assert.equal(nearest(me, new Set([ahead.id])), behind);
  assert.equal(nearest(me, new Set([ahead.id, behind.id])), far);
  assert.equal(nearest(me, new Set([ahead.id, behind.id, far.id])), null);
  assert.equal(nearest({ x: 105, y: 900, a: 0 }), far, 'and far away when nothing is close');
  assert.equal(homeAt(105, 85), behind);
  assert.equal(homeAt(105, 152), far);
  assert.equal(homeAt(400, 400), null);
});
test('links go to listing sites over https, by address when there is one', () => {
  const l = homeLinks('1 Main St #2', '06830');
  assert.equal(l[0][1], 'https://www.zillow.com/homes/1-Main-St-2-06830_rb/');
  assert.ok(l.every(([, u]) => u.startsWith('https://')));
  assert.equal(homeLinks('', '06830').length, 2);
});
test.after(() => tiles.clear());
// A street along y = 90: even numbers on the north side (left, going east), odd ones on the south side.
const OTIS = [['Otis St', '06114', [2, 98, 0, 0, 90, 200, 90, 1, 98, 1, 0, 90, 200, 90]]];
test('a sale in the roadway goes to the side with its house number, for glow, pin and card alike', async () => {
  const sold = (address, x = 105) => [[x, 89, 350, '2025-05', 0, address]],
    homes = [
      [1, square(100, 94)],
      [1, square(100, 77)],
    ],
    parent = { add() {}, parent: {} };
  try {
    for (const [address, right] of [
      ['51 Otis St', 1],
      ['52 Otis St', 0],
    ]) {
      forget();
      town(homes, { sales: sold(address) });
      const t = tiles.get('0_0');
      t.g = parent;
      await recheck(tiles, async () => OTIS);
      const list = buildings(t);
      assert.ok(list[right].sales, address);
      assert.ok(!list[1 - right].sales);
      assert.equal(t.homes.length, 1);
      assert.equal(t.homes[0].P, list[right].P);
      assert.equal(t.soldMesh.geometry.attributes.position.getZ(0) < -90, right === 0, 'the glow moved too');
    }
    town(homes, { sales: sold('51 Otis St') });
    assert.ok(buildings(tiles.get('0_0'))[1].sales, 'squares built later know at once');
    forget();
    town(homes, { sales: sold('51 Otis St') });
    tiles.get('0_0').g = parent;
    await recheck(tiles, async () => []);
    assert.equal(tiles.get('0_0').homes.length, 1, 'without numbers nothing changes');
  } finally {
    forget();
  }
});
test('the numbers tell a side only when they can', () => {
  const side = sides(OTIS);
  assert.equal(side('51 Otis St', 100, 90)(100, 80), true);
  assert.equal(side('51 Otis St', 100, 90)(100, 99), false);
  assert.equal(side('52 Otis Street', 100, 90)(100, 99), true);
  assert.equal(side('Otis Street 0010', 100, 90), null);
  assert.equal(side('5 Elm St', 100, 90), null);
  assert.equal(side('51 Otis St', 100, 900), null);
  assert.equal(
    sides([['Otis St', '', [1, 98, 0, 0, 90, 200, 90, 1, 98, 1, 0, 90, 200, 90]]])('51 Otis St', 100, 90),
    null,
    'odd on both sides',
  );
});
test('a sale from across the street does not name this home', () => {
  const f = facts(town([[1, square(100, 94)]], { sales: [[105, 89, 350, '2025-05', 0, '51 Otis St']] })[0], {
    number: '52 Otis St',
    zip: '06114',
  });
  assert.equal(f.title, 'About 52 Otis St');
  assert.equal(f.guess, true);
  assert.ok(f.links.every(([, u]) => !/51/.test(u)));
  assert.equal(f.rows[0].label, 'A sale close by');
  assert.match(f.rows[0].more, /51 Otis St.*next door or across the street/);
  assert.equal(f.rows[0].deal, undefined, 'so its price is not given as the price of this home');
});
test('one price on many flats is not the price of one', () => {
  const flats = (n, more = []) => {
      const s = [...Array(n)].map((_, i) => ['PH' + i, i + 1, 55700, '2026-07']);
      return town([[0, square(100, 100, 20), 60]], { flats: [[0, 20, [...s, ...more]]] })[0];
    },
    row = (q) => facts(q).rows[0];
  const many = row(flats(55));
  assert.equal(many.value, 'Jul 2026, price not clear');
  assert.match(many.more, /same \$55.7M for 55 homes.*may be/);
  assert.doesNotMatch(many.more, /Unit/);
  const two = row(flats(2));
  assert.equal(two.value, '$55.7M, Jul 2026');
  assert.match(two.more, /may be one price for both/);
  assert.equal(row(flats(1)).more, 'Unit PH0');
  flats(3, [['2A', 2, 900, '2026-01']]);
  const pin = (z) => soldNear({ x: 110, y: 180, h: 5, z }, true).map((f) => f.o.price);
  assert.deepEqual(pin(0), ['$900K']);
  assert.ok(!pin(20).some((p) => p.includes('55.7')));
  flats(3);
  assert.deepEqual(pin(0), ['Sold']);
});
test('from the street a far building is not meant, from the air it is', () => {
  const [q] = town([[1, square(100, 460)]]),
    ground = () => 5;
  assert.equal(hit(...look([105, 60, 8], [105, 465, 9]), ground), null);
  assert.equal(hit(...look([105, 60, 60], [105, 465, 9]), ground), q);
});
test('the address someone searched for wins over an estimate, and a record wins over both', () => {
  const [q] = town([[1, square(100, 100)]]),
    f = facts(q, { number: '24 Side St', asked: '3 Oak Ln', zip: '06830' });
  assert.equal(f.title, 'About 3 Oak Ln');
  assert.equal(f.guess, true);
  assert.match(f.note, /you searched/);
  assert.equal(
    facts(town([[1, square(100, 100)]], { sales: [[105, 105, 640, '2025-03', 0, '1 Main St']] })[0], {
      asked: '3 Oak Ln',
    }).title,
    '1 Main St',
  );
});
test('the year a city gives a building is on the card, with its source', () => {
  town([
    [0, square(100, 100)],
    [0, square(200, 100)],
  ]);
  const t = tiles.get('0_0');
  t.years = [1931, 0];
  t.picks = null;
  const [a, b] = buildings(t),
    year = (q) => facts(q).rows.find((r) => r.label === 'Year built');
  assert.equal(year(a).value, '1931');
  assert.match(year(a).source, /NYC Open Data/);
  assert.equal(year(b), undefined);
});
