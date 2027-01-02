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
  learn,
  newestSale,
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
const sale = (month, price = 500, home = 0) => ({ of: 'sold', month, price, home }),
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
  learn('2025-06');
  learn('2025-09-30');
  learn('2025-01');
  assert.equal(newestSale(), '2025-09');
  assert.equal(ageOf('2025-07'), 2);
  assert.deepEqual(
    ['2025-09', '2025-07', '2025-04', '2024-10', '2023-10'].map((m) => colourOf(m)),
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
    passes({ of: 'sold', month: '2025-09', price: 5 }),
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
    { of: 'sold', month: '2025-09', price: 1 },
    { of: 'sold', month: '2025-01', price: 2 },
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
    r = records([...l, [9, 9, 8000, '2025-09', 0, '2 Main St']]);
  assert.deepEqual(
    r.map((x) => x.price),
    [null, null, null, 8000],
  );
  assert.equal(records(l)[0], r[0], 'the same record every time');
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
      {
        newest: '2025-09',
        sales: [
          [105, 95, 300, '2025-09', 1, '1 A'],
          [105, 95, 900, '2024-01', 1, '1 B'],
        ],
      },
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
