// Who gets fewer squares and a shorter view: by what a device can do, not by its name.
import test from 'node:test';
import assert from 'node:assert/strict';
const { isLight } = await import('../../web/src/device.ts');

test('a small screen that is only touched is light, whatever it says about its memory', () => {
  assert.ok(isLight(undefined, true, 390));
  assert.ok(isLight(8, true, 430));
});
test('a desktop, a laptop with a touch screen and a large tablet are not', () => {
  assert.ok(!isLight(undefined, false, 1080));
  assert.ok(!isLight(4, false, 768));
  assert.ok(!isLight(undefined, false, 390), 'a small window on a desktop');
  assert.ok(!isLight(undefined, true, 820));
  assert.ok(!isLight(8, true, 820));
});
test('little memory is enough', () => {
  assert.ok(isLight(2, false, 768));
  assert.ok(isLight(4, true, 800));
  assert.ok(!isLight('2', false, 768), 'only a number counts');
});
