import './fake-canvas.mjs';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGES,
  active,
  choose,
  colourOf,
  ageOf,
  forgetNewest,
  cityRecord,
  newestInCity,
  offered,
  passes,
  records,
  version,
} from '../../web/src/filter.ts';
import { merge, FALLBACK, setConfig, tidy } from '../../web/src/config.ts';
import { howFresh, legend, tally } from '../../web/src/filterpanel.ts';
import { lightWith, soldFloors, soldNear, recolour, lit } from '../../web/src/sold.ts';
import { lamps, lightFlats } from '../../web/src/flat-mesh.ts';
import { soldHomes } from '../../web/src/sold-homes.ts';
import { tiles } from '../../web/src/world.ts';
mock.method(performance, 'now', () => 0); // squares get their colours for at most 2 ms at a time, and a busy computer would stop too early
const since = { newest: '2025-09' },
  sale = (month, price = 500, home = 0) => ({ of: 'sold', since, month, price, home }),
  set = (filter) => setConfig({ filter }),
  square = (x, y, s) => [
    [x, y],
    [x + s, y],
    [x + s, y + s],
    [x, y + s],
  ];
lightWith(lamps);
test('age counts back from the newest record, and each age has its colour', () => {
  forgetNewest();
  const first = cityRecord(500, '2025-06');
  assert.equal(first.since.newest, '2025-06');
  for (const m of ['2025-09-30', '2025-01']) cityRecord(500, m);
  assert.equal(newestInCity(), '2025-09');
  assert.equal(first.since.newest, '2025-09', 'of those that came before, too');
  assert.equal(ageOf('2025-07', '2025-09'), 2);
  assert.deepEqual(
    ['2025-09', '2025-07', '2025-04', '2024-10', '2023-10'].map((m) => colourOf(m, '2025-09')),
    AGES.map((a) => a[1]),
  );
  assert.equal(colourOf('2026-07', '2026-07'), AGES[0][1]);
});
test('filters work together, and an unknown price or kind does not pass a filter on it', () => {
  const all = [sale('2025-09', 300), sale('2025-08', 900, 1), sale('2024-01', 900), sale('2025-09', null, 1)],
    left = () => all.filter((r) => passes(r)).length;
  set({});
  assert.equal(left(), 4);
  set({ within: 3 });
  assert.equal(left(), 3);
  set({ within: 1 });
  assert.equal(left(), 2);
  set({ price: [500, null] });
  assert.equal(left(), 2);
  set({ price: [null, 500] });
  assert.equal(left(), 1);
  set({ within: 3, price: [500, null], home: 1 });
  assert.equal(left(), 1);
  set({ home: 1 });
  assert.equal(
    passes({ of: 'sold', since, month: '2025-09', price: 5 }),
    true,
    'a source that never says the kind is not filtered by it',
  );
  assert.equal(passes({ of: 'rent' }), true, 'nor is another kind of record');
  set({});
});
test('only filters that can do something here are offered', () => {
  assert.deepEqual(offered([]), []);
  assert.deepEqual(
    offered([sale('2025-09', 300), sale('2025-09', 400)]).map((f) => f.id),
    ['price'],
  );
  const ny = [
    { of: 'sold', since, month: '2025-09', price: 1 },
    { of: 'sold', since, month: '2025-01', price: 2 },
  ];
  assert.deepEqual(
    offered(ny).map((f) => f.id),
    ['within', 'price'],
  );
  assert.deepEqual(
    offered(ny)[0].options.map((o) => o[0]),
    [1, 3, 6],
    '12 months would leave nothing out',
  );
  assert.deepEqual(
    offered([sale('2025-09', 1, 0), sale('2025-01', 2, 2)])
      .find((f) => f.id === 'home')
      .options.map((o) => o[1]),
    ['House', '2 to 4 homes'],
  );
});
test('choices are kept tidy', () => {
  assert.deepEqual(tidy({ within: 3, price: [null, 900], x: 'a', Bad: 1, list: [1], nan: NaN }), {
    within: 3,
    price: [null, 900],
  });
  assert.deepEqual(merge(FALLBACK, { filter: null }).filter, {});
  assert.deepEqual(merge(FALLBACK, { filter: [1] }).filter, {});
  assert.deepEqual(choose({ within: 3 }, 'within', null), {});
  assert.deepEqual(choose({}, 'price', [null, null]), {});
  assert.equal(active({ within: 3, price: [null, null], home: 0, gone: 4 }).length, 2);
});
test('one deal written down for many homes has no price of its own', () => {
  const l = [1, 2, 3].map(() => [5, 5, 8000, '2025-09', 1, '1 Main St']),
    r = records([...l, [9, 9, 8000, '2025-09', 0, '2 Main St']], '2025-09');
  assert.deepEqual(
    r.map((x) => x.price),
    [null, null, null, 8000],
  );
  assert.equal(records(l, '2025-09')[0], r[0], 'the same record every time');
});
test('the legend names real months, as far back as the records go', () => {
  assert.deepEqual(
    legend([sale('2025-09'), sale('2023-10')], '2025-09').map((l) => l[1]),
    ['Sep 2025', 'Jul 2025 to Aug 2025', 'Apr 2025 to Jun 2025', 'Oct 2024 to Mar 2025', 'Oct 2023 to Sep 2024'],
  );
  assert.deepEqual(
    legend([sale('2025-09'), sale('2025-08')], '2025-09').map((l) => l[1]),
    ['Sep 2025', 'Aug 2025'],
  );
  assert.deepEqual(legend([], ''), []);
  assert.equal(tally(1200, 3154, 'here'), '1,200 of 3,154 sales here');
});
test('the panel says when the newest record is old, because "sold within" counts back from it', () => {
  assert.equal(
    howFresh('2026-11', '2027-01'),
    'Newest record: Nov 2026. \u201cSold within\u201d counts back from that month.',
  );
  assert.match(howFresh('2026-06', '2027-01'), /^Newest record: Jun 2026, 7 months ago\. This place publishes late\./);
  assert.match(
    howFresh('2025-01', '2027-01'),
    /Jan 2025, 2 years ago\..* counts back from Jan 2025, not from today\.$/,
  );
});
const alpha = (m, part) => {
  const { from, count } = lit.get(m).parts[part],
    c = m.geometry.attributes.color;
  return Math.max(...Array.from({ length: count }, (_, i) => c.getW(from + i)));
};
test('lit floors: a choice clears what it leaves out, and the pin counts only the rest', () => {
  forgetNewest();
  set({});
  tiles.clear();
  const t = { i: 0, j: 0, entries: [[600, 0]] };
  soldFloors(
    t,
    {
      b: [[600, 0]],
      s: [
        [
          0,
          20,
          [
            ['15A', 15, 1500, '2026-07'],
            ['4C', 4, 800, '2026-01'],
          ],
        ],
      ],
    },
    [square(100, 100, 20)],
    () => 5,
  );
  const m = lightFlats(t);
  tiles.set('0_0', t);
  const me = { x: 110, y: 180, h: 5, z: 0 };
  assert.deepEqual([alpha(m, 0), alpha(m, 1)], [1, 1]);
  assert.equal(soldNear(me, true)[0].o.more, '2 sold');
  const shape = m.geometry.attributes.position.array;
  set({ within: 3 });
  recolour();
  assert.deepEqual([alpha(m, 0), alpha(m, 1)], [1, 0]);
  const [pin] = soldNear(me, true);
  assert.equal(pin.o.more, '1 sold');
  assert.equal(pin.o.price, '$1.5M');
  assert.equal(pin.o.colour, AGES[0][1]);
  set({ price: [null, 500] });
  recolour();
  assert.equal(soldNear(me, true).length, 0);
  assert.equal(m.geometry.attributes.position.array, shape, 'the shapes are never made again');
  set({});
  recolour();
  assert.deepEqual([alpha(m, 0), alpha(m, 1)], [1, 1]);
});
test('glows: the newest sale that is left gives the colour and the pin', () => {
  forgetNewest();
  tiles.clear();
  const t = { i: 0, j: 0 },
    m = soldHomes(
      t,
      [
        {
          newest: '2025-09',
          sales: [
            [105, 95, 300, '2025-09', 1, '1 A'],
            [105, 95, 900, '2024-01', 1, '1 B'],
          ],
        },
      ],
      [[80, 0]],
      [square(100, 100, 30)],
      () => 5,
    );
  tiles.set('0_0', t);
  const me = { x: 105, y: 60, h: 5, z: 0 };
  assert.equal(soldNear(me, true)[0].o.price, '$300K');
  const v = version();
  set({ price: [500, null] });
  assert.notEqual(version(), v);
  recolour();
  const [pin] = soldNear(me, true);
  assert.equal(pin.o.price, '$900K');
  assert.equal(pin.o.colour, AGES[4][1]);
  assert.ok(alpha(m, 0) > 0);
  set({ home: 0 });
  recolour();
  assert.equal(alpha(m, 0), 0);
  assert.equal(soldNear(me, true).length, 0);
  set({});
  tiles.clear();
});
test('in one square of two counties, each home counts from the newest month of its own county', () => {
  tiles.clear();
  set({});
  const t = { i: 0, j: 0 },
    at = (x, month) => [x, 95, 300, month, 0, '1 Made Up Street'],
    m = soldHomes(
      t,
      [
        { newest: '2026-11-30', sales: [at(155, '2026-11'), at(185, '2025-01')] },
        { newest: '2025-01-23', sales: [at(215, '2025-01'), at(245, '2023-06')] },
      ],
      [1, 2, 3, 4].map(() => [80, 1]),
      [150, 180, 210, 240].map((x) => square(x, 100, 15)),
      () => 5,
    ),
    lights = () => [0, 1, 2, 3].map((n) => alpha(m, n) > 0),
    colours = () =>
      soldNear({ x: 202, y: -20, h: 5, z: 0 }, true)
        .sort((a, b) => a.o.d.x - b.o.d.x)
        .map((p) => p.o.colour);
  tiles.set('0_0', t);
  const [fresh, old] = [AGES[0][1], AGES[4][1]];
  assert.deepEqual(colours(), [fresh, old, fresh, old]);
  for (const within of [1, 12]) {
    set({ within });
    recolour();
    assert.deepEqual(lights(), [true, false, true, false], `sold within ${within}`);
    assert.deepEqual(colours(), [fresh, fresh]);
  }
  set({});
  tiles.clear();
});
test('the sales of New York and of a county beside it do not change what the other counts from', () => {
  forgetNewest();
  const city = cityRecord(900, '2026-11'),
    [county, older] = records(
      [
        [1, 1, 400, '2025-01', 0, '1 Made Up Street'],
        [9, 9, 400, '2023-06', 0, '2 Made Up Street'],
      ],
      '2025-01-23',
    );
  set({ within: 12 });
  assert.deepEqual(
    [city, county, older].map((r) => passes(r)),
    [true, true, false],
  );
  cityRecord(900, '2026-12');
  assert.deepEqual(
    [city, county, older].map((r) => passes(r)),
    [true, true, false],
  );
  assert.equal(county.since.newest, '2025-01');
  set({});
});
