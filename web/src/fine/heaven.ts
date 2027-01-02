// The sky of the higher settings: blue above and pale at its foot, with the sun in it, a few clouds, and stars at night. weather.ts draws its
// clouds over it, and then it turns as grey as they are.
import * as T from '../../vendor/three.module.min.js';
import { sheet } from './pass.ts';
import { HAZE } from './light.ts';
import type { Values } from './light.ts';
const NOISE = `float h2(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}
float heap(vec2 p){return ns(p)*.5+ns(p*2.03+3.7)*.25+ns(p*4.1+1.3)*.14+ns(p*8.3+5.)*.07+ns(p*17.+2.)*.04;}`;
export function heaven(own: Values) {
  const top = { value: new T.Color() },
    foot = { value: new T.Color() },
    grey = { value: 0 },
    dark = { value: 0 },
    time = { value: 0 },
    shape = sheet(),
    material = new T.ShaderMaterial({
      uniforms: {
        uTop: top,
        uFoot: foot,
        uGrey: grey,
        uDark: dark,
        uT: time,
        uSun: own.uSun,
        uSunC: own.uSunC,
        uWarm: own.uWarm,
      },
      vertexShader:
        'varying vec3 vD;void main(){vD=(vec4(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.,0.)*viewMatrix).xyz;gl_Position=vec4(position.xy,.999999,1.);}',
      fragmentShader: `varying vec3 vD;uniform vec3 uTop,uFoot,uSun,uSunC,uWarm;uniform float uGrey,uDark,uT;${NOISE}\n${HAZE}
void main(){vec3 d=normalize(vD);float h=max(d.y,0.),clear=1.-uGrey,s=max(dot(d,uSun),0.);vec3 f=haze(d,uFoot),c=mix(f,uTop,(1.-exp(-h*3.2))*clear);
if(clear>0.&&h>0.){vec2 p=d.xz/(h+.12)*.9+uT*vec2(.006,.003);float n=heap(p),k=smoothstep(.56,.78,n)*smoothstep(.02,.2,h)*clear*(1.-.55*uDark),thick=smoothstep(.56,.95,n),lit=clamp((n-heap(p+uSun.xz*.12))*4.+.62,0.,1.);
 vec3 w=mix(uFoot*.78,mix(vec3(1.),uWarm*1.6+.25,.35+.4*uDark),lit)*(1.-.18*thick);c=mix(c,mix(w,uFoot*1.15+.02,uDark*.8),k*.85);
 if(uDark>.5){vec2 q=vec2(atan(d.x,d.z)*90.,d.y*110.);vec2 i=floor(q);float r=h2(i);c+=smoothstep(.985,1.,r)*smoothstep(.45,.0,length(q-i-.5))*(uDark-.5)*1.3*smoothstep(.05,.35,h)*(1.-k);}
 c+=uWarm*(smoothstep(.99975,.99995,s)*3.+pow(s,900.)*.9)*(1.-k*.8)*clear*step(.01,uSunC.r);}
gl_FragColor=vec4(c,1.);}`,
      depthWrite: false,
      side: T.DoubleSide,
    }),
    mesh = new T.Mesh(shape, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 60; // after everything solid, so that it is only worked out where one sees it
  mesh.name = 'dry';
  return {
    mesh,
    top,
    foot,
    grey,
    dark,
    time,
    dispose() {
      mesh.removeFromParent();
      shape.dispose();
      material.dispose();
    },
  };
}
