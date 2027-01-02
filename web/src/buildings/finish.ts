// What a tall building is made of, and the light along its edges at night. Only colours and numbers, no geometry, so that one outline and one in
// parts (parts.ts) can wear the same. What the map says comes first: a colour, glass, a hotel. The rest is a guess from a seed.
import type { Color } from '../../vendor/three.module.min.js';
import { K } from '../materials.ts';
import { rgb } from './kit.ts';
import { here } from './region.ts';
export interface Facts {
  seed: number; // 0 to 1, always the same for a building
  height: number; // metres
  colour?: number; // of its walls on the map, 0xRRGGBB
  glass?: boolean;
  hotel?: boolean;
}
export interface Finish {
  wall: Color;
  kind: number; // one of K
  style: number; // for K.OFFICE: 0 windows in a wall, 1 glass between ribs, 2 mirror glass in the colour of the wall
  glow: Color | null;
  screen: Color | null; // of the bright panels on a casino's low walls
}
const TOWER = 24, // metres
  GLASS = ['#8fa3ad', '#7f9a9a', '#a9a08f', '#98a2ab', '#b3aa9b'].map(rgb),
  // No gold or bronze among the guesses: people know which hotels are golden, so only the map may say it.
  MIRROR = ['#5f7f96', '#7c93a3', '#4d6a72', '#8b979c', '#6d8288'].map(rgb),
  RENDER = ['#d9c7a2', '#e3d6bb', '#cdb493', '#ead9c0', '#c9b9a4'].map(rgb),
  LIGHT = ['#ffb24d', '#ff3d9a', '#3fb6ff', '#a45bff', '#ffe2a8', '#36e0c0', '#ff5a3c'].map(rgb);
const pick = <A>(a: A[], r: number) => a[Math.min(a.length - 1, Math.floor(r * a.length))];
// From the map when it says so. Else the hotels of a casino city are mirror glass or warm plaster.
function wallOf({ seed, height, colour, glass }: Facts, show: boolean) {
  const mapped = colour === undefined ? null : rgb(colour),
    mirror = glass || (!mapped && show && height > TOWER && (seed * 7.31) % 1 < 0.45),
    usual = show ? RENDER : GLASS;
  // People write pure colours on the map, such as gold. No wall is that bright.
  if (mapped && mirror) mapped.lerp(rgb('#7d6a4c'), 0.38);
  return { wall: mapped ?? pick(mirror ? MIRROR : usual, seed), mirror, mapped: !!mapped };
}
export function finishOf(f: Facts): Finish {
  const show = !!f.hotel && !!here?.casino, // only there do hotels light their edges
    { wall, mirror, mapped } = wallOf(f, show),
    plain = f.height > TOWER && !show && !mapped ? 1 : 0,
    light = pick(LIGHT, (f.seed * 3.77) % 1);
  let glow: Color | null = null;
  if (show) glow = mapped && mirror ? wall.clone().lerp(light, 0.35) : light; // gold glass shines gold
  return {
    wall,
    kind: K.OFFICE,
    style: mirror ? 2 : plain,
    glow,
    screen: show && f.height <= TOWER ? pick(LIGHT, (f.seed * 5.19) % 1) : null,
  };
}
