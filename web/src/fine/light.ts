// What the higher settings change in every material the sun shines on: shadows, darker corners, reflections, a haze with the sun in it. Each
// piece goes in where the material has a known line, and tests/js/fine.test.mjs fails when one of those lines is gone.
import * as T from '../../vendor/three.module.min.js';
import type { Shader } from '../wardrobe.ts';
import { mBuild, mLeaf, mRoad, mTree, trustOf } from '../materials.ts';
import { BUILD, GROUND, ROAD } from './detail.ts';
import type * as Extras from './extra/index.ts';
import type { Extra, Look } from './looks.ts';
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
  uDeep: { value: [0] }, // metres from the front to the back of each map
  uFar: none(), // how far away everything on the screen is
  uFarP: { value: new T.Vector4() }, // and what it takes to read that, see corners.ts
  uLast: none(), // the picture before this one
  uLastM: { value: new T.Matrix4() }, // from a place in the city to its place on that
  uAbove: { value: 0 }, // 1 while the ground is drawn from above, see extra/grass.ts
  uWind: { value: 0 }, // seconds
  uNow: { value: new T.Matrix4() }, // and on this one
  uBack: { value: new T.Matrix4() }, // from a place before the eye to its place on the last
  uTurn: { value: 0 }, // another pattern for each picture that is laid over the others, see picture.ts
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
const WET = 'totalEmissiveRadiance+=uHaze*f;';
// The reflection in a surface: d the way it goes, n how the surface lies, near as in MIRROR.
export const reflected = (look: Look, d: string, n: string, near: string) =>
  look.extra.includes('seen') ? `seen(vFw,${d},${n},${near})` : `mirror(${d},vFw,${near})`;
type Parts = typeof Extras;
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
// The parts, when a look has this one.
const of = (look: Look, parts: Parts | null, name: Extra) => (look.extra.includes(name) ? parts : null);
// Everything the fragment shader needs to know, before its own code.
const head = (look: Look, more: Parts | null) =>
  [
    'varying vec3 vFw;uniform vec3 uSun,uSunC,uWarm;float fSun=1.,fAo=1.;vec3 fN;',
    look.shadows ? (of(look, more, 'soft')?.soft ?? shade)(look.reach.length) : '',
    (of(look, more, 'bounce') ?? of(look, more, 'seen')) ? (more?.DEEP ?? '') : '',
    look.corners ? (of(look, more, 'bounce')?.BOUNCE ?? CORNER) : '',
    look.mirror ? MIRROR : '',
    of(look, more, 'seen')?.SEEN ?? '',
    look.sky ? HAZE : '',
    ROLL,
  ].join('\n');
// The light that falls on a surface: of the sun where it is not in the shade, and of the sky where no corner keeps it out.
const falls = (look: Look, kind: Kind, more: Parts | null) => {
  const shadow = look.shadows > 0;
  return `fN=inverseTransformDirection(nonPerturbedNormal,viewMatrix);
${shadow ? `fSun=sunlit(vFw,fN,${kind === 'leaf' ? '.25' : '.01'});` : ''}${look.corners ? 'fAo=corner(vViewPosition.z);' : ''}
${swap(light, SUN, `${SUN} directLight.color*=fSun${shadow ? '*1.25' : ''};`)}
irradiance*=fAo${shadow ? '*vec3(.93,.96,1.)' : ''};${of(look, more, 'bounce') ? 'irradiance+=fGi;' : ''}${THROUGH[kind] ?? ''}`;
};
const TURN: Partial<Record<Kind, (text: string, look: Look) => string>> = { build: BUILD, road: ROAD, ground: GROUND };
const PLACE = `#include <project_vertex>
{vec4 p=vec4(transformed,1.);
#ifdef USE_INSTANCING
p=instanceMatrix*p;
#endif
vFw=(modelMatrix*p).xyz;}`;
const FOG =
  '#ifdef USE_FOG\ngl_FragColor.rgb=mix(gl_FragColor.rgb,haze(normalize(vFw-cameraPosition),fogColor),smoothstep(fogNear,fogFar,vFogDepth));\n#endif';
function text(was: string, look: Look, kind: Kind, more: Parts | null) {
  let f = swap(was, '#include <common>', `#include <common>\n${head(look, more)}`);
  f = TURN[kind]?.(f, look) ?? f;
  if (kind === 'build') f = of(look, more, 'depth')?.relief(f) ?? f;
  f = swap(f, '#include <lights_fragment_begin>', falls(look, kind, more));
  // Wet streets, see weather.ts: the city in them instead of plain haze, clearer in the puddles.
  if (look.mirror && f.includes(WET))
    f = swap(
      f,
      WET,
      `vec3 wN=normalize(vec3(wn(vWx.xz*2.3)-.5,24.,wn(vWx.zx*2.3+5.)-.5)),wR=reflect(normalize(vFw-cameraPosition),wN);totalEmissiveRadiance+=mix(uHaze,${reflected(look, 'wR', 'wN', '60.')},.3+.6*pool)*f;`,
    );
  f = swap(f, '#include <opaque_fragment>', 'outgoingLight=roll(outgoingLight);\n#include <opaque_fragment>');
  if (look.sky) f = swap(f, '#include <fog_fragment>', FOG);
  if (kind !== 'ground' && kind !== 'road') return f;
  const end = '#include <premultiplied_alpha_fragment>';
  return look.extra.includes('grass')
    ? swap(f, end, `if(uAbove>0.)gl_FragColor=vec4(sqrt(diffuseColor.rgb),fGr);\n${end}`)
    : f;
}
// extra: that folder, for a look that needs it.
export function change(look: Look, kind: Kind, extra: Parts | null) {
  if (look.extra.length && !extra) throw Error('This look needs what is in extra/');
  return (s: Shader) => {
    Object.assign(s.uniforms, VALUES);
    const { vertexShader, fragmentShader } = s;
    try {
      const here = swap(
        swap(vertexShader, '#include <common>', '#include <common>\nvarying vec3 vFw;'),
        '#include <project_vertex>',
        PLACE,
      );
      s.vertexShader = kind === 'leaf' ? (of(look, extra, 'leaves')?.wind(here) ?? here) : here;
      s.fragmentShader = text(fragmentShader, look, kind, extra);
    } catch (e) {
      // A thing with a shader all of its own stays as it is on Normal. Our own materials are looked after by a test.
      console.warn('This one keeps its plain light', e);
      Object.assign(s, { vertexShader, fragmentShader });
    }
  };
}
