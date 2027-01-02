// One picture as good as it gets: the city stands still, and the same view is drawn many times, each time a fraction of a dot beside the last and
// with the sun at another spot of its disc. Their middle has smooth edges, soft shadows and no grain.
import * as T from '../../../vendor/three.module.min.js';
import { pass } from '../pass.ts';
import type { Stage } from '../index.ts';
export const MANY = 128; // drawings
const BEFORE = 16; // that are not in it: reflections and bounced light have to get there first
// Numbers between 0 and 1 that fill the space evenly.
export function even(i: number, base: number) {
  let f = 1,
    r = 0;
  for (let k = i; k > 0; k = Math.floor(k / base)) {
    f /= base;
    r += f * (k % base);
  }
  return r;
}
const ADD = `uniform sampler2D uOne;uniform highp sampler2D uAll;uniform float uK;
void main(){ivec2 i=ivec2(gl_FragCoord.xy);vec3 c=texelFetch(uOne,i,0).rgb;gl_FragColor=vec4(mix(texelFetch(uAll,i,0).rgb,c*c,uK),1.);}`;
const SHOW =
  'uniform highp sampler2D uAll;void main(){gl_FragColor=vec4(sqrt(texelFetch(uAll,ivec2(gl_FragCoord.xy),0).rgb),1.);}';
// draw: draws the city as it stands, n says which of the drawings it is.
export function picture({ R, cam }: Pick<Stage, 'R' | 'cam'>, draw: (n: number) => void) {
  const size = R.getDrawingBufferSize(new T.Vector2()),
    one = new T.FramebufferTexture(size.x, size.y),
    sheets = [0, 1].map(
      () =>
        new T.WebGLRenderTarget(size.x, size.y, {
          type: T.FloatType,
          minFilter: T.NearestFilter,
          magFilter: T.NearestFilter,
          depthBuffer: false,
        }),
    ),
    all: { value: T.Texture | null } = { value: null },
    k = { value: 1 },
    add = pass(ADD, { uOne: { value: one }, uAll: all, uK: k }),
    lay = pass(SHOW, { uAll: all });
  let n = -BEFORE;
  const show = () => {
    lay.draw(R, null);
  };
  return {
    show,
    // From 0 to 1.
    get done() {
      return Math.max(0, n) / MANY;
    },
    step() {
      if (n >= MANY) {
        show();
        return;
      }
      const i = Math.max(0, n) + 1;
      cam.setViewOffset(size.x, size.y, even(i, 2) - 0.5, even(i, 3) - 0.5, size.x, size.y);
      draw(i);
      cam.clearViewOffset();
      n++;
      if (n <= 0) return;
      R.copyFramebufferToTexture(one);
      const [from, to] = n % 2 ? sheets : [sheets[1], sheets[0]];
      all.value = from.texture;
      k.value = 1 / n;
      add.draw(R, to);
      all.value = to.texture;
      if (n > 4) show();
    },
    dispose() {
      cam.clearViewOffset();
      one.dispose();
      for (const t of sheets) t.dispose();
      add.dispose();
      lay.dispose();
    },
  };
}
