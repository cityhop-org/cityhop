// Sea, lakes, rivers and beaches. Each square may have shapes (see pipeline/water.py); they are drawn into a small picture
// that tells the ground shader where to be water or sand. The sea itself goes on to the horizon as one large sheet.
import type { Water } from './formats.ts';
import type { Rider, Tile } from './types.ts';
import * as T from '../vendor/three.module.min.js';
const N = 256,
  S = 512;
export const WATER = 0,
  SAND = 1,
  SEA = 2,
  JETS = 3; // its one ring is no outline but the jets of fountains, see fountains.ts
// Red is water, green is sand. Sand comes last: the two sources disagree a little on where the tide is, and a beach should show.
export function mask(shapes: Water[]) {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true }),
    k = N / S;
  if (!g) throw Error('No canvas to draw water on');
  g.fillStyle = '#000';
  g.fillRect(0, 0, N, N);
  for (const kind of [WATER, SAND])
    for (const [what, ...rings] of shapes) {
      if (what === JETS || (what === SAND) !== (kind === SAND)) continue;
      g.fillStyle = what === SAND ? '#0f0' : '#f00';
      g.beginPath();
      for (const r of rings) {
        for (let i = 0; i < r.length; i += 2) g[i ? 'lineTo' : 'moveTo'](r[i] * k, N - r[i + 1] * k);
        g.closePath();
      }
      g.fill('evenodd');
    }
  // A canvas that cannot be read, such as that of the tests, gives no pixels. All is dry land then.
  const image: { data?: Uint8ClampedArray } = g.getImageData(0, 0, N, N),
    px = image.data,
    t = new T.CanvasTexture(c);
  t.minFilter = T.LinearFilter;
  t.generateMipmaps = false;
  const spots = new Uint8Array(N * N);
  if (px)
    for (let b = 0; b < N; b++)
      for (let a = 0; a < N; a++) spots[b * N + a] = px[((N - 1 - b) * N + a) * 4] > 127 ? 1 : 0;
  return { texture: t, spots };
}
// The spots of a mask, one in eight each way: enough to know how a square ends.
export const coarse = (wet: { spots: Uint8Array } | null) =>
  wet
    ? Uint8Array.from(
        { length: (N * N) / 64 },
        (_, n) => wet.spots[(Math.floor(n / 32) * 8 + 4) * N + (n % 32) * 8 + 4],
      )
    : undefined;
export const none = new T.DataTexture(new Uint8Array(4), 1, 1);
none.needsUpdate = true;
export const time = { value: 0 };
export const hasSea = (shapes?: Water[]) => !!shapes?.some((s) => s[0] === SEA);
// One colour everywhere, for the water: where and how it moves, the material works out by itself.
export const one = (...rgba: number[]) => {
  const t = new T.DataTexture(new Uint8Array(rgba), 1, 1);
  t.needsUpdate = true;
  return t;
};
let sheet: T.Mesh | null = null;
// like: how the ground is painted, see materials.ts. The sheet is the same water as that of the squares. A bay that the map does not count
// as sea keeps its deep floor, so there the sheet is what one sees, right beside the sea of a square.
export function sea(
  scene: T.Scene,
  tiles: Map<string, Tile>,
  me: Rider,
  now: number,
  like: (map: T.Texture, wet: T.Texture) => T.Material,
) {
  time.value = (now / 1000) % 1000;
  let any = false;
  for (const t of tiles.values())
    if (t.sea) {
      any = true;
      break;
    }
  if (!sheet) {
    if (!any) return;
    sheet = new T.Mesh(
      new T.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2),
      like(one(47, 90, 112, 255), one(255, 0, 0, 255)),
    );
    sheet.position.y = -1.5;
    sheet.renderOrder = -3;
    sheet.name = 'dry'; // no snow stays on it, see weather.ts
    scene.add(sheet);
  }
  sheet.visible = any;
  sheet.position.x = me.x;
  sheet.position.z = -me.y;
}
