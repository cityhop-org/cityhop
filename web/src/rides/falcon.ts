// A peregrine falcon, in the same square style as the bunny. It flaps to climb, holds its wings out to glide and folds them to dive.
import * as T from '../../vendor/three.module.min.js';
interface Flying {
  air: boolean;
  v: number;
  vz: number;
  dive: boolean;
}
// How far the wings are folded (0 out, 1 in) and how hard they beat (0 to 1).
export function wings({ air, v, vz, dive }: Flying) {
  if (!air) return { fold: 0.92, beat: 0 };
  if (dive) return { fold: 0.8, beat: 0 };
  const level = v < 12 ? 0.7 : 0.12;
  return { fold: 0.06, beat: vz > 1 ? 1 : level };
}
export function falcon() {
  const g = new T.Group(),
    body = new T.Group(),
    lam = (c: string) => new T.MeshLambertMaterial({ color: c }),
    slate = lam('#4c5d70'),
    dark = lam('#242d38'),
    cream = lam('#efe6d2'),
    bar = lam('#6d6558'),
    gold = lam('#f0b429'),
    ink = lam('#0a0a0a');
  g.add(body);
  const box = (to: T.Group, m: T.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const o = new T.Mesh(new T.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    to.add(o);
    return o;
  };
  box(body, slate, 0.5, 0.26, 1.05, 0, 0.78, 0.05);
  box(body, cream, 0.46, 0.22, 0.9, 0, 0.58, 0);
  for (const z of [-0.25, 0, 0.25]) box(body, bar, 0.47, 0.04, 0.05, 0, 0.52, z);
  box(body, dark, 0.42, 0.36, 0.42, 0, 0.9, -0.66);
  box(body, cream, 0.34, 0.12, 0.3, 0, 0.74, -0.7);
  box(body, gold, 0.14, 0.12, 0.16, 0, 0.84, -0.93);
  box(body, ink, 0.08, 0.1, 0.08, 0, 0.77, -1);
  for (const s of [-1, 1]) {
    box(body, gold, 0.03, 0.13, 0.13, s * 0.215, 0.92, -0.74);
    box(body, ink, 0.035, 0.08, 0.08, s * 0.22, 0.92, -0.75);
  }
  const tail = new T.Group();
  tail.position.set(0, 0.78, 0.55);
  box(tail, slate, 0.36, 0.07, 0.55, 0, 0, 0.26);
  box(tail, dark, 0.38, 0.075, 0.1, 0, 0, 0.46);
  body.add(tail);
  const legs = new T.Group();
  for (const s of [-1, 1]) {
    box(legs, cream, 0.12, 0.22, 0.14, s * 0.14, 0.36, 0.1);
    box(legs, gold, 0.1, 0.24, 0.1, s * 0.14, 0.14, 0.08);
    box(legs, gold, 0.16, 0.06, 0.26, s * 0.14, 0.03, 0.02);
  }
  body.add(legs);
  // Each wing bends in two places: at the shoulder and half way out.
  const arms = [-1, 1].map((s) => {
    const inner = new T.Group(),
      outer = new T.Group();
    inner.position.set(s * 0.24, 0.84, -0.16);
    box(inner, slate, 0.72, 0.08, 0.56, s * 0.36, 0, 0.08);
    box(inner, dark, 0.72, 0.07, 0.12, s * 0.36, -0.005, 0.4);
    outer.position.set(s * 0.72, 0, 0);
    box(outer, slate, 0.62, 0.06, 0.42, s * 0.31, 0, 0.04);
    box(outer, dark, 0.3, 0.065, 0.34, s * 0.72, 0, 0.08);
    inner.add(outer);
    body.add(inner);
    return { s, inner, outer };
  });
  let fold = 0.92,
    beat = 0,
    t = 0;
  return {
    g,
    // Counts its beats in `gait`, and says how hard they are.
    move(dt: number, at: Flying & { turn: number }, gait?: { n: number }) {
      const want = wings(at),
        k = Math.min(1, dt * 7);
      fold += (want.fold - fold) * k;
      beat += (want.beat - beat) * k;
      t += dt * (5 + 9 * beat);
      const up = Math.sin(t) * beat * 0.75,
        tip = Math.sin(t - 0.9) * beat * 0.6;
      for (const { s, inner, outer } of arms) {
        inner.rotation.set(0, -s * fold * 1.52, s * (up + 0.1 - fold * 0.2));
        outer.rotation.set(0, -s * fold * 0.1, s * (tip - 0.06));
      }
      legs.rotation.x = at.air ? 1.25 : 0;
      legs.position.set(0, at.air ? 0.28 : 0, at.air ? 0.12 : 0);
      tail.scale.x = at.air && !at.dive ? 1.35 : 1;
      body.position.y = at.air
        ? -Math.sin(t) * beat * 0.08
        : Math.abs(Math.sin(t * 1.5)) * Math.min(0.08, Math.abs(at.v) * 0.03);
      body.rotation.z = -at.turn * 0.28;
      if (gait) gait.n = t / (2 * Math.PI) - 0.25;
      return beat;
    },
  };
}
