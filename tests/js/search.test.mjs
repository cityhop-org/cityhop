import test from 'node:test';
import assert from 'node:assert/strict';
import { searchIndex, insideTown } from '../../web/src/search.js';

test('address lookup expands abbreviations and prioritizes exact streets', () => {
  const find = searchIndex({ '1803 Kent Avenue Smallville, GA 30338': [1, 2, 3] }, { 'Kent Avenue': [4, 5, 6] });
  assert.deepEqual(find('1803 Kent Ave.')[0].point, [1, 2, 3]);
  assert.deepEqual(find('Kent Ave')[0].point, [4, 5, 6]);
  assert.deepEqual(find('803 Kent'), []);
});
test('district is limited to the town polygon excluding holes', () => {
  const rings = [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
    [
      [4, 4],
      [6, 4],
      [6, 6],
      [4, 6],
    ],
  ];
  assert.ok(insideTown(1, 1, rings));
  assert.ok(!insideTown(5, 5, rings));
  assert.ok(!insideTown(11, 1, rings));
});
