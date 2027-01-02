// What the higher settings change in every material the sun shines on: shadows, darker corners, reflections, a haze with the sun in it. Each
// piece goes in where the material has a known line, and tests/js/fine.test.mjs fails when one of those lines is gone.
import * as T from '../../vendor/three.module.min.js';
import type { Shader } from '../wardrobe.ts';
import { mBuild, mLeaf, mRoad, mTree, trustOf } from '../materials.ts';
import { BUILD, GROUND, ROAD } from './detail.ts';
import type { Look } from './looks.ts';
const light = T.ShaderChunk.lights_fragment_begin,
  SUN = 'getDirectionalLightInfo( directionalLight, directLight );';
// Puts something in the place of a line that has to be there.
export function swap(text: string, line: string, by: string) {
  if (text.split(line).length !== 2) throw Error(`The material has no single "${line.slice(0, 60)}" any more`);
  return text.replace(line, () => by);
}
// The values all of them share. They are the same objects for as long as the page is open, see keep() in wardrobe.ts.
const none = (): { value: T.Texture | null } => ({ value: null });
export const VALUES = {
  uSun: { value: new T.Vector3(0, 1, 0) }, // where it is
  uSunC: { value: new T.Color() }, // its colour, as strong as it is now
  uWarm: { value: new T.Color() }, // of the haze around it, as on the screen
  uShade: { value: 0 }, // 1 while there are shadows
  uSM: { value: [new T.Matrix4()] },
  uDot: { value: [0] }, // metres of one dot of each map
  uCorner: { value: new T.Vector3() }, // one over the size of the picture, and how strong
  uAo: none(),
  uMir: none(),
  uS0: none(),
  uS1: none(),
  uS2: none(),
  uS3: none(),
  uMirC: { value: new T.Vector4() }, // from where it is seen, and 1 when there is one
};
export type Values = typeof VALUES;
// The haze far off, which the sky has at its foot too, so that the land ends in it without a line.
export const HAZE =
  'vec3 haze(vec3 d,vec3 fog){float s=max(dot(d,uSun),0.);return fog+uWarm*(pow(s,6.)*.5+pow(s,40.)*.5)*smoothstep(-.3,.1,d.y+.2);}';
const shade = (n: number) => `${Array.from({ length: n }, (_, i) => `uniform highp sampler2DShadow uS${i};`).join('')}
uniform mat4 uSM[${n}];uniform float uDot[${n}];uniform float uShade;
float taps(highp sampler2DShadow s,vec3 p){float d=1./float(textureSize(s,0).x),k=0.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++)k+=texture(s,vec3(p.xy+vec2(x,y)*d,p.z))*float((2-abs(x))*(2-abs(y)));return k/16.;}
float sunlit(vec3 P,vec3 N,float off){if(uShade<=0.)return 1.;float nl=dot(N,uSun),k=1.,left=1.;vec3 q;float e;
${Array.from(
  { length: n },
  (_, i) =>
    `q=(uSM[${i}]*vec4(P+N*(uDot[${i}]*(1.2+2.*(1.-abs(nl)))+off),1.)).xyz;e=max(abs(q.x-.5),abs(q.y-.5));if(e<.49&&q.z<1.){float w=left*(1.-smoothstep(.43,.49,e));k-=w*(1.-taps(uS${i},q));left-=w;if(left<.01)return k;}`,
).join('\n')}
return k;}`;
const CORNER = `uniform sampler2D uAo;uniform vec3 uCorner;
float corner(float z){if(uCorner.z<=0.)return 1.;vec2 p=gl_FragCoord.xy*uCorner.xy*vec2(textureSize(uAo,0))-.5;ivec2 i=ivec2(floor(p)),E=textureSize(uAo,0)-1;vec2 f=p-vec2(i);float s=0.,w=0.;
for(int y=0;y<2;y++)for(int x=0;x<2;x++){vec2 a=texelFetch(uAo,clamp(i+ivec2(x,y),ivec2(0),E),0).rg;float k=(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y)/(.01+abs(a.g-z)/z)+1e-4;s+=a.r*k;w+=k;}
return mix(1.,s/w,uCorner.z);}`;
// What is reflected shifts as one walks past. near: how far away it is thought to be, in metres, such as the far side of a street.
const MIRROR = `uniform sampler2D uMir;uniform vec4 uMirC;
vec3 mirror(vec3 d,vec3 P,float near){vec3 o=P-uMirC.xyz;float R=max(near,length(o)*1.3),b=dot(o,d);d=o+d*(sqrt(max(b*b-dot(o,o)+R*R,0.))-b);
vec3 a=abs(d);vec2 q,t;if(a.y>=a.x&&a.y>=a.z){float s=sign(d.y);q=vec2(-s*d.x,-d.z)/a.y;t=vec2(s>0.?1.:2.,1.);}
else if(a.x>=a.z){float s=sign(d.x);q=vec2(s*d.z,d.y)/a.x;t=vec2(s>0.?0.:1.,0.);}else{float s=sign(d.z);q=vec2(-s*d.x,d.y)/a.z;t=s>0.?vec2(2.,0.):vec2(0.,1.);}
float n=float(textureSize(uMir,0).y)*.5;vec3 c=textureLod(uMir,(t+clamp(q*.5+.5,.5/n,1.-.5/n))/vec2(3.,2.),0.).rgb;return c*c;}`;
// Bright spots get softer towards white, where Normal cuts them off.
const ROLL = 'vec3 roll(vec3 c){vec3 o=max(c-.62,0.);return min(c,.62)+.38*(1.-exp(-o/.38));}';
const kinds = ['build', 'road', 'ground', 'leaf', 'tree', 'thing'] as const;
export type Kind = (typeof kinds)[number];
export const kindOf = (m: T.Material): Kind => {
  if (m === mBuild) return 'build';
  if (m === mRoad) return 'road';
  if (m === mLeaf) return 'leaf';
  if (m === mTree) return 'tree';
  return trustOf(m) ? 'ground' : 'thing';
};
// Light comes through leaves from behind.
const THROUGH: Partial<Record<Kind, string>> = {
  leaf: 'if(vColor.g>vColor.r)reflectedLight.directDiffuse+=uSunC*fSun*diffuseColor.rgb*vec3(1.1,1.15,.5)*.22*max(0.,.25-dot(fN,uSun));',
};
export function change(look: Look, kind: Kind) {
  const n = look.shadows ? look.reach.length : 0;
  return (s: Shader) => {
    Object.assign(s.uniforms, VALUES);
    s.vertexShader = swap(
      swap(s.vertexShader, '#include <common>', '#include <common>\nvarying vec3 vFw;'),
      '#include <project_vertex>',
      `#include <project_vertex>
{vec4 p=vec4(transformed,1.);
#ifdef USE_INSTANCING
p=instanceMatrix*p;
#endif
vFw=(modelMatrix*p).xyz;}`,
    );
    const head = [
      'varying vec3 vFw;uniform vec3 uSun,uSunC,uWarm;float fSun=1.,fAo=1.;vec3 fN;',
      n ? shade(n) : '',
      look.corners ? CORNER : '',
      look.mirror ? MIRROR : '',
      look.sky ? HAZE : '',
      ROLL,
    ].join('\n');
    let f = s.fragmentShader;
    const put = (line: string, by: string) => {
      f = swap(f, line, by);
    };
    put('#include <common>', `#include <common>\n${head}`);
    if (kind === 'build') f = BUILD(f, look);
    if (kind === 'road') f = ROAD(f, look);
    if (kind === 'ground') f = GROUND(f, look);
    put(
      '#include <lights_fragment_begin>',
      `fN=inverseTransformDirection(nonPerturbedNormal,viewMatrix);
${n ? `fSun=sunlit(vFw,fN,${kind === 'leaf' ? '.25' : '.01'});` : ''}${look.corners ? 'fAo=corner(vViewPosition.z);' : ''}
${swap(light, SUN, `${SUN} directLight.color*=fSun${n ? '*1.25' : ''};`)}
irradiance*=fAo${n ? '*vec3(.93,.96,1.)' : ''};${THROUGH[kind] ?? ''}`,
    );
    put('#include <opaque_fragment>', 'outgoingLight=roll(outgoingLight);\n#include <opaque_fragment>');
    if (look.sky)
      put(
        '#include <fog_fragment>',
        '#ifdef USE_FOG\ngl_FragColor.rgb=mix(gl_FragColor.rgb,haze(normalize(vFw-cameraPosition),fogColor),smoothstep(fogNear,fogFar,vFogDepth));\n#endif',
      );
    s.fragmentShader = f;
  };
}
