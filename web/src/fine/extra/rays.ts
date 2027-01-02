// Sun in the haze between towers: how much of the way to each dot lies in the sun, looked up in the shadow maps at a quarter of the size of the
// picture, and laid over it thinly.
import * as T from '../../../vendor/three.module.min.js';
import { WHERE } from '../corners.ts';
import { VALUES } from '../light.ts';
import { pass } from '../pass.ts';
const MARCH = (
  n: number,
) => `${WHERE}uniform highp sampler2D uS1,uS2;uniform mat4 uSM[${n}];uniform mat4 uCam;uniform vec3 uSun;uniform vec2 uZ;uniform float uGround,uTurn;
float lit(vec3 P){vec3 q=(uSM[1]*vec4(P,1.)).xyz;if(max(abs(q.x-.5),abs(q.y-.5))<.49)return step(q.z,textureLod(uS1,q.xy,0.).r+.0004);q=(uSM[2]*vec4(P,1.)).xyz;if(max(abs(q.x-.5),abs(q.y-.5))<.49)return step(q.z,textureLod(uS2,q.xy,0.).r+.001);return 1.;}
void main(){vec2 v=gl_FragCoord.xy/uZ;float z=min(far(ivec2(v*vec2(textureSize(uFar,0)))),300.);vec3 d=(uCam*vec4((v*2.-1.)*uFarP.xy,-1.,0.)).xyz;vec3 o=uCam[3].xyz;int i=(int(gl_FragCoord.x)&3)*4+(int(gl_FragCoord.y)&3);
float s=fract(float((i*7+3)&15)/16.+uTurn),k=0.;for(int j=0;j<20;j++){float e=(float(j)+s)/20.;e=e*e*z;vec3 P=o+d*e;k+=lit(P)*exp(-max(P.y-uGround,0.)*.012)*2.*sqrt(e/z);}
k*=z/20./300.;float c=dot(normalize(d),uSun),g=.72;k*=(1.-g*g)/pow(1.+g*g-2.*g*c,1.5)*.3;gl_FragColor=vec4(k,0.,0.,1.);}`;
const LAY = `uniform sampler2D uA;uniform vec2 uZ;uniform vec3 uWarm;
void main(){vec2 v=gl_FragCoord.xy/uZ,s=1./vec2(textureSize(uA,0));float k=0.;for(int y=-2;y<2;y++)for(int x=-2;x<2;x++)k+=texture2D(uA,v+(vec2(x,y)+.5)*s).r;k/=16.;
gl_FragColor=vec4((uWarm*.9+vec3(.05,.055,.06))*(1.-exp(-k*1.2)),1.);}`;
export function rays(maps: number) {
  const sheet = new T.WebGLRenderTarget(1, 1, { format: T.RedFormat, type: T.HalfFloatType, depthBuffer: false }),
    size = { value: new T.Vector2() },
    full = new T.Vector2(),
    eye = { value: new T.Matrix4() },
    ground = { value: 0 },
    { uFar, uFarP, uS1, uS2, uSM, uSun, uTurn, uWarm } = VALUES,
    march = pass(MARCH(maps), { uFar, uFarP, uS1, uS2, uSM, uSun, uTurn, uCam: eye, uZ: size, uGround: ground }),
    lay = pass(
      LAY,
      { uA: { value: sheet.texture }, uZ: { value: full }, uWarm },
      { blending: T.AdditiveBlending, transparent: true },
    );
  return {
    // height: of the ground where the rider is.
    draw(R: T.WebGLRenderer, cam: T.Camera, height: number) {
      R.getDrawingBufferSize(full);
      const w = full.x >> 2,
        h = full.y >> 2;
      if (sheet.width !== w || sheet.height !== h) sheet.setSize(w, h);
      size.value.set(w, h);
      eye.value.copy(cam.matrixWorld);
      ground.value = height;
      march.draw(R, sheet);
      R.autoClear = false;
      lay.draw(R, null);
      R.autoClear = true;
    },
    dispose() {
      sheet.dispose();
      march.dispose();
      lay.dispose();
    },
  };
}
