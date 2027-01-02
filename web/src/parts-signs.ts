// The name of a tower hangs at the top of the block we draw. Where the real one is slimmer up there, see parts.ts, its name would hang in the
// air. So a sign of a building in parts stays only where one of its parts has a wall behind it.
import type { Point, Tile, Wall } from './types.ts';
import { inside } from './buildings/footprint.ts';
import { ends } from './buildings/signs.ts';
import { S } from './tile-mesh.ts';
const BEHIND = 1.2, // metres from a sign to what it hangs on: it stands a little in front, and a part can lie a little back
  CORNERS = 4; // of a board, or of one plain letter
export function unhang(t: Tile) {
  const { parts, outlines, signs } = t,
    p = signs?.geometry.attributes.position,
    way = signs?.geometry.attributes.normal;
  if (!parts || !outlines || !p || !way || t.rehang) return;
  const all = [...parts.of.values()].flatMap((q) => q.walls),
    gone = [...parts.of.keys(), ...parts.also].flatMap((n): Point[][] => (outlines[n] ? [outlines[n]] : [])),
    holds = (w: Wall, x: number, y: number, z: number) =>
      (w.low ?? -Infinity) <= z && w.top >= z && inside(w.P, x + t.i * S, y + t.j * S),
    old = p.array.slice();
  let some = false,
    i = 0;
  for (const end of ends.get(signs.geometry) ?? []) {
    const from = i,
      far = end - CORNERS + 2, // the corner across from the first one
      x = (p.getX(from) + p.getX(far)) / 2 - way.getX(from) * BEHIND,
      y = -(p.getZ(from) + p.getZ(far)) / 2 + way.getZ(from) * BEHIND,
      z = (p.getY(from) + p.getY(far)) / 2;
    i = end;
    if (!gone.some((P) => inside(P, x, y)) || all.some((w) => holds(w, x, y, z))) continue;
    for (let n = from; n < end; n++) {
      const first = n - (n % CORNERS);
      p.setXYZ(n, p.getX(first), p.getY(first), p.getZ(first));
    }
    some = true;
  }
  if (!some) return;
  p.needsUpdate = true;
  t.rehang = () => {
    p.array.set(old);
    p.needsUpdate = true;
    t.rehang = undefined;
  };
}
