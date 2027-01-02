// The controls with the real rider, a made-up flat land and a clock of our own: how soon a ride gets going, what a key does, and that
// none of them sticks.
import './fake-canvas.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
const heard = [];
globalThis.addEventListener = (type, f, capture = false) => heard.push({ type, f, capture });
document.querySelector = () => null;
document.activeElement = null;
globalThis.Element = class {};
globalThis.HTMLElement = globalThis.SVGElement = Element;
globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;
globalThis.fetch = async () => ({ ok: false });
const { step, me, keys, pick, press, controls, touch, RIDES, DEFAULT } = await import('../../web/src/rider.ts'),
  { setConfig, resetConfig } = await import('../../web/src/config.ts'),
  { tiles } = await import('../../web/src/world.ts'),
  { PerspectiveCamera } = await import('../../web/vendor/three.module.min.js');
for (let i = -1; i < 4; i++)
  for (let j = -1; j < 40; j++)
    tiles.set(`${i}_${j}`, { i, j, H: new Float32Array(1089).fill(5), g: {}, entries: [], outlines: [], lines: [] });
const cam = new PerspectiveCamera(62),
  canvas = {};
controls(
  canvas,
  () => null,
  () => {},
);
const tell = (type, e = {}) => {
    const event = { target: null, timeStamp: 0, preventDefault() {}, ...e };
    for (const h of heard) if (h.type === type) h.f(event);
  },
  key = (key, code = key, more = {}) => ({ key, code, ...more }),
  W = key('w', 'KeyW'),
  UP = key('ArrowUp'),
  SPACE = key(' ', 'Space');
// A text field that has the focus.
const field = Object.assign(new Element(), { matches: () => true });
const play = (seconds, hz = 60, each = () => {}) => {
  for (let i = 0; i < Math.round(seconds * hz); i++) {
    step(1 / hz, cam);
    each((i + 1) / hz);
  }
};
const ready = (kind = 'bunny') => {
  tell('blur');
  pick(RIDES.findIndex((r) => r.kind === kind));
  Object.assign(me, { x: 100, y: 100, a: 0, v: 0, z: 0, vz: 0, h: null, floor: 0, held: false });
  play(3);
};
beforeEach(() => {
  resetConfig();
  ready();
});
// Seconds until a ride is this fast.
const until = (speed, hz = 240) => {
  let at = Infinity;
  play(4, hz, (t) => {
    if (me.v >= speed) at = Math.min(at, t);
  });
  return at;
};

test('the bunny gets going at once: on the ground, with a jump, and in the air, with gravity and without', () => {
  const half = RIDES[DEFAULT].top / 2;
  for (const float of [false, true])
    for (const when of ['ground', 'with', 'after', 'before']) {
      setConfig({ float });
      ready();
      if (when === 'before') {
        tell('keydown', W);
        tell('keydown', SPACE);
      } else {
        if (when !== 'ground') tell('keydown', SPACE);
        if (when === 'after') play(0.2, 240);
        tell('keydown', W);
      }
      const t = until(half);
      assert.ok(t < 0.1, `gravity ${!float}, ${when}: ${t} s`);
    }
});
test('a hop gets faster from its start, not all at once at its top, and leads about as far as before', () => {
  tell('keydown', SPACE);
  tell('keydown', W);
  play(0.05, 240);
  tell('keyup', SPACE);
  const speeds = [];
  let most = 0,
    old = me.v;
  play(1.35, 240, () => {
    speeds.push(me.v);
    most = Math.max(most, (me.v - old) * 240);
    old = me.v;
  });
  assert.ok(speeds[Math.round(0.35 * 240)] > 60, `${speeds[Math.round(0.35 * 240)]} m/s after 0.4 s`);
  assert.ok(most < 420, `no kick on the way: ${most} m/s2`);
  assert.ok(me.y - 100 > 150 && me.y - 100 < 200, `${me.y - 100} m`);
});
test('the others keep their character: a car takes its time', () => {
  const took = {};
  for (const [i, r] of RIDES.entries()) {
    pick(i);
    Object.assign(me, { x: 100, y: 100, v: 0, z: 0, vz: 0 });
    tell('keydown', W);
    took[r.name] = until(r.top / 2);
    tell('keyup', W);
  }
  assert.ok(took.Run < 0.15, `${took.Run}`);
  assert.ok(took.Car > 0.8 && took.Rocket > 1.2 && took.Bike > 0.5, JSON.stringify(took));
});
test('top speeds stay as they were', () => {
  tell('keydown', W);
  play(3);
  assert.ok(Math.abs(me.v - 45) < 0.1);
  tell('keydown', key('Shift', 'ShiftLeft'));
  play(3);
  assert.ok(Math.abs(me.v - 90) < 0.2);
  tell('keyup', key('Shift', 'ShiftLeft'));
  setConfig({ float: true });
  me.z = 30;
  play(4);
  assert.ok(Math.abs(me.v - 447) < 0.5);
});
test('the same ride at 30, 60 and 120 frames a second', () => {
  for (const { kind } of RIDES) {
    const ends = [30, 60, 120].map((hz) => {
      ready(kind);
      tell('keydown', SPACE);
      tell('keydown', W);
      play(0.1, hz);
      tell('keyup', SPACE);
      let high = 0;
      play(1.1, hz, () => (high = Math.max(high, me.z)));
      tell('keyup', W);
      play(0.5, hz);
      return [me.v, me.y - 100, high];
    });
    for (const n of [0, 1, 2]) {
      const all = ends.map((e) => e[n]),
        off = Math.max(...all) - Math.min(...all);
      assert.ok(off < 0.35 + Math.max(...all) * 0.06, `${kind}: ${all}`);
    }
  }
});
test('a jump is as high with few frames a second as with many', () => {
  const tops = [20, 30, 60, 120].map((hz) => {
    ready();
    tell('keydown', SPACE);
    let high = 0;
    play(1, hz, () => (high = Math.max(high, me.z)));
    return high;
  });
  assert.ok(Math.max(...tops) - Math.min(...tops) < 0.15, `${tops}`);
});
test('the view gets wider softly, and the camera stays as far behind', () => {
  let old = cam.fov,
    most = 0;
  tell('keydown', W);
  play(2, 60, () => {
    most = Math.max(most, Math.abs(cam.fov - old) * 60);
    old = cam.fov;
    assert.ok(Math.abs(me.y + cam.position.z - 5.6) < 1e-6);
  });
  assert.ok(most < 14, `${most} degrees a second`);
  assert.ok(Math.abs(cam.fov - 66.05) < 0.15, `${cam.fov}`);
});
test('a short press on jump counts, even between two frames', () => {
  tell('keydown', SPACE);
  tell('keyup', SPACE);
  play(0.1);
  assert.ok(me.z > 1, `${me.z}`);
});
test('jump pressed a moment before landing works, once, and long before it does not', () => {
  const jumpAt = (left) => {
    ready();
    Object.assign(me, { z: 3, vz: -10 });
    while (me.z > left) step(1 / 120, cam);
    tell('keydown', SPACE);
    tell('keyup', SPACE);
    let jumps = 0,
      old = me.vz;
    play(3, 120, () => {
      if (me.vz > 15 && old <= 15) jumps++; // more than a hard landing bounces
      old = me.vz;
    });
    return jumps;
  };
  assert.equal(jumpAt(1), 1);
  assert.equal(jumpAt(2.9), 0);
});
test('two keys for the same thing: it ends with the last one', () => {
  tell('keydown', W);
  tell('keydown', UP);
  tell('keyup', UP);
  assert.equal(keys.f, true);
  tell('keyup', W);
  assert.equal(keys.f, false);
  press('u', true);
  tell('keydown', SPACE);
  press('u', false);
  assert.equal(keys.u, true, 'the button on the screen and Space');
  tell('keyup', SPACE);
  assert.equal(keys.u, false);
});
test('several keys at once: faster, turning and jumping, and the opposite ones cancel', () => {
  for (const k of [W, key('Shift', 'ShiftLeft'), key('D', 'KeyD'), SPACE]) tell('keydown', k);
  play(0.3);
  assert.ok(me.v > 45 && me.a > 0.3 && me.z > 2, `${me.v} ${me.a} ${me.z}`);
  ready();
  for (const k of [W, key('s', 'KeyS'), key('a', 'KeyA'), key('d', 'KeyD')]) tell('keydown', k);
  play(0.5);
  assert.ok(Math.abs(me.v) < 1e-9 && me.a === 0);
});
test('back goes back, and braking is at once', () => {
  tell('keydown', key('s', 'KeyS'));
  play(0.2);
  assert.ok(me.v < -3, `${me.v}`);
  tell('keyup', key('s', 'KeyS'));
  tell('keydown', W);
  play(1);
  tell('keyup', W);
  const v = me.v;
  tell('keydown', key('s', 'KeyS'));
  step(1 / 60, cam);
  assert.ok(me.v < v - 1);
});
test('no key sticks: let go while typing, with another name, with Command held, or in another window', () => {
  const stuck = (name, end) => {
    tell('keydown', W);
    assert.equal(keys.f, true, name);
    end();
    assert.equal(keys.f, false, name);
  };
  stuck('typing', () => tell('keyup', { ...W, target: field }));
  stuck('Option gives it another name', () => tell('keyup', key('∑', 'KeyW', { altKey: true })));
  stuck('Command', () => tell('keydown', key('Meta', 'MetaLeft', { metaKey: true })));
  stuck('another window', () => tell('blur'));
  document.querySelector = () => ({});
  tell('keydown', W);
  assert.equal(keys.f, false, 'a window over the city has the keys');
  document.querySelector = () => null;
  stuck('a window', () => {
    document.querySelector = () => ({});
    tell('keyup', W);
    document.querySelector = () => null;
  });
});
test('a control that keeps a key to itself does not hide that it was let go', () => {
  const up = heard.filter((h) => h.type === 'keyup');
  assert.ok(up.length && up.every((h) => h.capture === true));
});
test('a finger drives and steers, and is let go when another window comes', () => {
  const at = (x) => ({ pointerId: 1, clientX: x, clientY: 0, button: 0 });
  canvas.onpointerdown({ ...at(100), timeStamp: performance.now() });
  tell('pointermove', at(145));
  play(0.2);
  assert.ok(me.v > 20 && me.a > 0 && touch.d === 0.5);
  tell('blur');
  const { v, a } = me;
  play(0.2);
  assert.ok(me.v < v && me.a === a);
});
test('nobody jumps by themselves when the first frame has a time from before the start', () => {
  step(-0.3, cam);
  play(0.3, 60, () => assert.equal(me.z, 0));
});
