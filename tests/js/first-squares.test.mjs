// Which squares go up first. At the start nothing is drawn until the close ones stand, so one of them may never wait behind another.
import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { inTurn } from '../../web/src/world.ts';
test('a square that is close now goes before one that was closer when it was asked for', () => {
  const square = (name, d, near) => ({ name, d, t: { near } }),
    line = [
      square('far', 900, false),
      square('was close', 40, false),
      square('close', 310, true),
      square('closest', 5, true),
    ];
  assert.deepEqual(
    line.sort(inTurn).map((s) => s.name),
    ['closest', 'close', 'was close', 'far'],
  );
});
