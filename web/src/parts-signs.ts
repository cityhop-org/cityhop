// The name of a tower hangs at the top of the block we draw. Where the real one is slimmer up there, see parts.ts, its name would hang in the
// air. So a sign of a building in parts stays only where one of its parts has a wall behind it.
import type { Point, Tile, Wall } from './types.ts';
import { inside } from './buildings/footprint.ts';
import { S } from './tile-mesh.ts';
const BEHIND = 1.2, // metres from a sign to what it hangs on: it stands a little in front, and a part can lie a little back
  CORNERS = 4;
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
  let some = false;
  for (let i = 0; i + CORNERS <= p.count; i += CORNERS) {
    const x = (p.getX(i) + p.getX(i + 2)) / 2 - way.getX(i) * BEHIND,
      y = -(p.getZ(i) + p.getZ(i + 2)) / 2 + way.getZ(i) * BEHIND,
      z = (p.getY(i) + p.getY(i + 2)) / 2;
    if (!gone.some((P) => inside(P, x, y)) || all.some((w) => holds(w, x, y, z))) continue;
    for (let n = i + 1; n < i + CORNERS; n++) p.setXYZ(n, p.getX(i), p.getY(i), p.getZ(i));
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
