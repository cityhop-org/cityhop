// The higher graphics settings: what graphics.ts fetches when someone picks High or Ultra. Takes over the drawing of each frame, and leaves
// everything as it was when it is dropped.
import * as T from '../../vendor/three.module.min.js';
import type { sky } from '../sky.ts';
import { mPool } from '../materials.ts';
import { copy, isMesh, like, rehearse, sameShader, strip, wear, wears } from '../wardrobe.ts';
import { more } from '../more.ts';
import { casters } from './casters.ts';
import { corners } from './corners.ts';
import { glow } from './glow.ts';
import { heaven } from './heaven.ts';
import { VALUES, change, kindOf } from './light.ts';
import type * as Extras from './extra/index.ts';
import type { Extra, Look } from './looks.ts';
import { mirror } from './mirror.ts';
import { shadows } from './shadows.ts';
export { LOOKS } from './looks.ts';
export interface Stage {
  scene: T.Scene;
  cam: T.PerspectiveCamera;
  R: T.WebGLRenderer;
  light: ReturnType<typeof sky>;
  own: T.Object3D; // the rider, which glass does not reflect
}
const shown = (c: string) => new T.Color(c).convertLinearToSRGB(), // as on the screen
  DAY = shown('#4a86cf'),
  DUSK = shown('#4d5b8c'),
  NIGHT = shown('#04070f'),
  GOLD = new T.Color(0.62, 0.26, 0.06),
  PALE = new T.Color(0.16, 0.13, 0.08);
const FAR = 2500; // the far plane of main.ts
type Parts = typeof Extras;
// What a look is made of. extra: that folder, for a look that needs it.
function made(look: Look, extra: Parts | null) {
  const has = (name: Extra) => (look.extra.includes(name) ? extra : null);
  return {
    dark: look.shadows ? shadows(look.shadows, look.reach) : null,
    dim: look.corners ? corners(look.corners) : null,
    glass: look.mirror ? mirror(look.mirror) : null,
    lights: look.glow ? glow() : null,
    above: look.sky ? heaven(VALUES) : null,
    earlier: has('seen')?.past() ?? null,
  };
}
export function fine({ scene, cam, R, light, own }: Stage, look: Look, extra: Parts | null) {
  const v = VALUES,
    maps = [v.uS0, v.uS1, v.uS2, v.uS3],
    all = made(look, extra),
    { dark, dim, glass, lights, above, earlier } = all,
    size = new T.Vector2(),
    from = new T.Vector3(),
    name = `the light: ${JSON.stringify(look)} `;
  const put = (m: T.Material, as = m) => {
    const kind = kindOf(as);
    wear(m, 'light', name + kind, change(look, kind, extra));
  };
  let on = false, // whether the materials wear it
    n = 0, // frames
    clock = 0; // seconds
  const meet = (m: T.Material) => {
      if (on && m instanceof T.MeshLambertMaterial && !wears(m, 'light')) put(m);
    },
    things = casters(scene, meet);
  if (dark) {
    dark.maps.forEach((m, i) => (maps[i].value = m.target.depthTexture));
    v.uSM.value = dark.maps.map((m) => m.matrix);
    v.uDot.value = dark.maps.map((m) => (2 * m.r) / look.shadows);
  }
  if (dim) {
    v.uAo.value = dim.texture;
    v.uFar.value = dim.depth;
  }
  if (above) scene.add(above.mesh);
  more.view = look.farther;
  more.leaves = look.extra.includes('leaves') ? 190 : 90;
  cam.far = FAR + look.farther;
  cam.updateProjectionMatrix();
  // The colours of the sky and where the sun is, from sky.ts.
  function sun() {
    const { up, low } = light.now,
      clear = 1 - light.air.grey;
    v.uSun.value.copy(light.sun.position).normalize();
    v.uSunC.value.copy(light.sun.color).multiplyScalar(light.sun.intensity);
    v.uWarm.value.lerpColors(PALE, GOLD, low).multiplyScalar(clear * Math.min(1, up * 2.5));
    if (!above) return;
    above.top.value.lerpColors(NIGHT, DAY, up).lerp(DUSK, low * 0.6 * Math.min(1, up * 3));
    if (scene.fog) above.foot.value.copy(scene.fog.color).convertLinearToSRGB();
    above.grey.value = light.air.grey;
    above.dark.value = mPool.opacity;
    above.time.value = clock;
  }
  function reflect() {
    if (!glass) return;
    from.copy(own.position).setY(own.position.y + 2.5);
    glass.draw(R, scene, from, own);
    v.uMir.value = glass.texture;
    v.uMirC.value.set(glass.at.x, glass.at.y, glass.at.z, 1);
  }
  function before() {
    n++;
    clock = (performance.now() / 1000) % 1000;
    v.uWind.value = clock;
    v.uCorner.value.z = 0; // the reflection has no corners, which are those of the screen
    things.look();
    sun();
    const lit = light.sun.intensity > 0.02;
    v.uShade.value = lit ? 1 : 0;
    // Once at night too: the shaders name the maps, and the chip draws nothing with one that was never made.
    if (lit || n === 1) dark?.draw(R, n, cam, v.uSun.value, things.all);
    if (dim) {
      R.getDrawingBufferSize(size);
      dim.size(size.x, size.y);
      if (earlier) {
        v.uLast.value = earlier.texture;
        v.uLastM.value.copy(earlier.seen);
        v.uNow.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      }
      dim.draw(R, cam, things.all);
    }
    if (n % 2 === 0 || !glass?.ready) reflect();
    if (dim) v.uCorner.value.set(1 / size.x, 1 / size.y, 1);
  }
  function draw() {
    const counted = R.info.autoReset;
    R.info.autoReset = false;
    R.info.reset();
    scene.updateMatrixWorld();
    cam.updateMatrixWorld();
    scene.matrixWorldAutoUpdate = false;
    before();
    R.setRenderTarget(null);
    R.render(scene, cam);
    earlier?.take(R, cam);
    if (mPool.opacity > 0.05) lights?.draw(R, 0.24 * mPool.opacity);
    scene.matrixWorldAutoUpdate = true;
    R.info.autoReset = counted;
  }
  // Every shader is made before anyone sees it, see wardrobe.ts.
  async function prepare() {
    const jobs: T.Mesh[] = [],
      tried = new Set<string>();
    scene.traverse((o) => {
      if (!isMesh(o) || o === above?.mesh) return;
      const all: unknown[] = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of all) {
        if (!(m instanceof T.MeshLambertMaterial) || tried.has(sameShader(m, o))) continue;
        tried.add(sameShader(m, o));
        const twin = copy(m);
        put(twin, m);
        jobs.push(like(o, twin));
      }
    });
    await rehearse(jobs, R, cam, scene);
  }
  draw(); // so that every picture the shaders look at is there
  return {
    draw,
    prepare,
    begin() {
      on = true;
    },
    dispose() {
      on = false;
      strip('light');
      things.dispose();
      for (const part of Object.values(all)) part?.dispose();
      for (const picture of [...maps, v.uAo, v.uMir, v.uFar, v.uLast]) picture.value = null;
      if (more.view) more.tidy = true;
      more.view = 0;
      more.leaves = 90;
      cam.far = FAR;
      cam.updateProjectionMatrix();
      R.setRenderTarget(null);
    },
  };
}
