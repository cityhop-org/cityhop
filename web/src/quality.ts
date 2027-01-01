// How good the aerial photo is at each spot, and an overlay that colours the ground by it. It adds no detail itself.
import * as T from '../vendor/three.module.min.js';
import { tiles, index, groundOf } from './world.ts';
import { S } from './tile-mesh.ts';
export const LEVELS = [
  { name: 'Basic photo, 2 m', color: '#e08a1e' },
  { name: 'Sharp photo, 0.5 m', color: '#0f9d8a' },
  { name: 'Painted ground', color: '#7a8794' },
];
const mats = LEVELS.map(
  (l) =>
    new T.MeshBasicMaterial({
      color: l.color,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    }),
);
export const levelOf = (k: string) => {
  const { sharpSet, shots } = index();
  if (sharpSet.has(k)) return 1;
  return shots && !tiles.get(k)?.used?.includes('photo') ? 2 : 0;
};
export const levelAt = (x: number, y: number) => {
  const k = `${Math.floor(x / S)}_${Math.floor(y / S)}`;
  return tiles.get(k)?.g ? LEVELS[levelOf(k)] : null;
};
export function showQuality(on: boolean) {
  for (const [k, t] of tiles) {
    if (!t.g) continue;
    if (on && !t.tint) {
      const g = groundOf(t);
      if (!g) continue;
      t.tint = new T.Mesh(g.mesh.geometry, mats[levelOf(k)]);
      t.tint.position.y = 0.05;
      t.g.add(t.tint);
    }
    if (t.tint) t.tint.visible = on;
  }
}
