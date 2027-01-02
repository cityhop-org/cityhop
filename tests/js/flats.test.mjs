// Which piece of wall a flat that sold lights up: what its name says, and the rules for where a line stands. All buildings are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { tiles } from '../../web/src/world.ts';
import { named, sideOf } from '../../web/src/flat-rules.ts';
import { baysOf, loops } from '../../web/src/flat-walls.ts';
import { plan } from '../../web/src/buildings/block.ts';
import { plans } from '../../web/src/tile-shape.ts';
import { inside } from '../../web/src/buildings/footprint.ts';
import { whereabouts } from '../../web/src/flat-card.ts';
import { lightWith, soldFloors, soldNear } from '../../web/src/sold.ts';
import { lamps, lightFlats, sheet } from '../../web/src/flat-mesh.ts';
import { buildings, facts, hit } from '../../web/src/homes.ts';
import { words } from '../../web/src/home-words.ts';

lightWith(lamps);
const block = (x, y, w, d = w) => [
  [x, y],
  [x + w, y],
  [x + w, y + d],
  [x, y + d],
];
const round = (x, y, r, n) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return [x + r * Math.cos(a), y + r * Math.sin(a)];
  });
// The first building is the one with sales; the others stand around it. Each is [outline, height in m, type].
function town(sales, [own, ...others], { floors = 20, roads = [] } = {}) {
  const all = [own, ...others],
    b = all.map(([, h = 60, type]) => [h * 10, type ? 4 : 0, 0, [], type]),
    outlines = all.map(([P]) => P),
    t = { i: 0, j: 0, H: new Float32Array(1089).fill(5), entries: b, outlines, roads };
  soldFloors(
    t,
    { b, s: [[0, floors, sales.map(([unit, floor, month = '2026-05'], i) => [unit, floor, 900 + i, month])]] },
    outlines,
    () => 5,
  );
  const mesh = lightFlats(t);
  tiles.clear();
  tiles.set('0_0', t);
  return { t, mesh, pieces: t.sold[0].pieces };
}
const of = (pieces, unit) => pieces.find((p) => p.flats.some((f) => f.unit === unit));
const walls = (p) => p.paths.map((q) => q.points);
const length = (P) => P.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - P[i][0], q[1] - P[i][1]), 0);
// Spots along a piece, 10 cm apart.
const spots = (p) =>
  p.paths.flatMap(({ points }) =>
    points.slice(1).flatMap(([u, v], i) => {
      const [x, y] = points[i],
        n = Math.ceil(Math.hypot(u - x, v - y) * 10);
      return Array.from({ length: n + 1 }, (_, k) => [x + ((u - x) * k) / n, y + ((v - y) * k) / n]);
    }),
  );
const touch = (a, b) => spots(a).some(([x, y]) => spots(b).some(([u, v]) => Math.hypot(x - u, y - v) < 0.15));
const LETTERS = Array.from('ABCDEFGH');

test('what a name says', () => {
  const say = (unit, floor, levels = 20) => {
    const n = named(unit, floor, levels);
    return n && [n.floor, n.storeys, n.lines.join('+'), ...(n.top ? ['top'] : [])].join(' ');
  };
  for (const [unit, floor, want, levels] of [
    ['12C', 12, '12 1 C'],
    ['12-c', 12, '12 1 C'],
    ['#12C', 12, '12 1 C'],
    ['1204', 12, '12 1 4'],
    ['1200', 12, '12 1 '],
    ['8BB', 8, '8 1 BB'],
    // flats made into one
    ['15DE', 15, '15 1 D+E'],
    ['6B/L', 6, '6 1 B+L'],
    ['8A/8B', 0, '8 1 A+B'],
    // two storeys
    ['4/5B', 0, '4 2 B'],
    ['3A4A', 0, '3 2 A'],
    ['1314A', 0, '13 2 A'],
    ['4A/5B', 0, '4 2 '],
    ['10/11', 10, '10 2 '],
    // penthouses
    ['PH', 20, '20 1  top'],
    ['PHB', 20, '20 1 B top'],
    ['PH-2', 20, '20 1 2 top'],
    ['PH12B', 20, '20 1 B top'],
    ['PH12', 20, '20 1  top'],
    // what is not clear
    ['8NS', 8, '8 1 '],
    ['2 FL', 2, '2 1 '],
    ['12C2', 12, '12 1 '],
  ])
    assert.equal(say(unit, floor, levels), want, unit);
  for (const unit of ['4', '4/5', '3/7B', 'C', '', 'RES', '23D', '19/20/21', '21/22A'])
    assert.equal(say(unit, 0), null, unit);
});
test('a flat is a few windows wide, from window to window, on its own floor', () => {
  const { pieces } = town([['12A', 12]], [[block(100, 100, 30)]]),
    [p] = pieces,
    [[a, b]] = walls(p),
    along = a[0] === b[0] ? 1 : 0;
  assert.equal(pieces.length, 1);
  assert.equal(p.kind, 'flat');
  assert.ok(p.low > 5 + 11 * 3 && p.high < 5 + 12 * 3, 'between its floor and its ceiling');
  // 30 m of wall has 8 windows, 3.75 m each. A piece keeps 20 cm from both edges.
  const edges = [a[along], b[along]].sort((x, y) => x - y).map((v, i) => (v - 100 + (i ? 0.2 : -0.2)) / 3.75);
  for (const e of edges) assert.ok(Math.abs(e - Math.round(e)) < 1e-6, `${e} is between two windows`);
  assert.ok(edges[1] - edges[0] >= 2 && edges[1] - edges[0] <= 5);
});
test('a line is in the same place on every floor, and its neighbours never cover it', () => {
  const { pieces } = town(
    LETTERS.flatMap((l) => [
      [`3${l}`, 3],
      [`17${l}`, 17],
    ]),
    [[block(100, 100, 30)]],
  );
  assert.equal(pieces.length, 16);
  for (const l of LETTERS) assert.deepEqual(walls(of(pieces, `3${l}`)), walls(of(pieces, `17${l}`)));
  const floor = LETTERS.map((l) => of(pieces, `3${l}`));
  floor.forEach((a, i) => floor.slice(i + 1).forEach((b) => assert.ok(!touch(a, b), `${a.key} and ${b.key}`)));
});
test('a letter that was not seen before moves nobody', () => {
  const first = [
      ['3A', 3],
      ['5B', 5],
      ['9C', 9],
    ],
    at = (sales) => town(sales, [[block(100, 100, 30)]]).pieces,
    old = at(first);
  for (const more of ['4D', '4H', '4M', '4Z', '4BB']) {
    const now = at([...first, [more, 4]]);
    for (const [unit] of first) {
      const [[a]] = walls(of(old, unit)),
        [[b]] = walls(of(now, unit));
      assert.deepEqual(a, b, `${unit} starts where it did before ${more}`);
      const had = spots(of(old, unit));
      for (const [x, y] of spots(of(now, unit)))
        assert.ok(
          had.some(([u, v]) => Math.hypot(u - x, v - y) < 0.11),
          `${unit} is at most narrower after ${more}`,
        );
    }
  }
  assert.deepEqual(
    at([...first].reverse())
      .map((p) => p.key)
      .sort(),
    old.map((p) => p.key).sort(),
    'in any order',
  );
});
test('many letters make narrower flats, and the card says where the number is from', () => {
  const few = town([['3A', 3]], [[block(100, 100, 30)]]).pieces[0],
    many = town(
      Array.from('ABCDEFGHIJKLMNOP').map((l) => [`3${l}`, 3]),
      [[block(100, 100, 30)]],
    ).pieces[0];
  assert.ok(length(walls(many)[0]) < length(walls(few)[0]));
  assert.match(whereabouts(few).why, /about 10 flats on a floor, a number from the size of the floor/);
  assert.match(whereabouts(many).why, /about 16 flats on a floor, a number from the other flats sold here/);
});
test('a flat never lies on a wall that a neighbour touches, unless the neighbour is low', () => {
  const own = [block(100, 100, 20)],
    sales = Array.from('ABCD').map((l) => [`10${l}`, 10]),
    sides = (others) =>
      town(sales, [own, ...others])
        .pieces.filter((p) => p.kind === 'flat')
        .flatMap(spots);
  const on = (all, x) => all.some((s) => Math.abs(s[0] - x) < 0.01);
  assert.ok(on(sides([]), 120));
  const tight = sides([
    [block(120, 100, 20), 40],
    [block(80, 100, 20), 40],
  ]);
  assert.ok(!tight.some(([x, y]) => (x === 100 || x === 120) && y > 100.3 && y < 119.7), 'only the front and the back');
  assert.ok(on(sides([[block(120, 100, 20), 9]]), 120), 'above a low one there are windows');
});
test('behind a low neighbour a flat shows as a line, because its wall is not there', () => {
  const sales = Array.from('ABCD').flatMap((l) => [
      [`2${l}`, 2],
      [`15${l}`, 15],
    ]),
    { pieces } = town(sales, [[block(100, 100, 20)], [block(120, 90, 40), 12], [block(60, 90, 40), 12]]);
  assert.equal(pieces.filter((p) => p.kind === 'flat' && p.at.floor === 15).length, 4);
  assert.ok(pieces.filter((p) => p.kind === 'flat' && p.at.floor === 2).length < 4);
  assert.equal(pieces.filter((p) => p.key === 'floor 2').length, 1);
});
test('a flat goes round a corner or a curve without leaving the wall', () => {
  const P = round(200, 200, 14, 24),
    { pieces } = town(
      LETTERS.map((l) => [`3${l}`, 3]),
      [[P]],
    );
  assert.equal(pieces.filter((p) => p.kind === 'flat').length, 8);
  const bent = pieces.find((p) => walls(p)[0].length > 2);
  assert.ok(bent, 'one of them bends');
  const out = bent.paths[0].out;
  out.forEach(([x, y]) => {
    assert.ok(!inside(P, x, y));
    const d = Math.hypot(x - 200, y - 200);
    assert.ok(d > 13.8 && d < 14.6, `${d} m from the middle`);
  });
  // The triangles share their corners, so there is no gap in the bend.
  const t = sheet(bent.paths[0], 10, 12);
  assert.deepEqual(t.slice(3, 6), t.slice(18, 21));
});
test('no flat on the wall of a courtyard, nor on the cut that leads to it', () => {
  // The way the map stores a courtyard: in along a cut, round it the other way, and back.
  const P = [...block(100, 100, 40), [100, 100], [110, 110], [110, 130], [130, 130], [130, 110], [110, 110]],
    all = loops(P);
  assert.deepEqual(all.map((l) => [l.walls.length, l.yard]).sort(), [
    [4, false],
    [4, true],
  ]);
  const { pieces } = town([...LETTERS.map((l) => [`3${l}`, 3]), ['4', 0], ['5NS', 5]], [[P]]);
  for (const [x, y] of pieces.filter((p) => p.kind === 'flat').flatMap(spots))
    assert.ok(
      [x, y].some((v) => v === 100 || v === 140),
      `${x}, ${y} is on the outer wall`,
    );
  const ring = of(pieces, '5NS').paths;
  assert.equal(ring.length, 1);
  assert.equal(ring[0].points.length, 4);
});
test('two storeys, joined flats and penthouses', () => {
  const { pieces } = town(
    [
      ['4/5B', 0],
      ['8B', 8],
      ['9BC', 9],
      ['9D', 9],
      ['20B', 20],
      ['PHB', 20],
      ['PH', 20],
    ],
    [[block(100, 100, 30)]],
  );
  const two = of(pieces, '4/5B'),
    one = of(pieces, '8B'),
    joined = of(pieces, '9BC');
  assert.ok(Math.abs(two.high - two.low - (one.high - one.low) - 3) < 1e-9, 'one floor taller');
  assert.deepEqual(walls(two), walls(one));
  assert.equal(joined.paths.length, 1, 'side by side, so one piece');
  assert.ok(length(walls(joined)[0]) > length(walls(one)[0]) + 3);
  assert.ok(!touch(joined, of(pieces, '9D')));
  // A penthouse B is another flat than 20B. There is one place, so the penthouse joins the one without a letter in the line.
  assert.equal(of(pieces, '20B').kind, 'flat');
  assert.equal(of(pieces, 'PHB').kind, 'floor');
  assert.equal(of(pieces, 'PHB'), of(pieces, 'PH'));
  assert.equal(whereabouts(two).text, 'Floors 4 and 5, side not known');
  assert.equal(whereabouts(of(pieces, 'PH')).text, 'Top floor, side not known');
  assert.match(whereabouts(joined).why, /B and C look like flats made into one/);
});
test('the same flat sold twice is one piece, and a letter and a number never lie on each other', () => {
  const { pieces } = town(
    [
      ['9B', 9, '2026-07'],
      ['9-B', 9, '2026-01'],
      ['902', 9],
    ],
    [[block(100, 100, 30)]],
  );
  assert.equal(of(pieces, '9B').flats.length, 2);
  assert.equal(of(pieces, '902').kind, 'floor');
});
test('without a letter a line, without a floor nothing', () => {
  const { pieces, mesh } = town(
    [
      ['7', 0],
      ['6NS', 6],
    ],
    [[block(100, 100, 30)]],
  );
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].kind, 'floor');
  assert.ok(pieces[0].high - pieces[0].low < 0.6, 'thin');
  assert.equal(mesh.geometry.attributes.position.count, 4 * 6);
  assert.equal(town([['7', 0]], [[block(100, 100, 30)]]).mesh, null);
});
test('in a small building F and R are front and rear, and W is west', () => {
  assert.equal(sideOf('F', 2), 'front');
  assert.equal(sideOf('F', 12), undefined, 'the sixth flat of a floor');
  const roads = [
      [
        'Made-up Street',
        [
          [0, 80],
          [500, 80],
        ],
      ],
    ], // south of the building
    { pieces } = town(
      [
        ['2F', 2],
        ['2R', 2],
        ['3W', 3],
        ['3E', 3],
      ],
      [[block(100, 100, 14)]],
      { roads },
    ),
    middle = (unit) => {
      const all = spots(of(pieces, unit));
      return [0, 1].map((k) => all.reduce((s, q) => s + q[k], 0) / all.length);
    };
  assert.ok(middle('2F')[1] < middle('2R')[1]);
  assert.ok(middle('3W')[0] < middle('3E')[0]);
  assert.equal(whereabouts(of(pieces, '2F')).text, 'Floor 2, perhaps the front');
});
test('windows are counted the way the walls are drawn', () => {
  const office = baysOf([300, 0, 0, [], []]),
    flats = baysOf([300, 4, 0, [], 'flats', '', []]),
    low = baysOf([200, 4, 0, [], 'flats', '', []]);
  assert.deepEqual([1.9, 2, 30].map(office), [0, 1, 8]);
  assert.deepEqual([4, 30].map(flats), [0, 6]);
  assert.equal(low(30), 8);
});
test('a click on a lit piece opens that flat, and one beside it the building', () => {
  const { t, pieces } = town(
    [
      ['12C', 12],
      ['12D', 12, '2026-07'],
    ],
    [[block(100, 100, 30)]],
  );
  const click = (p, up = 0) => {
    const [a, b] = walls(p)[0],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]),
      n = [(b[1] - a[1]) / l, (a[0] - b[0]) / l],
      m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return hit([m[0] + n[0] * 30, m[1] + n[1] * 30, (p.low + p.high) / 2 + up], [-n[0], -n[1], 0]);
  };
  const c = of(pieces, '12C'),
    q = click(c);
  assert.equal(q.flat, c);
  assert.notEqual(q.id, buildings(t)[0].id);
  const w = words(facts(q));
  assert.equal(w.prices[0].big, '$900K');
  assert.match(w.prices[0].label, /Unit 12C$/);
  const said = w.facts.find((f) => f.text === 'Floor 12, side not known');
  assert.match(said.why, /no public record says on which side/);
  const other = click(c, 6);
  assert.equal(other.flat, undefined);
  assert.match(words(facts(other)).prices[0].label, /Unit 12D$/, 'the newest one');
});
test('a pin points at the lit piece, and only from the side where it can be seen', () => {
  const { pieces } = town([['12A', 12]], [[block(100, 100, 30)]]),
    [a, b] = walls(pieces[0])[0],
    l = Math.hypot(b[0] - a[0], b[1] - a[1]),
    n = [(b[1] - a[1]) / l, (a[0] - b[0]) / l],
    m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    from = (k) => soldNear({ x: m[0] + n[0] * k, y: m[1] + n[1] * k, h: 5, z: 34 }, true);
  const [pin] = from(40);
  assert.equal(pin.o.flat, pieces[0]);
  assert.ok(Math.hypot(pin.o.d.x - m[0], pin.o.d.y - m[1]) < 1e-6);
  assert.ok(pin.o.z > pieces[0].low && pin.o.z < pieces[0].high);
  assert.equal(from(-70).length, 0);
});
test('a building with sales is drawn with the floors the city counts, others with a guess', () => {
  const at = { ground: () => 5, streets: [], lanes: [], aisles: [] },
    floors = (levels) => plan(block(100, 100, 30), [600, 0, 0, []], 0, { ...at, levels }).floors;
  assert.equal(floors(new Map([[0, 20]])), 20);
  assert.equal(floors(new Map([[7, 20]])), 16);
});
test('on walls that are drawn without windows a flat is a line around its floor', () => {
  for (const type of ['market', 'church']) {
    const { pieces } = town(
      [
        ['12A', 12],
        ['12B', 12],
      ],
      [[block(100, 100, 30), 60, type]],
    );
    assert.deepEqual(
      pieces.map((p) => [p.kind, p.flats.length]),
      [['floor', 2]],
      type,
    );
    assert.match(whereabouts(pieces[0]).why, /not clear which part/);
  }
});
test('a flat lies on the wall that is drawn, also where that stands behind the outline', () => {
  // A tower on a base, both with their front at y = 100. The tower is drawn 40 cm further back, see buildings/overlap.ts.
  const H = new Float32Array(1089).fill(5),
    line = (P) => P.flatMap(([x, y], i) => (i ? [x - P[i - 1][0], y - P[i - 1][1]] : [x, y]).map((v) => v * 10)),
    shapes = [block(110, 100, 20), block(100, 100, 40)],
    b = [
      [600, 0, 0, line(shapes[0])],
      [90, 0, 0, line(shapes[1])],
    ],
    made = plans({ H }, { b, r: [], names: [] }),
    sales = Array.from('ABCDE').map((l) => [`12${l}`, 12, 900, '2026-05']),
    t = { i: 0, j: 0, H, entries: b, moved: made.moved };
  soldFloors(t, { b, s: [[0, 20, sales]] }, made.outlines, () => 5);
  lightFlats(t);
  const wall = made.plan(0).spec.P;
  assert.ok(Math.min(...wall.map(([, y]) => y)) > 100.3, 'the tower stands back');
  for (const [x, y] of t.sold[0].pieces.flatMap(spots)) {
    const off = Math.min(
      ...wall.map(([a, c], i) => {
        const [u, v] = wall[(i + 1) % wall.length];
        return Math.abs((x - a) * (v - c) - (y - c) * (u - a)) / Math.hypot(u - a, v - c);
      }),
    );
    assert.ok(off < 0.01, `${off} m from the wall`);
  }
});
