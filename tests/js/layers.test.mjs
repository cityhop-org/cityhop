import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import { merge, FALLBACK } from '../../web/src/config.js';
import { shown } from '../../web/src/layers.js';
test('a layer follows its own default until the rider chooses', () => {
  assert.equal(shown({ id: 'a', on: true }, []), true);
  assert.equal(shown({ id: 'a', on: false }, []), false);
  assert.equal(shown({ id: 'a', on: true }, ['-a']), false);
  assert.equal(shown({ id: 'a', on: false }, ['+a']), true);
});
test('saved layer choices are cleaned', () => {
  assert.deepEqual(merge(FALLBACK, { layers: ['+schools', '<b>', 3, '-crime-map'] }).layers, [
    '+schools',
    '-crime-map',
  ]);
  assert.deepEqual(merge(FALLBACK, { layers: {} }).layers, []);
});
test('ages read like a person would say them', async () => {
  const { age } = await import('../../web/src/howdata.js'),
    now = new Date(Date.UTC(2026, 11, 31));
  assert.deepEqual(age('2026-12-30', now), { label: 'Dec 30, 2026', ago: 'just now' });
  assert.deepEqual(age('2026-11', now), { label: 'Nov 2026', ago: '4 weeks ago' });
  assert.equal(age('2025-06-02', now).ago, '19 months ago');
  assert.equal(age('2023-01-01', now).ago, '4 years ago');
});
