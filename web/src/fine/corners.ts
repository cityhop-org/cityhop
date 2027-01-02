// Darker corners: how much of the sky each spot sees past what stands right around it. Worked out from how far away things are on the screen, at
// half its size (XeGTAO by Intel, MIT, has the formulas). The materials take it off the light of the sky, never off that of the sun.
import * as T from '../../vendor/three.module.min.js';
import type { Casters } from './casters.ts';
import { VALUES } from './light.ts';
import type { Uniforms } from './pass.ts';
import { depthTarget, empty, pass } from './pass.ts';
const FAR = 260; // metres: beyond it a corner is a few dots wide, and its squares need not be drawn for this
const SLICES = [0, 2, 3],
  STEPS = [0, 4, 7];
// uFarP: half the view at a distance of one, and the near and far planes.
export const WHERE = `uniform highp sampler2D uFar;uniform vec4 uFarP;
float far(ivec2 i){float d=texelFetch(uFar,i,0).r;return uFarP.z*uFarP.w/(uFarP.w-d*(uFarP.w-uFarP.z));}`;
const AO = (q: 1 | 2) => `${WHERE}
vec3 at(ivec2 i,vec2 s){float z=far(i);return vec3(((vec2(i)+.5)/s*2.-1.)*uFarP.xy*z,-z);}
void main(){ivec2 i=ivec2(gl_FragCoord.xy),S=textureSize(uFar,0),E=S-1;vec2 s=vec2(S);vec3 P=at(i,s);float z=-P.z;
if(z>250.){gl_FragColor=vec4(1.,z,0.,1.);return;}
vec3 l=P-at(max(i-ivec2(1,0),ivec2(0)),s),r=at(min(i+ivec2(1,0),E),s)-P,b=P-at(max(i-ivec2(0,1),ivec2(0)),s),t=at(min(i+ivec2(0,1),E),s)-P;
vec3 N=normalize(cross(i.x>0&&(i.x==E.x||abs(l.z)<abs(r.z))?l:r,i.y>0&&(i.y==E.y||abs(b.z)<abs(t.z))?b:t)),V=normalize(-P);
// Close by it is about a doorstep, far off about the gap between two houses.
float R=mix(1.6,7.,smoothstep(8.,120.,z)),px=min(R/z/uFarP.y*s.y*.5,${q === 2 ? '120.' : '80.'}),vis=0.;
if(px<1.5){gl_FragColor=vec4(1.,z,0.,1.);return;}
P+=N*z*.0015;int k=(i.x&3)*4+(i.y&3);float turn=float((k*7+(i.x>>1&1)*3)&15)/16.,start=float((k*5+3)&15)/16.;
for(int a=0;a<${SLICES[q]};a++){float f=(float(a)+turn)*3.14159265/${SLICES[q]}.;vec2 w=vec2(cos(f),sin(f));vec3 D=vec3(w,0.),O=D-dot(D,V)*V,X=normalize(cross(D,V)),F=N-X*dot(N,X);
float L=max(length(F),1e-4),n=sign(dot(O,F))*acos(clamp(dot(F,V)/L,-1.,1.));
vec2 h=vec2(cos(n+1.5707963),cos(n-1.5707963));vec2 low=h;
for(int j=0;j<${STEPS[q]};j++){float e=(float(j)+start)/${STEPS[q]}.;vec2 o=w*max(e*e*px,1.3);for(int g=0;g<2;g++){ivec2 c=i+ivec2(round(g==0?o:-o));if(any(lessThan(c,ivec2(0)))||any(greaterThan(c,E)))continue;
vec3 d=at(c,s)-P;float m=length(d),y=mix(low[g],dot(d/m,V),clamp(2.-m/R*2.,0.,1.));h[g]=max(h[g],y);}}
float A=-acos(clamp(h[1],-1.,1.)),B=acos(clamp(h[0],-1.,1.)),C=cos(n),Q=2.*sin(n);vis+=L*((C+A*Q-cos(2.*A-n))+(C+B*Q-cos(2.*B-n)))*.25;}
vis=clamp(vis/${SLICES[q]}.,0.,1.);gl_FragColor=vec4(mix(vis,1.,smoothstep(130.,240.,z)),z,0.,1.);}`;
// The pattern of 4 by 4 dots above is smoothed over, but not across the edge of something closer.
const SMOOTH = `uniform sampler2D uA;
void main(){ivec2 i=ivec2(gl_FragCoord.xy),E=textureSize(uA,0)-1;vec2 m=texelFetch(uA,i,0).rg;float s=0.,w=0.;
for(int y=-2;y<2;y++)for(int x=-2;x<2;x++){vec2 a=texelFetch(uA,clamp(i+ivec2(x,y),ivec2(0),E),0).rg;float k=max(0.,1.-abs(a.g-m.g)/(.04*m.g+.05))+1e-4;s+=a.r*k;w+=k;}
gl_FragColor=vec4(s/w,m.g,0.,1.);}`;
// Another way to work it out, see extra/bounce.ts.
export interface Recipe {
  work: string;
  smooth: string;
  far: number; // metres
  uniforms: Uniforms;
}
export function corners(quality: 1 | 2, other?: Recipe) {
  const depth = depthTarget(1, 1, false),
    two = () =>
      new T.WebGLRenderTarget(1, 1, {
        format: other ? T.RGBAFormat : T.RGFormat,
        type: T.HalfFloatType,
        minFilter: T.NearestFilter,
        magFilter: T.NearestFilter,
        depthBuffer: false,
      }),
    raw = two(),
    done = two(),
    P = VALUES.uFarP.value,
    end = other?.far ?? FAR,
    eye = new T.PerspectiveCamera(),
    work = pass(other?.work ?? AO(quality), {
      ...other?.uniforms,
      uFar: { value: depth.depthTexture },
      uFarP: { value: P },
    }),
    smooth = pass(other?.smooth ?? SMOOTH, {
      uFar: { value: depth.depthTexture },
      uFarP: { value: P },
      uA: { value: raw.texture },
    });
  return {
    texture: done.texture,
    depth: depth.depthTexture,
    size(w: number, h: number) {
      const a = Math.ceil(w / 2),
        b = Math.ceil(h / 2);
      if (depth.width === a && depth.height === b) return;
      for (const t of [depth, raw, done]) t.setSize(a, b);
    },
    draw(R: T.WebGLRenderer, cam: T.PerspectiveCamera, things: Casters) {
      const tall = Math.tan((cam.fov * Math.PI) / 360);
      P.set(tall * cam.aspect, tall, cam.near, end);
      eye.position.copy(cam.position);
      eye.quaternion.copy(cam.quaternion);
      eye.fov = cam.fov;
      eye.aspect = cam.aspect;
      eye.near = cam.near;
      eye.far = end;
      eye.updateProjectionMatrix();
      eye.updateMatrixWorld();
      R.setRenderTarget(depth);
      R.render(things.solid, eye);
      R.autoClear = false;
      R.render(things.leafy, eye);
      R.render(things.ground, eye);
      R.autoClear = true;
      work.draw(R, raw);
      smooth.draw(R, done);
    },
    dispose() {
      empty(depth);
      raw.dispose();
      done.dispose();
      work.dispose();
      smooth.dispose();
    },
  };
}
