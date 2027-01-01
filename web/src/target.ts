// The house someone looked up: a warm glow around it and its address on a pin. House numbers come from the ends of each piece of
// street, so the spot is right to within a few houses, and the pin says so.
import { tiles } from './world.js';
import { hgt } from './tile-mesh.js';
import { glow, nearestBuilding } from './sold-homes.js';
import { mHere } from './materials.js';
const S = 512,
  FRONT = 14; // metres from the middle of the street to where a house usually starts
let target = null;
// at: [x, y, heading], on the street and turned towards the house.
export function aim(title, at) {
  clear();
  target = title
    ? {
        title: String(title).slice(0, 80),
        x: at[0] + Math.sin(at[2]) * FRONT,
        y: at[1] + Math.cos(at[2]) * FRONT,
        mesh: null,
        home: null,
      }
    : null;
}
function clear() {
  if (target?.mesh) {
    target.mesh.removeFromParent();
    target.mesh.geometry.dispose();
  }
}
// The building that was looked up, once it is there: {t, n, title}.
export const lookedUp = () =>
  target?.home && tiles.get(target.tile.i + '_' + target.tile.j) === target.tile
    ? { t: target.tile, n: target.home.n, title: target.title }
    : null;
// Called now and then: finds the building once its square is there. Returns the pin in the form listings.js draws.
export function targetNear(me) {
  if (!target) return [];
  const t = tiles.get(Math.floor(target.x / S) + '_' + Math.floor(target.y / S));
  if (!t?.g || !t.outlines) return [];
  const x = target.x - t.i * S,
    y = target.y - t.j * S;
  if (target.tile !== t) {
    target.tile = t;
    const n = nearestBuilding([x, y], t.outlines),
      ground = (a, b) => hgt(t, a, b);
    target.mesh = null;
    target.home = null;
    if (n >= 0) {
      const P = t.outlines[n],
        high = t.entries[n][0] / 10;
      target.home = {
        n,
        P,
        x: P.reduce((s, p) => s + p[0], 0) / P.length,
        y: P.reduce((s, p) => s + p[1], 0) / P.length,
        top: Math.max(...P.map((p) => ground(...p))) + high,
      };
      target.mesh = glow([{ P, high, strength: 1 }], ground, mHere);
      if (target.mesh) t.g.add(target.mesh);
    }
  }
  const h = target.home || { x, y, top: hgt(t, x, y) + 6 },
    X = t.i * S + h.x,
    Y = t.j * S + h.y;
  target.pin ??= {
    d: { kind: 'here', text: `${target.title}. House numbers are right to within a few houses` },
    price: target.title,
    more: 'about here',
  };
  Object.assign(target.pin.d, { x: X, y: Y });
  target.pin.z = Math.min(h.top + 2, hgt(t, x, y) + 16); // a pin on the roof of a tower would be out of sight
  return [{ o: target.pin, far: Math.hypot(X - me.x, Y - me.y) }];
}
