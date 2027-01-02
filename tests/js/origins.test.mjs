import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  GUESS,
  KINDS,
  MEASURED,
  SEEN,
  UNKNOWN,
  buildingFacts,
  gateFacts,
  groundFacts,
  groundOf,
  groupOf,
  guessFacts,
  heightOf,
  knownOf,
  named,
  scanTreeFacts,
  seenFacts,
  shares,
  stripOf,
  treeFacts,
  treeOf,
  treesOf,
} from '../../web/src/origins.ts';
import { printOf } from '../../web/src/square.ts';
import { isRoofsFile } from '../../web/src/formats.ts';
import { heightIn, isOriginsFile, typeIn } from '../../web/src/origins-file.ts';
import { groves } from '../../web/src/xray-trees.ts';
import { past } from '../../web/src/xray.ts';
import { dated } from '../../web/src/debug-panel.ts';
import { grow, trees } from '../../web/src/buildings/trees.ts';
import { model as plant } from '../../web/src/garden.ts';
const box = [0, 0, 100, 0, 0, 100, -100, 0],
  house = [56, 1, 0x888888, box],
  canopy = [50, 4, 0x888888, box, 'canopy', '', []],
  church = [90, 4, 0x888888, box, 'church', 'Made-up Church', []],
  buildings = [house, [70, 0, 0x888888, box], canopy, church],
  laser = [4, [31, 0, 0, 88], [392, 0, 0, 1], printOf(buildings)],
  found = (more = {}) => ({
    parts: ['06073'],
    first: '06073',
    nyc: false,
    listed: true,
    used: [],
    buildings,
    ...more,
  }),
  say = (facts, what) => facts.find((f) => f.what === what);
test('a height is measured only where the scan has one for this very building', () => {
  const k = knownOf(found({ used: ['roofs'], laser, flown: '2014' }));
  assert.deepEqual(
    buildings.map((b, n) => heightOf(b, n, k)),
    [MEASURED, UNKNOWN, GUESS, MEASURED],
  );
  assert.equal(say(buildingFacts(house, 0, k), 'Height').date, 'Scanned in 2014');
  assert.equal(say(buildingFacts(house, 0, k), 'Roof shape').value, 'Hipped');
  assert.equal(say(buildingFacts(church, 3, k), 'Roof shape').value, 'Flat');
});
test('without a scan nobody knows whether a height is from the map or a guess, and we say so', () => {
  const k = knownOf(found());
  assert.equal(heightOf(house, 0, k), UNKNOWN);
  assert.match(say(buildingFacts(house, 0, k), 'Height').by, /does not say which/);
  assert.equal(say(buildingFacts(house, 0, k), 'Roof shape').kind, GUESS);
});
test('a scan of another version of the map counts for nothing, and one that is still on its way is waited for', () => {
  const other = [4, laser[1], laser[2], 12345];
  assert.equal(knownOf(found({ used: ['roofs'], laser: other })).laser, undefined);
  assert.equal(knownOf(found({ used: ['roofs'] })), null);
});
test('where two counties share a square, what can no longer be told apart is unknown', () => {
  const k = knownOf(found({ parts: ['06073', '06059'], used: ['photo', 'roofs'], laser, shot: [0, 12, 9] }));
  assert.equal(heightOf(house, 0, k), UNKNOWN);
  assert.equal(k.photo, 'yes', 'the photo of the first county covers all of the square');
  assert.equal(k.roofs, 'unclear');
  assert.equal(treesOf(k), UNKNOWN);
  const beside = knownOf(found({ parts: ['06059'], listed: false, used: ['photo'] }));
  assert.equal(groundOf(beside), UNKNOWN);
  assert.equal(say(buildingFacts(house, 0, beside), 'Roof shape').kind, UNKNOWN);
});
test('the ground and the roof colours are from a photo, or painted', () => {
  const photo = knownOf(found({ used: ['photo'], shot: [0, 12, 9, printOf(buildings)] })),
    other = knownOf(found({ used: ['photo'], shot: [0, 9, 9] })),
    painted = knownOf(found());
  assert.equal(groundOf(photo), SEEN);
  assert.equal(say(buildingFacts(house, 0, photo), 'Roof color').kind, SEEN);
  assert.equal(other.roofs, 'unclear');
  assert.equal(groundOf(painted), GUESS);
  assert.equal(say(buildingFacts(house, 0, painted), 'Roof color').kind, GUESS);
});
test('the trees of New York are from a list or a photo, those of a county unknown', () => {
  const nyc = knownOf(found({ parts: [''], first: '', nyc: true }));
  assert.equal(treesOf(nyc), SEEN);
  assert.equal(treeFacts(nyc)[0].row, 'trees');
  assert.equal(treesOf(knownOf(found())), UNKNOWN);
  assert.equal(treeFacts(knownOf(found()))[1].kind, GUESS, 'their size is always ours');
  assert.match(say(buildingFacts(house, 0, nyc), 'Height').by, /the city’s own list/);
});
test('a tree of a laser scan is measured, with the year of the scan, and its kind is still a guess', () => {
  assert.deepEqual(named('measured tree'), { kind: MEASURED, type: 'tree' });
  const facts = scanTreeFacts('2019');
  for (const what of ['Where it stands', 'Height and width']) {
    assert.equal(say(facts, what).kind, MEASURED);
    assert.match(say(facts, what).by, /laser scan/);
    assert.equal(dated(say(facts, what), new Map()), 'Scanned in 2019');
  }
  assert.equal(say(facts, 'Kind of tree').kind, GUESS);
  assert.equal(dated(scanTreeFacts()[0], new Map()), 'Date not known', 'two scans of different years');
});
test('measured trees and guessed ones are told apart in one square', () => {
  const grown = grow(
      [10, 10, 50, 50, 90, 20],
      () => 0,
      () => false,
      [100, 100, 12, 12, 200, 200, 30, 8],
    ),
    { group, update } = trees(grown);
  update(100, 100); // those close by are drawn with leaves, and are the same trees
  const count = (name) => group.children.filter((o) => o.name === name).reduce((n, o) => n + o.count, 0);
  assert.equal(count('measured tree'), 2);
  assert.equal(count(''), 3);
});
test('gates and bollards are from the map, and their looks are ours', () => {
  for (const [type, what] of [
    ['gate', 'Gate'],
    ['bollard', 'Bollard'],
  ]) {
    assert.deepEqual(named(`mapped ${type}`), { kind: SEEN, type });
    const facts = gateFacts(type);
    assert.equal(say(facts, what).kind, SEEN);
    assert.equal(say(facts, what).by, 'OpenStreetMap');
    assert.equal(say(facts, 'Width').kind, UNKNOWN);
    assert.equal(say(facts, 'Shape').kind, GUESS);
    assert.equal(groupOf(type), null, 'its parts are not counted one by one');
  }
});
test('records and names show where the files have them', () => {
  const k = knownOf(found()),
    facts = buildingFacts(church, 3, k, { year: 1902, wall: 2, feet: false });
  assert.equal(say(facts, 'Built').value, '1902');
  assert.equal(say(facts, 'Walls').value, 'Brick');
  assert.equal(say(facts, 'Name').value, 'Made-up Church');
  assert.equal(say(facts, 'Height').value, '9.0 m');
  assert.equal(say(buildingFacts(house, 0, k), 'Walls, windows, doors').kind, GUESS);
});
test('walls are from the map where it names their color or glass', () => {
  const k = knownOf(found()),
    wall = (looks) => buildingFacts(house, 0, k, { looks }).find((f) => f.what.startsWith('Walls'));
  assert.deepEqual([wall([0, 0xffd700, 1, 1]).kind, wall([0, 0xffd700, 1, 1]).value], [SEEN, 'Glass']);
  assert.equal(wall([0, 0xffd700, 0, 0]).value, 'In this color');
  assert.equal(wall([0, -1, 0, 1]).kind, GUESS, 'a hotel, and nothing about its walls');
  assert.equal(groupOf('palmFar'), 'trees');
});
test('streets are on the map, and what we paint on and beside them is ours', () => {
  for (const up of [0.1, 0.12, 0.16]) assert.equal(stripOf(up + 1e-5), SEEN);
  for (const up of [0.07, 0.08, 0.11, 0.115, 0.2]) assert.equal(stripOf(up - 1e-5), GUESS);
  const k = knownOf(found());
  assert.equal(groundFacts(k, true, null)[0].what, 'Water');
  assert.equal(groundFacts(k, false, '')[0].value, 'Without a name');
  assert.equal(groundFacts(k, false, null)[0].kind, GUESS);
});
test('the names of what is drawn say what it is', () => {
  assert.deepEqual(named('seen no entry'), { kind: SEEN, type: 'no entry' });
  assert.deepEqual(named('estimated hedge'), { kind: GUESS, type: 'hedge' });
  assert.equal(named('estimated').kind, GUESS);
  assert.equal(named(''), null);
  assert.equal(groupOf('pineFar'), 'trees');
  assert.equal(groupOf('streetlight'), 'things');
  assert.equal(groupOf('car'), null);
  assert.equal(guessFacts('bloomFar')[0].what, 'Flowering tree');
  assert.equal(guessFacts('car')[0].by, 'Simulated');
  assert.equal(seenFacts('Stop sign')[0].kind, SEEN);
  assert.ok(plant('hedge').attributes.position.count);
});
test('shares never round something away', () => {
  assert.equal(shares([80, 0, 0, 20]), '80% measured, 20% unknown');
  assert.equal(shares([0, 0, 7, 0]), '100% guess');
  assert.equal(shares([999, 0, 1, 0]), 'over 99% measured, under 1% guess');
  assert.equal(shares([0, 0, 0, 0]), '');
  assert.equal(new Set(KINDS.map((k) => k.colour)).size, 4);
  KINDS.forEach((k, i) => assert.equal(k.kind, i));
});
test('a date shows only when somebody knows it', () => {
  const dates = new Map([
    ['map', 'Dec 30, 2026'],
    ['objects', 'May 17, 2026'],
  ]);
  assert.equal(dated({ date: 'Scanned in 2014' }, dates), 'Scanned in 2014');
  assert.equal(dated({ row: 'map' }, dates), 'Data from Dec 30, 2026');
  assert.match(dated({ row: 'objects' }, dates), /newest photo of this place is from May 17/);
  assert.equal(dated({ row: 'photo' }, dates), 'Date not known');
  assert.equal(dated({}, dates), 'Date not known');
});
test('a click meets a post it passes close to, and nothing behind the eye', () => {
  const ray = { from: [0, 0, 2], way: [0, 1, 0] };
  assert.equal(past(ray, [0.2, 30, 0], 0.5, 0, 8), 30);
  assert.equal(past(ray, [2, 30, 0], 0.5, 0, 8), Infinity);
  assert.equal(past(ray, [0, 30, 5], 0.5, 0, 8), Infinity);
  assert.equal(past(ray, [0, -30, 0], 0.5, 0, 8), Infinity);
  assert.equal(past({ from: [0, 0, 2], way: [0, 0, -1] }, [0, 0, 0], 1, 0, 8), Infinity);
});
test('the file of a real county says when its scan was made', () => {
  const file = JSON.parse(
    gunzipSync(readFileSync(new URL('../fixtures/counties/06073.roofs.json.gz', import.meta.url))),
  );
  assert.ok(isRoofsFile(file));
  assert.equal(file.flown, '2014');
});

// Letters as pipeline/origins.py writes them: A plus four times the height plus the type.
const letter = (height, type) => String.fromCharCode(65 + 4 * height + type),
  print = printOf(buildings);
test('what the builder wrote down decides where a height and a type are from', () => {
  const letters = [letter(1, 1), letter(2, 2), letter(5, 3), letter(4, 1)].join(''),
    k = knownOf(found({ origins: [letters, 0, print] }));
  assert.deepEqual(
    buildings.map((b, n) => heightOf(b, n, k)),
    [SEEN, MEASURED, GUESS, GUESS],
  );
  const facts = buildings.map((b, n) => buildingFacts(b, n, k));
  assert.equal(say(facts[0], 'Height').by, 'OpenStreetMap');
  assert.match(say(facts[1], 'Height').by, /city’s list/);
  assert.match(say(facts[3], 'Height').by, /floors on the map/);
  assert.deepEqual(
    facts.map((f) => say(f, 'Type').kind),
    [SEEN, GUESS, GUESS, SEEN],
  );
  assert.equal(say(facts[2], 'Outline').kind, GUESS, 'a roof that we put there');
  assert.equal(say(facts[0], 'Outline').kind, SEEN);
});
test('a scan still wins, and what was written for other buildings counts for nothing', () => {
  const all = letter(5, 2).repeat(4),
    scan = knownOf(found({ used: ['roofs'], laser, flown: '2014', origins: [all, 0, print] }));
  assert.equal(heightOf(house, 0, scan), MEASURED);
  assert.equal(say(buildingFacts(house, 0, scan), 'Height').date, 'Scanned in 2014');
  assert.equal(heightOf(buildings[1], 1, scan), GUESS);
  for (const origins of [
    [all, 0, 12345],
    [all.slice(1), 0, print],
  ])
    assert.equal(heightOf(house, 0, knownOf(found({ origins }))), UNKNOWN);
  assert.equal(heightOf(house, 0, knownOf(found({ parts: ['06073', '06059'], origins: [all, 0, print] }))), UNKNOWN);
});
test('trees are told apart one by one', () => {
  const k = knownOf(found({ origins: ['AAAA', 1, print] })),
    nyc = knownOf(found({ parts: [''], first: '', nyc: true, origins: ['AAAA', 1, print] })),
    t = { i: 1, j: 2, cells: [3, 4, 50, 60] },
    made = [],
    woods = groves((picture, leafy) => {
      made.push(leafy);
      return { dispose: () => made.push('gone') };
    });
  assert.equal(treeOf(k, true), SEEN);
  assert.equal(treeOf(k, false), GUESS);
  assert.equal(woods.kind(t, k, 512 + 7, 1024 + 9), SEEN);
  assert.equal(woods.kind(t, k, 512 + 101, 1024 + 121), GUESS);
  assert.ok(woods.coat(t, k, true));
  assert.equal(woods.coat(t, k, true), woods.coat(t, k, true), 'made once');
  woods.tidy(() => true);
  assert.deepEqual(made, [true, 'gone']);
  // In New York both are seen, in two ways.
  assert.equal(woods.coat({ i: 0, j: 0, cells: [1, 1] }, nyc, false), null);
  assert.match(treeFacts(nyc, true)[0].by, /city’s list of trees/);
  assert.match(treeFacts(nyc, false)[0].by, /aerial photo/);
  assert.equal(treeFacts(k, true)[0].by, 'OpenStreetMap');
  assert.equal(treeFacts(k, false)[0].value, 'Filled in');
  woods.clear();
});
test('the files of New York and of a county pass, and each square fits its buildings', () => {
  const open = (p) => JSON.parse(gunzipSync(readFileSync(new URL(p, import.meta.url)))),
    nyc = open('../../public-data/nyc/origins.json.gz'),
    square = open('../../public-data/nyc/0_0.json.gz');
  assert.ok(isOriginsFile(nyc));
  assert.ok(isOriginsFile(open('../fixtures/counties/06073.origins.json.gz')));
  const o = nyc.squares['0_0'];
  assert.equal(o[0].length, square.b.length);
  assert.equal(o[2], printOf(square.b));
  const known = square.b.filter((_, n) => heightIn(o, n) === 1 || heightIn(o, n) === 2).length;
  assert.ok(known > 0.9 * square.b.length, 'nearly all heights in Manhattan are from somewhere');
  assert.ok(square.b.every((_, n) => typeIn(o, n) < 4));
  assert.ok(!isOriginsFile({ trees: ['a', 'b'], squares: { '0_0': ['a', 0, 1] } }), 'a letter nobody knows');
});
