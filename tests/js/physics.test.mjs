import test from 'node:test';
import assert from 'node:assert/strict';
import { fall, lift, onHill, CEILING } from '../../web/src/physics.ts';
const run = (s, t, o) => {
  for (let i = 0; i < t * 60; i++) fall(s, 1 / 60, o);
  return s;
};
test('a drop takes as long as real gravity says', () => {
  const s = { z: 45, vz: 0 };
  let t = 0;
  while (s.z > 0 && t < 10) {
    fall(s, 1 / 60, { kind: 'rocket' });
    t += 1 / 60;
  }
  assert.ok(Math.abs(t - 3.03) < 0.1, `${t}`);
});
test('standing still stays still', () => {
  const s = run({ z: 0, vz: 0 }, 2, {});
  assert.equal(s.z, 0);
  assert.equal(Math.abs(s.vz), 0);
});
test('a person jumps under a metre and lands', () => {
  const s = { z: 0, vz: 0 };
  let top = 0;
  for (let i = 0; i < 90; i++) {
    fall(s, 1 / 60, { kind: 'feet', up: i === 0 });
    top = Math.max(top, s.z);
  }
  assert.ok(top > 0.4 && top < 0.9, `${top}`);
  assert.equal(s.z, 0);
});
test('the rocket climbs, hovers or falls, and stops at the ceiling', () => {
  const s = run({ z: 0, vz: 0 }, 3, { kind: 'rocket', up: true, climb: 25 });
  assert.ok(s.z > 50);
  const h = { ...s };
  run(h, 3, { kind: 'rocket', hover: true });
  const level = h.z;
  run(h, 3, { kind: 'rocket', hover: true });
  assert.ok(Math.abs(h.z - level) < 0.1);
  run(s, 15, { kind: 'rocket' });
  assert.equal(s.z, 0);
  assert.equal(run({ z: 0, vz: 0 }, 30, { kind: 'rocket', up: true, climb: 60 }).z, CEILING);
});
test('a crest at speed throws you into the air, a gentle one does not', () => {
  const fast = { z: 0, vz: 0 };
  run(fast, 0.5, { rise: 6 });
  fall(fast, 1 / 60, { rise: 0 });
  assert.ok(fast.z > 0);
  const slow = { z: 0, vz: 0 };
  run(slow, 0.5, { rise: 0.1 });
  fall(slow, 1 / 60, { rise: 0 });
  assert.equal(slow.z, 0);
});
test('hills', () => {
  assert.ok(onHill(0.1, 3) < 1);
  assert.ok(onHill(-0.1, 3) > 1);
  assert.equal(onHill(0.1, 0), 1);
  assert.equal(onHill(2, 3), 0.35);
});
test('stronger gravity falls faster but jumps to the same height', () => {
  const time = (pull) => {
    const s = { z: 200, vz: 0 };
    let t = 0;
    while (s.z > 0 && t < 20) {
      fall(s, 1 / 60, { kind: 'feet', pull });
      t += 1 / 60;
    }
    return t;
  };
  assert.ok(time(1) > 6 && time(2.5) < 4.3, `${time(1)} ${time(2.5)}`);
  const top = (pull) => {
    const s = { z: 0, vz: 0 };
    let m = 0;
    for (let i = 0; i < 90; i++) {
      fall(s, 1 / 60, { kind: 'feet', up: i === 0, pull });
      m = Math.max(m, s.z);
    }
    return m;
  };
  assert.ok(Math.abs(top(1) - top(2.5)) < 0.12);
});
test('nothing pulls the bunny down: it stays where it was left, and goes down when told', () => {
  const s = { z: 0, vz: 0 };
  for (let i = 0; i < 120; i++) fall(s, 1 / 60, { kind: 'bunny', hover: true, up: true, climb: 25 });
  assert.ok(s.z > 100);
  for (let i = 0; i < 60; i++) fall(s, 1 / 60, { kind: 'bunny', hover: true, pull: 4 });
  const z = s.z;
  for (let i = 0; i < 300; i++) fall(s, 1 / 60, { kind: 'bunny', hover: true, pull: 4, rise: 5 });
  assert.ok(Math.abs(s.z - z) < 0.1);
  for (let i = 0; i < 600; i++) fall(s, 1 / 60, { kind: 'bunny', hover: true, down: true, climb: 25 });
  assert.deepEqual(s, { z: 0, vz: 0 });
});
test('with gravity on the bunny hops over a house and lands again', () => {
  const s = { z: 0, vz: 0 };
  let most = 0,
    n = 0;
  fall(s, 1 / 60, { kind: 'bunny', up: true, pull: 2.5 });
  while (s.z > 0 && n++ < 600) {
    fall(s, 1 / 60, { kind: 'bunny', pull: 2.5 });
    most = Math.max(most, s.z);
  }
  assert.ok(most > 6 && most < 12, `${most}`);
  assert.ok(n < 200);
});
test('no part of a ride goes under the ground, whatever the hill', () => {
  for (const slope of [-0.6, -0.2, 0, 0.2, 0.6])
    for (const tilt of [-0.35, 0, 0.35])
      for (const sunk of [0, 0.5, 9]) {
        const ground = (d) => 100 + slope * d + Math.abs(d) * 0.1,
          y = 100 - sunk,
          up = lift(y, tilt, ground);
        for (const d of [-1, 0, 1])
          assert.ok(y + up + Math.sin(tilt) * d >= ground(d), `slope ${slope}, tilt ${tilt}, sunk ${sunk}`);
      }
  assert.equal(
    lift(105, 0, () => 100),
    0,
    'in the air nothing changes',
  );
  assert.equal(
    lift(5, 0, () => null),
    0,
    'nor where the map is not loaded',
  );
});
test('the falcon climbs, glides far, dives fast and lands on a roof', () => {
  const s = { z: 0, vz: 0 };
  run(s, 5, { kind: 'bird', up: true });
  assert.ok(s.z > 50);
  const top = s.z;
  run(s, 10, { kind: 'bird' });
  assert.ok(top - s.z > 8 && top - s.z < 30, `${top - s.z}`);
  const before = s.z;
  run(s, 1, { kind: 'bird', down: true });
  assert.ok(before - s.z > 20);
  run(s, 9, { kind: 'bird', down: true, floor: 12 });
  assert.deepEqual(s, { z: 12, vz: 0 });
});
