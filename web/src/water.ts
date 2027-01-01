// Sea, lakes, rivers and beaches. Each square may have shapes (see pipeline/water.py); they are drawn into a small picture
// that tells the ground shader where to be water or sand. The sea itself goes on to the horizon as one large sheet.
import * as T from '../vendor/three.module.min.js';
const N = 256,
  S = 512;
export const WATER = 0,
  SAND = 1,
  SEA = 2;
// Red is water, green is sand. Sand comes last: the two sources disagree a little on where the tide is, and a beach should show.
export function mask(shapes) {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true }),
    k = N / S;
  g.fillStyle = '#000';
  g.fillRect(0, 0, N, N);
  for (const kind of [WATER, SAND])
    for (const [what, ...rings] of shapes) {
      if ((what === SAND) !== (kind === SAND)) continue;
      g.fillStyle = what === SAND ? '#0f0' : '#f00';
      g.beginPath();
      for (const r of rings) {
        for (let i = 0; i < r.length; i += 2) g[i ? 'lineTo' : 'moveTo'](r[i] * k, N - r[i + 1] * k);
        g.closePath();
      }
      g.fill('evenodd');
    }
  const px = g.getImageData(0, 0, N, N).data,
    t = new T.CanvasTexture(c);
  t.minFilter = T.LinearFilter;
  t.generateMipmaps = false;
  const spots = new Uint8Array(N * N);
  if (px)
    for (let b = 0; b < N; b++)
      for (let a = 0; a < N; a++) spots[b * N + a] = px[((N - 1 - b) * N + a) * 4] > 127 ? 1 : 0;
  return { texture: t, spots };
}
export const none = new T.DataTexture(new Uint8Array(4), 1, 1);
none.needsUpdate = true;
export const time = { value: 0 };
export const hasSea = (shapes) => !!shapes?.some((s) => s[0] === SEA);
// Heights in the sea files go down to the sea floor. The water is at zero.
export const seaLevel = (H) => {
  for (let i = 0; i < H.length; i++) if (H[i] < 0) H[i] = 0;
};
let sheet = null;
export function sea(scene, tiles, me, now) {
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
      new T.MeshLambertMaterial({ color: '#2f5a70' }),
    );
    sheet.position.y = -1.5;
    sheet.renderOrder = -3;
    scene.add(sheet);
  }
  sheet.visible = any;
  sheet.position.x = me.x;
  sheet.position.z = -me.y;
}
