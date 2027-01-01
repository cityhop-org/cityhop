import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { falcon, wings } from '../../web/src/rides/falcon.ts';
const at = (o) => ({ air: true, v: 40, vz: -1.5, dive: false, turn: 0, ...o });
test('wings are out to glide, beat to climb and fold to dive or stand', () => {
  const glide = wings(at()),
    climb = wings(at({ vz: 10 })),
    dive = wings(at({ dive: true })),
    stand = wings(at({ air: false }));
  assert.ok(glide.fold < 0.1 && glide.beat < 0.2);
  assert.equal(climb.beat, 1);
  assert.ok(dive.fold > 0.7 && !dive.beat);
  assert.ok(stand.fold > 0.9 && !stand.beat);
});
test('it moves smoothly from one to the other', () => {
  const f = falcon(),
    wing = f.g.children[0].children.filter((o) => o.isGroup).at(-1);
  for (let i = 0; i < 60; i++) f.move(1 / 60, at());
  const out = Math.abs(wing.rotation.y);
  f.move(1 / 60, at({ dive: true }));
  assert.ok(Math.abs(wing.rotation.y) - out < 0.2);
  for (let i = 0; i < 60; i++) f.move(1 / 60, at({ dive: true }));
  assert.ok(Math.abs(wing.rotation.y) > 0.8);
});
