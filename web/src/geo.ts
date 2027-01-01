// Local metres to latitude/longitude and back, and which zip code a point is in.
import { world } from './world.ts';
const R = 6378137,
  rad = Math.PI / 180;
const o = ([la, lo] = world.idx.origin) => {
  return { k: Math.cos(la * rad), x: R * lo * rad, y: R * Math.asinh(Math.tan(la * rad)) };
};
export function toLatLon(x, y) {
  const c = o();
  return [Math.atan(Math.sinh((y / c.k + c.y) / R)) / rad, (x / c.k + c.x) / R / rad];
}
// origin: of another map, when the answer is meant for that one.
export function toLocal(lat, lon, origin) {
  const c = o(origin);
  return [(R * lon * rad - c.x) * c.k, (R * Math.asinh(Math.tan(lat * rad)) - c.y) * c.k];
}
export function zipAt(x, y) {
  for (const [z, rings] of Object.entries(world.idx.zips)) {
    let inside = false;
    for (const r of rings)
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
        if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i])
          inside = !inside;
    if (inside) return z;
  }
  return '';
}
