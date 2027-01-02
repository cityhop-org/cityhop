// What glass and water reflect: the city as the rider sees it in all six directions, one direction for each frame. Two sets take turns, as a
// picture cannot be looked at while it is drawn.
import * as T from '../../vendor/three.module.min.js';
// Six faces on one picture, three beside each other. light.ts looks them up in this order.
const FACES = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0, 1, 0],
  [0, -1, 0],
];
export function mirror(size: number) {
  const make = () => {
      const t = new T.WebGLRenderTarget(size * 3, size * 2, { colorSpace: T.SRGBColorSpace });
      // Says that the colours in it are as on the screen. Otherwise every material would need a second shader, for this alone.
      return { t: Object.assign(t, { isXRRenderTarget: true }), at: new T.Vector3() };
    },
    sets = [make(), make()],
    cam = new T.PerspectiveCamera(90, 1, 0.5, 1500),
    to = new T.Vector3();
  let face = 0,
    shown = 0,
    ready = false;
  return {
    get texture() {
      return sets[shown].t.texture;
    },
    get at() {
      return sets[shown].at;
    },
    get ready() {
      return ready;
    },
    // from: where it is seen from. own: what is not in it, the rider.
    draw(R: T.WebGLRenderer, scene: T.Scene, from: T.Vector3, own: T.Object3D) {
      const { t, at } = sets[1 - shown],
        [x, y, z] = FACES[face],
        was = own.visible;
      if (!face) at.copy(from);
      cam.position.copy(at);
      cam.up.set(0, y ? 0 : 1, y ? -1 : 0);
      cam.lookAt(to.set(x, y, z).add(at));
      cam.updateMatrixWorld();
      t.viewport.set((face % 3) * size, Math.floor(face / 3) * size, size, size);
      t.scissor.copy(t.viewport);
      t.scissorTest = true;
      own.visible = false;
      R.setRenderTarget(t);
      R.render(scene, cam);
      own.visible = was;
      face = (face + 1) % 6;
      if (face) return;
      shown = 1 - shown;
      ready = true;
    },
    dispose() {
      for (const { t } of sets) t.dispose();
    },
  };
}
