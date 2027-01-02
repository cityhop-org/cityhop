// Sidewalks: what the letters in a square mean, that only mapped ones are drawn, and what the home card says.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { answerOf, beside, sidesOf, sidewalksOf } from '../../web/src/sidewalks.ts';
import { sidewalkOf } from '../../web/src/home-sidewalk.ts';
import { isSquare } from '../../web/src/formats.ts';
import { saved } from '../../web/src/read.ts';
import { merge } from '../../web/src/seam.ts';
import { heights, plans, shape } from '../../web/src/tile-shape.ts';
import { nearest } from '../../web/src/buildings/footprint.ts';

const EAST = [0, 1000, 5120, 0], // a street along y = 100
  square = (more = {}) => ({
    base: 100,
    h: Array(1089).fill(0),
    b: [],
    r: [[80, 0, 0, EAST]],
    names: ['Made-up Street', ''],
    p: [],
    t: [],
    ...more,
  });
const drawn = (o) => shape(o).road.parts.find(([name]) => name === 'position')[1].length / 9;

test('the letters, and that an unknown one is not known', () => {
  assert.deepEqual(['0', '5', 'a', '6', '9', 'f', 'z', undefined].map(sidesOf), [
    ...[
      [0, 0],
      [1, 1],
      [2, 2],
      [2, 1],
      [1, 2],
      [3, 3],
    ],
    ...[
      [0, 0],
      [0, 0],
    ],
  ]);
  assert.deepEqual(['a', '6', '3', 'd', 'g', '2'].map(answerOf), Array(6).fill('yes'));
  assert.equal(answerOf('5'), 'no');
  // One side without, and nobody said anything about the other.
  assert.deepEqual(['0', '1', '4', 'z', '', undefined].map(answerOf), Array(6).fill('not known'));
});
test('left is left of where the line goes', () => {
  assert.deepEqual(
    beside(
      [
        [0, 0],
        [10, 0],
      ],
      2,
    ),
    [
      [0, 2],
      [10, 2],
    ],
  );
  const street = [
    [0, 0],
    [0, 10],
  ];
  assert.ok(sidewalksOf(street, 8, '2')[0].every(([x]) => x < -4));
  assert.ok(sidewalksOf(street, 8, '8')[0].every(([x]) => x > 4));
});
test('only what is mapped is drawn, and a path of its own not twice', () => {
  const plain = drawn(square());
  for (const sw of ['', '0', '5', '1', 'f', 'g', 'z']) assert.equal(drawn(square({ sw })), plain, `"${sw}"`);
  const one = drawn(square({ sw: '6' })) - plain;
  assert.ok(one > 0);
  assert.equal(drawn(square({ sw: 'a' })) - plain, 2 * one);
});
test('a file with sidewalks is read, one without too, and after a bad road they are left out', () => {
  assert.equal(isSquare(square()), true);
  assert.equal(isSquare(square({ sw: '' })), true);
  assert.equal(isSquare(square({ sw: 'aa' })), false, 'more than there are roads');
  assert.equal(saved(isSquare, square({ sw: 'aa' })).sw, undefined);
  const two = [
    [-1, 0, 0, EAST],
    [80, 0, 0, EAST],
  ];
  const got = saved(isSquare, square({ r: two, sw: '5a' }));
  assert.equal(got.r.length, 1);
  assert.equal(got.sw, undefined, 'the places have moved');
  assert.equal(saved(isSquare, square({ b: ['bad'], sw: 'a' })).sw, 'a', 'a bad building is no reason');
});
test('where counties meet each street keeps its letter', () => {
  const land = (x) => [
    [
      [x, -2000],
      [x + 2000, -2000],
      [x + 2000, 2000],
      [x, 2000],
    ],
  ];
  const side = (x, by, o) => ({ by, border: land(x), parts: [{ i: 0, j: 0, o }] }),
    same = { s: 1, x: 0, y: 0 },
    north = [[80, 0, 0, [0, 3000, 5120, 0]]];
  const join = (a, b) => merge(0, 0, [side(-1744, same, a), side(256, { s: 1, x: 0.01, y: 0 }, b)]);
  const o = join(square({ sw: 'a' }), square({ r: north, names: ['Other Street', ''], sw: '5' }));
  assert.equal(o.r.length, 2);
  assert.equal(o.sw, 'a5');
  assert.equal(join(square(), square({ r: north, sw: '5' })).sw, '05', 'a county from before says nothing');
  assert.equal(join(square(), square({ r: north })).sw, undefined);
});
test('the card tells of the street in front, and leaves it out where the map was never asked', () => {
  const r = [
      [80, 0, 0, EAST],
      [45, 1, 0, [0, 1200, 5120, 0]], // a driveway, closer
      [18, 1, 1, [0, 1210, 5120, 0]], // and a path
      [80, 0, 0, [0, 1600, 5120, 0]], // the street behind
    ],
    tile = (i, sw, doors) => ({ i, j: 0, walkways: sw === undefined ? undefined : { r, names: ['A', ''], sw }, doors });
  const say = (t, at = [50, 128], all = [t]) => sidewalkOf({ t, n: 0, at }, all);
  assert.equal(say(tile(0, 'a005')), 'yes');
  assert.equal(say(tile(0, 'a005'), [50, 135]), 'no', 'the middle is closer to the street behind');
  assert.equal(say(tile(0, 'a005', [[50, 120]]), [50, 135]), 'yes', 'but the door looks at this one');
  assert.equal(say(tile(0, '')), 'not known');
  assert.equal(say(tile(0, 'a005'), [50, 400]), 'not known', 'no street anywhere near');
  assert.equal(say(tile(0)), null);
  const empty = { i: 0, j: 0, walkways: { r: [], names: [], sw: '' } };
  assert.equal(say(empty, [500, 101], [empty, tile(1, 'a')]), 'yes', 'its street is in the next square');
});
test('a mailbox stands behind a drawn sidewalk, and not on it', () => {
  const o = JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/houses.json.gz', import.meta.url)))),
    both = o.r.map(() => 'a').join(''), // a sidewalk on both sides of every street
    // How far each mailbox is from the edge of the street closest to it.
    off = (sw) => {
      const { ctx, plan } = plans({ H: heights(o) }, { ...o, sw });
      return o.b.flatMap((_, n) => {
        const at = plan(n)?.spec.mail,
          r = at && nearest([...ctx.streets, ...ctx.lanes], at[0], at[1], 15);
        return r ? [r.d - r.w / 2] : [];
      });
    },
    plain = off(undefined),
    walked = off(both);
  assert.ok(plain.length > 20 && walked.length > plain.length * 0.8, `${plain.length} and ${walked.length} mailboxes`);
  assert.ok(
    plain.some((d) => d < 1.85),
    'they stand at the curb otherwise',
  );
  assert.deepEqual(
    walked.filter((d) => d < 1.85),
    [],
  );
});
