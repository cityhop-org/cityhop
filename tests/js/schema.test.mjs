// The long form of a building (docs/world.md). tests/python/test_world.py reads the same examples, so that both languages agree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { types, TYPES } from '../../tools/schema-types.mjs';
import { isBuilding, problems, readBuilding } from '../../tools/world.ts';

const ROOT = join(import.meta.dirname, '../..'),
  read = (name) => readFileSync(join(ROOT, `schemas/world/examples/${name}.json`), 'utf8');

test('good buildings are read', () => {
  for (const name of ['city-hall', 'every-field', 'least'])
    assert.deepEqual(problems(JSON.parse(read(name))), [], name);
  const hall = readBuilding(read('city-hall'));
  assert.equal(hall.wall_height_m.value, 8);
  assert.equal(hall.outline.value.length, 38);
  assert.equal(hall.year_built, undefined);
});

test('broken ones are refused, for the right reason', () => {
  for (const { why, at, building } of JSON.parse(read('broken'))) {
    assert.equal(isBuilding(building), false, why);
    assert.ok(
      problems(building).some(([where]) => where === at),
      `${why}: ${JSON.stringify(problems(building))}`,
    );
    assert.throws(() => readBuilding(JSON.stringify(building)), /Not a building/, why);
  }
});

test('the types were made from the schema as it is now', async () => {
  assert.equal(readFileSync(TYPES, 'utf8'), await types(), 'run: make schema');
});

test('the browser loads none of it', () => {
  for (const file of globSync(['web/src/**/*.ts', 'worker/**/*.ts'], { cwd: ROOT }))
    assert.doesNotMatch(readFileSync(join(ROOT, file), 'utf8'), /schemas\/|from ['"]ajv/, file);
});
