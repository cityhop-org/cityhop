// The glow around lights at night: the bright spots of the finished picture, spread out and laid over it. Not by day, when it costs nothing.
import * as T from '../../vendor/three.module.min.js';
import { pass } from './pass.ts';
const LEVELS = 5;
const V = 'vec2 v=gl_FragCoord.xy/uZ;';
const DOWN = (
  first: boolean,
) => `uniform sampler2D uA;uniform vec2 uZ;uniform float uK;vec3 t(vec2 o){vec2 s=1./vec2(textureSize(uA,0));vec3 c=texture2D(uA,gl_FragCoord.xy/uZ+o*s).rgb;
${first ? 'float m=max(c.r,max(c.g,c.b));c*=c*smoothstep(.6,1.,m);' : ''}return c;}
void main(){gl_FragColor=vec4((t(vec2(0.))*4.+t(vec2(-1.5))+t(vec2(1.5))+t(vec2(1.5,-1.5))+t(vec2(-1.5,1.5)))/8.,1.);}`;
const UP = `uniform sampler2D uA;uniform vec2 uZ;uniform float uK;void main(){${V}vec2 s=1./vec2(textureSize(uA,0));vec3 c=vec3(0.);
for(int y=-1;y<2;y++)for(int x=-1;x<2;x++)c+=texture2D(uA,v+vec2(x,y)*s).rgb*float((2-abs(x))*(2-abs(y)));gl_FragColor=vec4(c/16.*uK,1.);}`;
export function glow() {
  const from: { value: T.Texture | null } = { value: null },
    size = { value: new T.Vector2() },
    much = { value: 1 },
    u = { uA: from, uZ: size, uK: much },
    sheets = Array.from(
      { length: LEVELS },
      () => new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false }),
    ),
    add = { blending: T.AdditiveBlending, transparent: true },
    first = pass(DOWN(true), u),
    down = pass(DOWN(false), u),
    up = pass(UP, u, add);
  const full = new T.Vector2(),
    last = new T.Vector2();
  let screen: T.FramebufferTexture | null = null;
  // As large as the picture, made anew when that changes.
  const fitting = () => {
    if (screen && last.equals(full)) return screen;
    screen?.dispose();
    screen = new T.FramebufferTexture(full.x, full.y);
    screen.minFilter = screen.magFilter = T.LinearFilter;
    last.copy(full);
    sheets.forEach((t, i) => {
      t.setSize(Math.max(1, full.x >> (i + 2)), Math.max(1, full.y >> (i + 2)));
    });
    return screen;
  };
  return {
    draw(R: T.WebGLRenderer, k: number) {
      R.getDrawingBufferSize(full);
      const picture = fitting();
      R.copyFramebufferToTexture(picture);
      R.autoClear = false;
      sheets.forEach((t, i) => {
        from.value = i ? sheets[i - 1].texture : picture;
        size.value.set(t.width, t.height);
        (i ? down : first).draw(R, t);
      });
      much.value = 0.65;
      for (let i = LEVELS - 1; i > 0; i--) {
        from.value = sheets[i].texture;
        size.value.set(sheets[i - 1].width, sheets[i - 1].height);
        up.draw(R, sheets[i - 1]);
      }
      from.value = sheets[0].texture;
      size.value.copy(full);
      much.value = k;
      up.draw(R, null);
      R.autoClear = true;
    },
    dispose() {
      screen?.dispose();
      for (const t of sheets) t.dispose();
      for (const p of [first, down, up]) p.dispose();
    },
  };
}
