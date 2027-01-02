// The rider: bikes, controls, movement and the chase camera.
import type { Rider, Spot, Vec3 } from './types.ts';
import type { Kind } from './physics.ts';
import * as T from '../vendor/three.module.min.js';
import { tiles, at, index, passable, plain } from './world.ts';
import { toCome } from './county.ts';
import { ui, onConfig } from './config.ts';
import { fall, lift, onHill, ease, share, JUMP } from './physics.ts';
import { around, slide, roofUnder } from './walls.ts';
import { falcon } from './rides/falcon.ts';
import { ownCar } from './cars.ts';
import { typing } from './keys.ts';
import { press as presses } from './tap.ts';
interface Base {
  name: string;
  mph: number;
  top: number;
  run: number;
  hill: number;
  cam: Vec3;
}
interface Bird extends Base {
  kind: 'bird';
  cruise: number;
  dive: number;
}
export type Ride = Bird | (Base & { kind: Exclude<Kind, 'bird'> });
// top is metres per second; Shift multiplies it by run. hill is how much slopes matter. cam is distance back, height, and height looked at.
export const RIDES: Ride[] = [
  { name: 'Run', mph: 12, top: 5.4, run: 2, kind: 'feet', hill: 1.5, cam: [3.9, 2.15, 1.35] },
  { name: 'Bike', mph: 15, top: 6.7, run: 1.6, kind: 'wheels', hill: 3, cam: [5.2, 2.7, 1.5] },
  { name: 'E-bike', mph: 28, top: 12.5, run: 1.6, kind: 'wheels', hill: 1.2, cam: [5.2, 2.7, 1.5] },
  { name: 'Moto', mph: 60, top: 26.8, run: 1.6, kind: 'wheels', hill: 0, cam: [5.2, 2.7, 1.5] },
  { name: 'Car', mph: 70, top: 31.3, run: 1.4, kind: 'car', hill: 0, cam: [7.4, 3, 1.2] },
  { name: 'Rocket', mph: 150, top: 67, run: 1.6, kind: 'rocket', hill: 0, cam: [5.2, 2.7, 1.5] },
  // Everyone starts as the bunny. It hops at 100 mph on the ground and flies as fast as you choose, with gravity on or off.
  { name: 'Bunny', mph: 1000, top: 45, run: 2, kind: 'bunny', hill: 0, cam: [5.6, 2.9, 1.5] },
  // Walks on the ground, cruises at 90 mph and dives at 240, like a real peregrine.
  { name: 'Falcon', mph: 240, top: 3, cruise: 40, dive: 107, run: 1.4, kind: 'bird', hill: 0, cam: [5, 2.1, 1] },
];
export const DEFAULT = RIDES.findIndex((r) => r.kind === 'bunny');
let ride = RIDES[DEFAULT];
export const kind = () => ride.kind;
export const topMph = () => ride.mph;
// z is height above the ground, vz the true vertical speed. See physics.ts.
// floor is the roof they stand on, in metres above the ground, or 0.
// held keeps someone who opened a link to a spot in the air up there, until they first move.
export const me: Rider = { x: 0, y: 0, a: 0, v: 0, h: null, dist: 0, z: 0, vz: 0, floor: 0, held: false },
  keys: Record<string, boolean | undefined> = {},
  touch = { x: 0, d: 0 };
const FULL = 20; // metres above the ground where the bunny has all of its speed, with gravity on
function top() {
  const up = me.z - me.floor;
  if (ride.kind === 'bird') {
    if (up < 0.5) return ride.top;
    return keys.n ? ride.dive : ride.cruise;
  }
  // With gravity on the bunny gets faster all the way up. When all of it came at 8 m, the go of a hop came late, at its very top. This way a
  // hop leads as far as it did.
  if (ride.kind === 'bunny' && !ui.float) return ride.top + (ui.fast - ride.top) * Math.max(0, Math.min(1, up / FULL));
  if (up <= 8) return ride.top;
  if (ride.kind === 'rocket') return ui.air;
  return ride.kind === 'bunny' ? ui.fast : ride.top;
}
export const topSpeed = () => top() * (keys.x ? ride.run : 1);
export const bike = new T.Group();
{
  const blk = new T.MeshLambertMaterial({ color: '#1c1f22' }),
    red = new T.MeshLambertMaterial({ color: '#c22f2b' }),
    blu = new T.MeshLambertMaterial({ color: '#2b5f93' }),
    skin = new T.MeshLambertMaterial({ color: '#c99474' });
  const add = (g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number, rx = 0) => {
    const o = new T.Mesh(g, m);
    o.position.set(x, y, z);
    o.rotation.x = rx;
    bike.add(o);
    return o;
  };
  for (const z of [-0.55, 0.55]) add(new T.TorusGeometry(0.34, 0.035, 6, 24), blk, 0, 0.36, z).rotation.y = Math.PI / 2;
  add(new T.BoxGeometry(0.05, 0.05, 0.8), red, 0, 0.78, 0);
  add(new T.BoxGeometry(0.05, 0.6, 0.05), red, 0, 0.6, 0.22, 0.3);
  add(new T.BoxGeometry(0.05, 0.7, 0.05), red, 0, 0.65, -0.46, -0.25);
  add(new T.BoxGeometry(0.5, 0.04, 0.04), blk, 0, 1.02, -0.38);
  add(new T.CapsuleGeometry(0.17, 0.5, 4, 10), blu, 0, 1.32, 0.05, -0.45);
  add(new T.SphereGeometry(0.13, 12, 10), skin, 0, 1.78, -0.18);
  add(new T.SphereGeometry(0.155, 12, 8, 0, 7, 0, 1.6), red, 0, 1.81, -0.18);
  for (const x of [-0.1, 0.1]) add(new T.CapsuleGeometry(0.065, 0.6, 3, 8), blk, x, 0.75, 0.02, -0.35);
  for (const x of [-0.2, 0.2]) add(new T.CapsuleGeometry(0.045, 0.45, 3, 8), skin, x, 1.24, -0.24, 1);
}
// The rocket bike: long low body, fat tyres, side boosters, fins and flames that grow with speed.
const pedal = new T.Group(),
  rocket = new T.Group(),
  flames: T.Group[] = [];
pedal.add(...bike.children);
bike.add(pedal, rocket);
{
  const lam = (c: string, e?: string) => new T.MeshLambertMaterial({ color: c, emissive: e || '#000' }),
    red = lam('#d3222a'),
    dark = lam('#17191d'),
    steel = lam('#9aa3ad'),
    white = lam('#f1f1ec'),
    glow = lam('#ff8a1f', '#ff6a00'),
    cyan = lam('#7fe9ff', '#36cfff'),
    skin = lam('#2a2d33'),
    add = (g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const o = new T.Mesh(g, m);
      o.position.set(x, y, z);
      o.rotation.set(rx, ry, rz);
      rocket.add(o);
      return o;
    },
    H = Math.PI / 2;
  for (const z of [-1.05, 1]) {
    add(new T.TorusGeometry(0.33, 0.13, 10, 28), dark, 0, 0.45, z, 0, H);
    add(new T.CylinderGeometry(0.2, 0.2, 0.16, 20), steel, 0, 0.45, z, 0, 0, H);
    add(new T.TorusGeometry(0.24, 0.018, 6, 28), cyan, 0.1, 0.45, z, 0, H);
    add(new T.TorusGeometry(0.24, 0.018, 6, 28), cyan, -0.1, 0.45, z, 0, H);
  }
  const hull = add(new T.CapsuleGeometry(0.27, 1.35, 6, 18), red, 0, 0.78, -0.05, H);
  hull.scale.x = 0.85;
  add(new T.ConeGeometry(0.25, 0.75, 18), white, 0, 0.8, -1.2, -H);
  add(new T.BoxGeometry(0.06, 0.04, 1.5), white, 0, 1.05, -0.1);
  for (const s of [-1, 1]) {
    add(new T.CylinderGeometry(0.045, 0.045, 0.75, 8), steel, s * 0.17, 0.72, -1, 0.45);
    add(new T.CylinderGeometry(0.17, 0.17, 1.15, 18), steel, s * 0.42, 0.72, 0.55, H);
    add(new T.ConeGeometry(0.17, 0.4, 18), red, s * 0.42, 0.72, -0.22, -H);
    add(new T.CylinderGeometry(0.15, 0.21, 0.24, 18, 1, true), dark, s * 0.42, 0.72, 1.22, -H);
    add(new T.CylinderGeometry(0.14, 0.14, 0.02, 18), glow, s * 0.42, 0.72, 1.2, H);
    add(new T.BoxGeometry(0.5, 0.035, 0.4), red, s * 0.68, 0.72, 0.85, 0, s * -0.35);
    add(new T.BoxGeometry(0.025, 0.05, 0.55), cyan, s * 0.235, 0.92, -0.35);
    add(new T.BoxGeometry(0.24, 0.04, 0.05), dark, s * 0.24, 1.12, -0.72);
    const f = new T.Group();
    f.position.set(s * 0.42, 0.72, 1.32);
    const cones: [radius: number, length: number, colour: string, opacity: number][] = [
      [0.15, 1, '#ff7a1a', 0.55],
      [0.085, 0.62, '#fff0b0', 0.9],
    ];
    for (const [r, l, c, o] of cones) {
      const q = new T.Mesh(
        new T.ConeGeometry(r, l, 14, 1, true),
        new T.MeshBasicMaterial({
          color: c,
          transparent: true,
          opacity: o,
          depthWrite: false,
          side: T.DoubleSide,
          blending: T.AdditiveBlending,
        }),
      );
      q.rotation.x = H;
      q.position.z = l / 2;
      f.add(q);
    }
    rocket.add(f);
    flames.push(f);
  }
  add(new T.BoxGeometry(0.04, 0.6, 0.45), red, 0, 1.2, 0.82, -0.35);
  const glass = add(
    new T.SphereGeometry(0.24, 16, 10, 0, 7, 0, 1.5),
    new T.MeshLambertMaterial({ color: '#9fdcf0', transparent: true, opacity: 0.55 }),
    0,
    1.02,
    -0.82,
    -0.7,
  );
  glass.scale.set(0.9, 1.2, 0.8);
  add(new T.CapsuleGeometry(0.17, 0.5, 6, 12), skin, 0, 1.27, 0.02, -1.05);
  add(new T.SphereGeometry(0.17, 16, 12), red, 0, 1.5, -0.42);
  add(new T.BoxGeometry(0.24, 0.09, 0.1), dark, 0, 1.5, -0.55);
  for (const s of [-1, 1]) {
    add(new T.CapsuleGeometry(0.055, 0.45, 4, 8), skin, s * 0.22, 1.22, -0.47, 1.1);
    add(new T.CapsuleGeometry(0.08, 0.5, 4, 8), skin, s * 0.24, 0.92, 0.2, -0.9);
  }
}
const auto = ownCar();
bike.add(auto.g);
// The walker: limbs swing from the hips and shoulders, faster and wider when running.
const person = new T.Group(),
  limbs: [limb: T.Group, swing: number][] = [];
let stride = 0;
bike.add(person);
{
  const lam = (c: string) => new T.MeshLambertMaterial({ color: c }),
    skin = lam('#c99474'),
    shirt = lam('#2f6f8f'),
    jeans = lam('#2b3445'),
    shoe = lam('#e8e6df'),
    hair = lam('#3a2a20'),
    add = (to: T.Group, g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number) => {
      const o = new T.Mesh(g, m);
      o.position.set(x, y, z);
      to.add(o);
      return o;
    };
  const torso = add(person, new T.CapsuleGeometry(0.17, 0.36, 6, 14), shirt, 0, 1.18, 0);
  torso.scale.set(1.15, 1, 0.8);
  add(person, new T.CapsuleGeometry(0.15, 0.08, 4, 12), jeans, 0, 0.93, 0);
  add(person, new T.CylinderGeometry(0.055, 0.06, 0.1, 10), skin, 0, 1.5, 0);
  add(person, new T.SphereGeometry(0.12, 16, 12), skin, 0, 1.64, 0);
  add(person, new T.SphereGeometry(0.13, 16, 10, 0, 7, 0, 1.75), hair, 0, 1.665, 0.015);
  for (const s of [-1, 1]) {
    const leg = new T.Group();
    leg.position.set(s * 0.09, 0.9, 0);
    add(leg, new T.CapsuleGeometry(0.075, 0.62, 4, 10), jeans, 0, -0.4, 0);
    add(leg, new T.BoxGeometry(0.1, 0.08, 0.25), shoe, 0, -0.84, -0.05);
    const arm = new T.Group();
    arm.position.set(s * 0.24, 1.38, 0);
    add(arm, new T.CapsuleGeometry(0.05, 0.24, 4, 8), shirt, 0, -0.15, 0);
    add(arm, new T.CapsuleGeometry(0.042, 0.24, 4, 8), skin, 0, -0.42, -0.02);
    person.add(leg, arm);
    limbs.push([leg, s], [arm, -s * 0.8]);
  }
}
onConfig(({ build }) => {
  person.scale.set(build, 1, build);
  for (const part of person.children.slice(2, 5)) part.scale.set(1 / build, 1, 1 / build);
});
const swing = (dt: number) => {
  const v = Math.abs(me.v);
  stride += (me.v * dt * Math.PI * 2) / (1.35 + v * 0.28);
  const w = me.z - me.floor > 0.05 ? 0.5 : Math.min(0.95, v * 0.34);
  for (const [l, s] of limbs) l.rotation.x = Math.sin(stride) * w * s;
  person.position.y = -0.02 + Math.abs(Math.cos(stride)) * Math.min(0.06, v * 0.02);
  person.rotation.x = -Math.min(0.16, v * 0.03);
};
// The bunny of the logo: square, white, one ear shorter than the other. It hops on the ground and stretches out in the air.
const bunny = new T.Group(),
  hop = new T.Group(),
  ears: T.Group[] = [],
  feet4: [foot: T.Group, side: number][] = [];
let beat = 0;
bunny.add(hop);
bike.add(bunny);
{
  const lam = (c: string, e?: string) => new T.MeshLambertMaterial({ color: c, emissive: e || '#000' }),
    white = lam('#f4f4f1', '#2c2c2a'),
    soft = lam('#d9d8d2', '#1c1c1b'),
    ink = lam('#0a0a0a'),
    box = (to: T.Group, m: T.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const o = new T.Mesh(new T.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      to.add(o);
      return o;
    };
  box(hop, white, 0.8, 0.72, 1.05, 0, 0.66, 0.2);
  box(hop, white, 0.88, 0.74, 0.66, 0, 1.22, -0.5);
  box(hop, soft, 0.34, 0.34, 0.26, 0, 0.72, 0.82);
  for (const s of [-1, 1]) {
    box(hop, ink, 0.2, 0.24, 0.04, s * 0.22, 1.26, -0.84);
    const ear = new T.Group(),
      l = s < 0 ? 0.82 : 0.6;
    ear.position.set(s * 0.26, 1.56, -0.42);
    box(ear, white, 0.28, l, 0.2, 0, l / 2, 0);
    hop.add(ear);
    ears.push(ear);
    for (const [z, w] of [
      [-0.18, 0.24],
      [0.5, 0.3],
    ]) {
      const f = new T.Group();
      f.position.set(s * 0.27, 0.34, z);
      box(f, soft, w, 0.34, z > 0 ? 0.5 : 0.3, 0, -0.17, -0.05);
      hop.add(f);
      feet4.push([f, z > 0 ? 1 : -1]);
    }
  }
}
const bounce = (dt: number) => {
  const fast = Math.min(1, Math.abs(me.v) / 120),
    air = me.z - me.floor > 0.3;
  beat += dt * (air ? 3 : Math.min(14, 4 + Math.abs(me.v) * 0.5));
  const hopping = !air && Math.abs(me.v) > 0.4;
  hop.position.y = hopping ? Math.abs(Math.sin(beat)) * 0.45 : 0;
  hop.rotation.x = hopping ? Math.cos(beat * 2) * 0.12 : 0;
  hop.scale.set(1 - 0.1 * fast, 1 - 0.06 * fast, 1 + 0.3 * fast);
  for (const e of ears) e.rotation.x = (air ? 0.25 : 0) + fast * 1.05 + Math.sin(beat * 2) * 0.06;
  for (const [f, s] of feet4) {
    const step = hopping ? Math.sin(beat * 2) * 0.5 * s : 0;
    f.rotation.x = air ? -s * (0.5 + fast * 0.7) : step;
  }
};
const bird = falcon();
bike.add(bird.g);
const flicker = () => {
  const p = Math.min(1, Math.abs(me.v) / 60 + Math.max(0, me.vz) / 30);
  for (const f of flames) {
    const w = 0.7 + 0.5 * p;
    f.scale.set(w, w, 0.35 + 2.6 * p + Math.random() * (0.12 + 0.4 * p));
  }
};
export const pick = (i: number) => {
  ride = i in RIDES ? RIDES[i] : RIDES[0];
  pedal.visible = ride.kind === 'wheels';
  rocket.visible = ride.kind === 'rocket';
  person.visible = ride.kind === 'feet';
  auto.g.visible = ride.kind === 'car';
  bunny.visible = ride.kind === 'bunny';
  bird.g.visible = ride.kind === 'bird';
};
pick(DEFAULT);
const map: Record<string, string | undefined> = {
  ArrowUp: 'f',
  w: 'f',
  W: 'f',
  ArrowDown: 'b',
  s: 'b',
  S: 'b',
  ArrowLeft: 'l',
  a: 'l',
  A: 'l',
  ArrowRight: 'r',
  d: 'r',
  D: 'r',
  Shift: 'x',
  ' ': 'u',
  c: 'n',
  C: 'n',
};
// What is held down now, and what each of them does. Two can do the same, such as W and the arrow, and it ends with the last one. Keys are
// known by their place on the keyboard: with Shift or Option the same key has another name when it is let go.
const down = new Map<string, string>();
// How long a short press on jump still counts, in seconds: someone who presses it just before landing wants to jump again.
const SOON = 0.15;
let wish = 0;
function hold(what: string, k: string) {
  if (k === 'u' && !down.has(what)) wish = SOON;
  down.set(what, k);
  keys[k] = true;
}
function release(what: string) {
  const k = down.get(what);
  if (k === undefined) return false;
  down.delete(what);
  keys[k] = [...down.values()].includes(k);
  return true;
}
function releaseAll() {
  down.clear();
  wish = 0;
  for (const k in keys) keys[k] = false;
}
// The buttons on the screen of a phone.
export const press = (k: string, on: boolean) => {
  if (on) hold(`screen ${k}`, k);
  else release(`screen ${k}`);
};
const place = (e: KeyboardEvent) => e.code || e.key;
addEventListener('keydown', (e) => {
  // A Mac does not say that a key was let go while Command is held.
  if (e.key === 'Meta') releaseAll();
  if (typing(e) || e.metaKey || e.ctrlKey || document.querySelector('dialog[open]')) return;
  const k = map[e.key];
  if (!k) return;
  hold(place(e), k);
  e.preventDefault();
});
// Letting go always counts, also while typing, in a window, or on a control that keeps its keys to itself: so this one hears it first.
addEventListener(
  'keyup',
  (e) => {
    if (release(place(e))) e.preventDefault();
  },
  true,
);
// Press and hold to go, drag to steer. A short press that stays put is a tap: aim(x, y) says what was under it as it began, since the
// rider may be moving, and tapped() gets that.
const finger = presses();
addEventListener('blur', () => {
  releaseAll();
  finger.drop();
  touch.d = 0;
});
export function controls<Under>(
  canvas: HTMLElement,
  aim: (x: number, y: number) => Under,
  tapped: (under: Under) => void,
) {
  let under: Under | undefined;
  canvas.onpointerdown = (e) => {
    const on = document.activeElement;
    if (on instanceof HTMLElement || on instanceof SVGElement) on.blur();
    if (!finger.down(e, e.timeStamp)) return;
    under = aim(e.clientX, e.clientY);
    touch.x = e.clientX;
    touch.d = 0;
  };
  // While its menu is open a browser does not say that the button was let go.
  canvas.oncontextmenu = (e) => {
    e.preventDefault();
  };
  addEventListener('pointermove', (e) => {
    finger.move(e);
    if (finger.mine(e))
      touch.d = finger.drives(performance.now()) ? Math.max(-1, Math.min(1, (e.clientX - touch.x) / 90)) : 0;
  });
  for (const n of ['pointerup', 'pointercancel'] as const)
    addEventListener(n, (e) => {
      if (finger.mine(e)) touch.d = 0;
      if (finger.up(e, e.timeStamp) && under !== undefined) tapped(under);
    });
}
export function jump(n: string) {
  const streets: Record<string, Spot | undefined> = index().streets,
    s = streets[n];
  if (!s) return false;
  [me.x, me.y, me.a = 0] = s;
  me.v = me.vz = me.z = 0;
  me.h = null;
  return true;
}
const calm = 'matchMedia' in globalThis ? matchMedia('(prefers-reduced-motion: reduce)') : null; // Node has none
// How many steps, hops or beats of the wings there were, and how hard: what is heard has to fit what is seen, see sound/riding.ts.
export const gait = { n: 0, hard: 1 };
let slope = 0;
const inAir = () => me.z - me.floor > 0.3,
  toOne = (v: number) => Math.max(-1, Math.min(1, v));
// The same for the bunny pushing off, up to its speed on the ground.
const PUSH = 9;
// How quickly a ride gets to the speed asked for, as a share of the difference each second. f: 1 to go, -1 to brake, 0 to roll.
function quickness(f: number) {
  if (ride.kind === 'bunny') return 2.5;
  if (ride.kind === 'bird') return 1.6;
  if (ride.kind === 'feet') return 6;
  if (f < 0) return 3;
  if (f) return Math.max(0.45, 1.1 - ride.top / 90);
  return inAir() ? 0.25 : 0.8;
}
function speedUp(dt: number, drag: boolean) {
  const f = (keys.f || drag ? 1 : 0) - (keys.b ? 1 : 0),
    back = f < 0 ? -Math.min(6, ride.top * 1.2) : 0,
    aim = f > 0 ? topSpeed() * (inAir() ? 1 : onHill(slope, ride.hill)) : back;
  // The bunny pushes off: it is at its speed on the ground in a moment. Only what goes beyond that, and stopping, takes its time.
  const near = Math.max(-ride.top, Math.min(ride.top, aim)) - me.v,
    push = ride.kind === 'bunny' && f * me.v >= 0 && f * near > 0 ? near * share(PUSH, dt) : 0,
    gain = (aim - me.v) * share(quickness(f), dt);
  me.v += Math.abs(push) > Math.abs(gain) ? push : gain;
}
// How hard they steer, and turns the rider by it.
function steer(dt: number) {
  const tr = ((keys.r ? 1 : 0) - (keys.l ? 1 : 0) + (touch.d || 0)) * ui.turn,
    grip = ride.kind === 'car' ? toOne(me.v / 6) * 0.6 : 1;
  me.a += tr * grip * dt * (2.8 - 1.2 * Math.min(1, Math.abs(me.v) / 50)); // radians per second: quick when slow, steadier when fast
  return tr;
}
// Whether buildings stop the rider. Not someone who opened a link to a spot in the air, and not before the ground is known.
export const solid = () => ui.walls && !me.held && me.h !== null;
// Moves the rider over the ground. Returns the buildings close by, none when nothing is solid.
function advance(dt: number) {
  let nx = me.x + Math.sin(me.a) * me.v * dt,
    ny = me.y + Math.cos(me.a) * me.v * dt;
  // A wall takes the speed that went into it.
  const list = solid() ? around(tiles, me.x, me.y, nx, ny) : [];
  if (list.length && me.h !== null) {
    const want = Math.hypot(nx - me.x, ny - me.y);
    [nx, ny] = slide([me.x, me.y], [nx, ny], list, me.h + me.z);
    if (want > 1e-6) me.v += (me.v * Math.min(1, Math.hypot(nx - me.x, ny - me.y) / want) - me.v) * share(8, dt);
  }
  // Where a square is still to come they ride over the plain land, see horizon.ts.
  if (at(nx, ny) !== null || passable(nx, ny)) {
    me.dist += Math.hypot(nx - me.x, ny - me.y);
    me.x = nx;
    me.y = ny;
  } else if (!toCome(nx, ny)) me.v = 0;
  return list;
}
// The ground at a spot, be it plain. null where there is none yet.
const ground = (x: number, y: number) => at(x, y) ?? plain.height?.(x, y) ?? null;
// How much higher they are kept than the ground would have them. When a square takes the place of the plain land, or that is laid again, the
// ground under them is another one from one frame to the next. This keeps them where they are, and then goes away.
let slip = 0;
const last: { x: number; y: number; h: number | null } = { x: 0, y: 0, h: null };
// Follows the ground. Returns how fast it goes up, in metres a second.
function follow(dt: number) {
  const h = ground(me.x, me.y),
    old = me.h,
    // By how much the ground itself went up since the last frame, where they were then.
    before = last.h,
    moved = before === null ? 0 : (ground(last.x, last.y) ?? before) - before;
  last.x = me.x;
  last.y = me.y;
  last.h = h;
  if (h === null) return 0;
  if (old === null) {
    slip = 0;
    me.h = h;
    return 0;
  }
  // Ground where there was none a moment ago is taken as it is.
  const was = before === null ? h : old - slip + moved,
    hill = was + (h - was) * Math.min(1, dt * 10);
  slip = ease(old - was, dt, me.z);
  me.h = hill + slip;
  return dt ? Math.min(30, Math.max(-30, (hill - was) / dt)) : 0;
}
// Whether they want up in this frame. A short press counts too, even one that began and ended between two frames.
function upNow(hover: boolean) {
  const jumps = JUMP[ride.kind] && !(hover && ride.kind === 'bunny'),
    up = !!keys.u || (jumps ? wish > 0 : wish === SOON);
  if (!jumps || (up && me.z <= me.floor)) wish = 0;
  return up;
}
// Follows the ground, and then goes up or down. Returns the height of the ground.
function rise(dt: number, list: ReturnType<typeof around>) {
  const old = me.h,
    up = follow(dt),
    H = me.h ?? 300;
  slope += ((Math.abs(me.v) > 0.5 ? up / me.v : 0) - slope) * Math.min(1, dt * 4);
  // At high speed over a hill the ground can fall away by more than a step in one frame, and the roof must still hold.
  const roof = list.length ? roofUnder(me.x, me.y, list, Math.max(H, old ?? H) + me.z) : null;
  me.floor = roof === null ? 0 : Math.max(0, roof - H);
  const hover = (ride.kind === 'bunny' ? ui.float : ui.hover) || me.held;
  fall(me, dt, {
    rise: up,
    floor: me.floor,
    up: upNow(hover),
    down: keys.n,
    kind: ride.kind,
    climb: ui.climb,
    hover,
    pull: ui.gravity,
  });
  return H;
}
// Wheels, legs, wings and flames. turn: how hard they steer.
function animate(dt: number, turn: number) {
  if (rocket.visible) flicker();
  if (ride.kind === 'car') auto.brake(!!keys.b);
  if (ride.kind === 'feet') {
    swing(dt);
    gait.n = stride / Math.PI + 0.5;
  }
  if (bunny.visible) {
    bounce(dt);
    gait.n = beat / Math.PI;
  }
  if (bird.g.visible) gait.hard = bird.move(dt, { v: me.v, vz: me.vz, air: inAir(), dive: !!keys.n, turn }, gait);
}
// How far the front points up: along the hill, or with the fall in the air. On foot and on a roof it stays level.
function tiltNow() {
  if (ride.kind === 'feet' || me.floor) return 0;
  return me.z > 0.3 ? Math.max(-0.5, Math.min(0.5, me.vz * 0.012)) : Math.max(-0.35, Math.min(0.35, Math.atan(slope)));
}
// Puts the ride on the ground at H. Returns how much higher it has to be so that no part sinks into a hill.
function stand(dt: number, H: number, turn: number) {
  bike.position.set(me.x, H + 0.16 + me.z, -me.y);
  bike.rotation.set(
    bike.rotation.x + (tiltNow() - bike.rotation.x) * Math.min(1, dt * 8),
    -me.a,
    ride.kind === 'feet' || ride.kind === 'car' ? 0 : -turn * 0.18 * Math.min(1, me.v / 6),
    'YXZ',
  );
  const raise =
    me.z < 30
      ? lift(bike.position.y, bike.rotation.x, (d) => ground(me.x + Math.sin(me.a) * d, me.y + Math.cos(me.a) * d))
      : 0;
  bike.position.y += raise;
  return raise;
}
// The camera behind the rider. H: the ground, base: what the ride stands on.
let wide = 0; // how much wider the view is than at rest. It follows the speed softly, so that a quick start does not jerk it
function chase(dt: number, cam: T.PerspectiveCamera, H: number, base: number) {
  const [d, hi, look] = ride.cam,
    bx = me.x - Math.sin(me.a) * d,
    by = me.y - Math.cos(me.a) * d;
  cam.position.set(bx, Math.max(base + me.z, ground(bx, by) ?? H) + hi + me.z * 0.012, -by);
  cam.lookAt(me.x + Math.sin(me.a) * 8, base + look + me.z - Math.min(2.2, me.z * 0.03), -(me.y + Math.cos(me.a) * 8));
  // High up, a farther near plane keeps road paint and kerbs from flickering through each other. A wider view adds a sense of speed.
  wide += ((calm?.matches ? 0 : Math.min(20, Math.abs(me.v) * 0.09)) - wide) * share(5.5, dt);
  const near = 0.4 + Math.min(2, me.z * 0.05),
    fov = 62 + wide;
  if (Math.abs(near - cam.near) > 0.02 || Math.abs(fov - cam.fov) > 0.1) {
    cam.near = near;
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }
}
export function step(dt: number, cam: T.PerspectiveCamera) {
  const drag = finger.drives(performance.now());
  if (me.held && (drag || keys.f || keys.b || keys.u || keys.n || wish)) me.held = false;
  speedUp(dt, drag);
  const turn = steer(dt),
    H = rise(dt, advance(dt));
  if (wish) wish = Math.max(0, wish - dt);
  animate(dt, turn);
  chase(dt, cam, H, H + stand(dt, H, turn));
}
