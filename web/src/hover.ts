// A light outline around the home under the mouse, so people see that it can be clicked. It follows the mouse and not the ride: with the
// mouse at rest it fades, so flying past does not light up one home after another. Loaded with the first move of a mouse.
import * as T from '../vendor/three.module.min.js';
import { S, hgt } from './tile-mesh.ts';
export const REST = 1500,
  FADE = 500,
  EVERY = 70,
  MOVED = 3; // ms at rest before it fades, ms to fade, ms between two looks, pixels that count as a move
// When to look again and how bright to be. Browsers report a mouse now and then that has not moved, so small moves don't count.
export function attention() {
  let x = -1e9,
    y = 0,
    moved = -1e9,
    asked = -1e9,
    fresh = false;
  return {
    move(X, Y, now) {
      if (Math.hypot(X - x, Y - y) < MOVED) return;
      x = X;
      y = Y;
      moved = now;
      fresh = true;
    },
    leave() {
      moved = -1e9;
      fresh = false;
    },
    ask(now) {
      if (!fresh || now - asked < EVERY) return null;
      asked = now;
      fresh = false;
      return [x, y];
    },
    bright: (now) => Math.max(0, Math.min(1, 1 - (now - moved - REST) / FADE)),
  };
}
// The edges of a building: along the roof, down the corners and along the ground, just outside the walls.
export function edges({ t, P, top }) {
  const p = [];
  let turn = 0;
  P.forEach(([x, y], i) => {
    const [u, v] = P[(i + 1) % P.length];
    turn += x * v - u * y;
  });
  const s = turn > 0 ? 1 : -1,
    n = P.length,
    way = (i) => {
      const [x, y] = P[(i + n) % n],
        [u, v] = P[(i + 1 + n) % n],
        l = Math.hypot(u - x, v - y) || 1;
      return [(u - x) / l, (v - y) / l];
    };
  const out = P.map(([x, y], i) => {
    const a = way(i - 1),
      b = way(i);
    return [
      x + (a[1] + b[1]) * s * 0.1,
      y - (a[0] + b[0]) * s * 0.1,
      hgt(t, x, y) + 0.15,
      a[0] * b[0] + a[1] * b[1] < 0.96,
    ];
  });
  out.forEach(([x, y, g, corner], i) => {
    const [u, v, h] = out[(i + 1) % n];
    p.push(x, top + 0.1, -y, u, top + 0.1, -v, x, g, -y, u, h, -v);
    if (corner) p.push(x, g, -y, x, top + 0.1, -y);
  });
  return p;
}
export function hover({ canvas, scene, sight, card }) {
  const look = attention(),
    mat = new T.LineBasicMaterial({ color: '#fff3cf', transparent: true, depthWrite: false }),
    skin = new T.MeshBasicMaterial({ color: '#fff3cf', transparent: true, depthWrite: false, side: T.DoubleSide });
  let on = null,
    shape = null;
  const clear = () => {
    shape?.removeFromParent();
    shape?.traverse((o) => o.geometry?.dispose());
    shape = on = null;
    canvas.style.cursor = '';
  };
  const light = (q) => {
    clear();
    on = q;
    const p = edges(q),
      walls = [];
    for (let i = 0, n = 0; n < q.P.length; n++) {
      const a = p.slice(i, i + 12);
      i += 12;
      walls.push(
        ...a.slice(0, 3),
        ...a.slice(3, 6),
        ...a.slice(9, 12),
        ...a.slice(0, 3),
        ...a.slice(9, 12),
        ...a.slice(6, 9),
      );
      if (
        p[i] === a[6] &&
        p[i + 2] === a[8] &&
        p[i + 3] === a[0] &&
        p[i + 5] === a[2] &&
        p[i + 1] === a[7] &&
        p[i + 4] === a[1]
      )
        i += 6;
    }
    const geo = (v) => {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
      return g;
    };
    shape = new T.Group();
    shape.add(new T.LineSegments(geo(p), mat), new T.Mesh(geo(walls), skin));
    shape.children.forEach((o) => (o.renderOrder = 3));
    shape.position.set(q.t.i * S, 0, -q.t.j * S);
    scene.add(shape);
    canvas.style.cursor = 'pointer';
  };
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (e.buttons) look.leave();
    else look.move(e.clientX, e.clientY, performance.now());
  });
  canvas.addEventListener('pointerleave', () => look.leave());
  canvas.addEventListener('pointerdown', () => look.leave());
  // Once a frame.
  return {
    move: (x, y) => look.move(x, y, performance.now()),
    on: () => on,
    frame(now = performance.now()) {
      const at = look.ask(now);
      if (at) {
        const q = card.under(sight(...at));
        if (!q || q.id === card.shown()?.id) clear();
        else if (q.id !== on?.id) light(q);
      }
      if (!on) return;
      const b = look.bright(now);
      if (!b || !on.t.g?.parent) return clear();
      mat.opacity = b;
      skin.opacity = 0.2 * b;
    },
  };
}
