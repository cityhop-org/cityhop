// Every texture and material. All drawn in code, so they cost no download.
import * as T from '../vendor/three.module.min.js';
import { HIGH, ROW, STEP, WIDE } from './buildings/sheet.ts';
import type { Sheet } from './buildings/sheet.ts';
import { none, time } from './water.ts';

// What a building surface is. The shader draws bricks, boards, shingles and glass from this number.
export const K = {
  PLAIN: 0,
  BRICK: 1,
  SIDING: 2,
  SHINGLE: 3,
  WINDOW: 4,
  DOOR: 5,
  GARAGE: 6,
  LEAF: 7,
  STONE: 8,
  OFFICE: 9,
  STUCCO: 10,
  LOUVER: 11,
  SOLDIER: 12,
  MULCH: 13,
  BATTEN: 14,
  SHOP: 15,
  GLOW: 16,
  NEON: 17,
}; // NEON: a tube of light, dull by day. Its extra numbers are those of GLOW.
// GLOW: a plain surface that is lit at night, as strongly as its first extra number says, times one plus the second

const NOISE = `float h2(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}`;

// One material for all buildings. uv is in metres on walls and roofs, and 0..1 on windows and doors.
// vS = kind, light seed, frame painted (far view), style. c = colour, gB = bump slope along u and v (what a normal map would hold),
// gG = how glassy, gL = window light at night. Fine patterns fade out before they get smaller than a pixel.
const night = { value: 0 };
// 1 when the estimated details close by are on, see garden.ts: then bricks differ more, walls are darker at the foot, and asphalt is unevenly worn.
export const rich = { value: 1 };
export const mBuild = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
// What makes a plain shader one for walls. By itself, so that another version of the material begins with this and not with what weather.ts or
// fine/ have put on mBuild by then: they put it on that one too.
export const wallShader = (s: Parameters<T.Material['onBeforeCompile']>[0]) => {
  s.uniforms.uNight = night;
  s.uniforms.uRich = rich;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aS;flat varying vec4 vS;varying vec2 vU;')
    .replace('#include <color_vertex>', '#include <color_vertex>\nvColor*=vColor;vS=aS;vU=uv;');
  s.fragmentShader = s.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
flat varying vec4 vS;varying vec2 vU;uniform float uNight,uRich;float gG,gL;vec3 gT=vec3(1.);vec2 gB;vec3 gE;${NOISE}
float bar(float x,float c,float w,float a){return 1.-smoothstep(w,w+a,abs(x-c));}
vec2 bricks(vec2 p,vec2 z,vec2 w,out vec2 b){float r=floor(p.y/z.y);p.x+=mod(r,2.)*z.x*.5;vec2 i=floor(p/z),f=p-i*z,d=min(f,z-f),e=1.-smoothstep(vec2(.005),vec2(.005)+max(vec2(.004),w),d);b=-e*sign(f-z*.5);return vec2(h2(i+7.),max(e.x,e.y));}`,
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
{vec3 c=diffuseColor.rgb;vec2 u=vU,w=fwidth(u),b=vec2(0.),q;gG=0.;gL=0.;gB=vec2(0.);gE=vec3(0.);int k=int(vS.x+.5);
if(k==1||k==12){if(k==12){u=u.yx;w=w.yx;}float near=1.-smoothstep(.009,.026,max(w.y,w.x*.35));q=bricks(u,vec2(.21,.075),w,b);float t=ns(u*vec2(1.3,2.1))*.5+ns(u*vec2(4.7,13.))*.5;
 c*=.82+.34*t;c=mix(c,vec3(.42,.39,.34),.13*(1.-near));c=mix(c,c*(.68+.66*q.x)*mix(vec3(1.),vec3(1.06,.97,.9),q.x),near);c=mix(c,mix(vec3(.42,.39,.34),c,.25),q.y*near*.8);c*=mix(vec3(1.),q.x>.9?vec3(.5,.47,.5):q.x>.74?vec3(.78,.74,.76):q.x<.13?vec3(1.3,1.22,1.1):vec3(1.04),near*(1.-q.y)*uRich);gB=b*near*.55;if(k==12)gB=gB.yx;}
else if(k==2){float e=.17,f=fract(u.y/e),near=1.-smoothstep(.02,.06,w.y),i=floor(u.y/e);c*=.94+.1*ns(vec2(u.x*.6+i*9.,i));float l=1.-smoothstep(0.,.16+w.y/e,f);c*=1.-near*.34*l;gB=vec2(0.,near*(.5*l-.1));c*=1.-step(.995,fract(u.x/3.6+h2(vec2(i,3.))))*.2*near;}
else if(k==3){vec2 z=vec2(.33,.145);float near=1.-smoothstep(.03,.085,w.y),r=floor(u.y/z.y),x=u.x/z.x+h2(vec2(r,1.));vec2 f=vec2(fract(x),fract(u.y/z.y));float t=h2(vec2(floor(x),r));
 c*=.72+.24*ns(u*.7)+.16*ns(u*vec2(3.,7.));c*=mix(1.,.74+.5*t,near);c*=1.-near*(.45*(1.-smoothstep(0.,.14+w.y/z.y,f.y))+.3*bar(f.x,0.,.02,w.x/z.x+.02));c*=1.+(h2(floor(u*90.))-.5)*.14*near;gB=vec2((t-.5)*.12,-.18)*near;}
else if(k==4||k==9||k==15){vec2 n=vec2(2.),a=max(w,.004);float fr=vS.z>.5?.09:.045,id=vS.y;if(k==9){id=floor(h2(floor(u)+vS.y)*255.);u=fract(u);fr=.03;}else if(k==15)fr=.03;else if(vS.w>1.5)n=vec2(4.,2.);else if(vS.w>.5)n=vec2(2.,3.);
 vec2 e=smoothstep(vec2(fr),vec2(fr)+a,u)*smoothstep(vec2(fr),vec2(fr)+a,1.-u);float g=e.x*e.y;if(k==9)g=vS.w>.5?e.x*mix(.55,1.,smoothstep(.2,.2+a.y,u.y))*(1.-smoothstep(.95,.95+a.y,u.y)):e.x*smoothstep(.2,.2+a.y,u.y)*(1.-smoothstep(.86,.86+a.y,u.y));
 if(k==4){vec2 m=abs(fract(u*n+.5)-.5)/n;g=min(g,min(smoothstep(.007,.007+a.x,m.x),smoothstep(.006,.006+a.y,m.y)));g=min(g,smoothstep(.018,.018+a.y,abs(u.y-.5)));if(vS.w>1.5)g=min(g,smoothstep(.03,.03+a.x,abs(u.x-.5)));}
 if(k==15){if(vS.w>.5)g=min(g,min(smoothstep(.03,.03+a.x,abs(u.x-.5)),smoothstep(.02,.02+a.y,u.y-.02)));g=min(g,smoothstep(.006,.006+a.y,abs(u.y-.78)));}
 float cur=h2(vec2(vS.y,5.));vec3 room=vec3(.02,.025,.03);if(k==9&&vS.w>1.5){room=c*.5;gT=c*2.1;c*=.72;}
 if(k==4){float dr=smoothstep(.27,.2,min(u.x,1.-u.x)*(1.+.6*cur))*step(.35,cur)+step(1.-.35*cur,u.y)*step(cur,.6);room=mix(room,vec3(.2,.19,.165),min(1.,dr)*.7);}
 if(k==15)room=mix(vec3(.10,.09,.075),vec3(.03),smoothstep(.1,.6,u.y))*(.6+.8*ns(vec2(u.x*14.+vS.y,floor(u.y*5.))));
 c=mix(c,room*(smoothstep(1.,.82,u.y)*.6+.4),g);gG=g;gL=k==15?g*(.35+.5*ns(vec2(u.x*14.+vS.y,u.y*5.))):g*step(id,k==9?70.:115.)*(.55+.45*u.y)*(k==9?.55:1.);}
else if(k==5){vec2 f=vec2(fract(u.x*2.),u.y);float a=max(w.x*2.,.01),pa=bar(f.x,.5,.3,a)*max(max(bar(f.y,.2,.12,a),bar(f.y,.52,.13,a)),bar(f.y,.84,.075,a)),inr=bar(f.x,.5,.24,a)*max(max(bar(f.y,.2,.1,a),bar(f.y,.52,.11,a)),bar(f.y,.84,.058,a));
 float gl=vS.w>.5?inr*step(.35,f.y):0.;c*=1.-.45*(pa-inr);c=mix(c,vec3(.03,.04,.045),gl);gG=gl;gL=gl*step(vS.y,150.);if(vS.z>.5)c=mix(vec3(.8,.78,.72),c,bar(u.x,.5,.42,a)*step(u.y,.95));}
else if(k==6){float n=vS.w>.5?8.:4.,r=u.y*4.,a=max(w.y*4.,.02),ax=max(w.x*n,.02);vec2 f=fract(vec2(u.x*n,r));float pa=bar(f.x,.5,.36,ax)*bar(f.y,.5,.31,a),inr=bar(f.x,.5,.31,ax)*bar(f.y,.5,.25,a);c*=1.-.35*(pa-inr);c*=1.-.5*bar(f.y,0.,.02,a);
 float gl=r>3.?inr:0.;c=mix(c,vec3(.03,.04,.05),gl);gG=gl;gL=gl*step(vS.y,40.);c*=mix(1.,.55,smoothstep(.93,1.,u.y));if(vS.z>.5)c=mix(vec3(.8,.78,.72),c,bar(u.x,.5,.46,w.x)*step(u.y,.93));}
else if(k==7||k==13){float near=1.-smoothstep(.02,.12,w.x),t=ns(u*22.)*.6+ns(u*47.)*.4;c*=mix(.9,.35+1.25*t,near);gB=vec2(ns(u*22.+9.)-.5,t-.5)*1.4*near;}
else if(k==8||k==10){c*=.88+.1*ns(u*1.1)+.1*ns(u*6.);c*=1.+(h2(floor(u*70.))-.5)*.14*(1.-smoothstep(.008,.03,w.x));}
else if(k==11){float n=.075,f=fract(u.y/n),near=1.-smoothstep(.02,.07,w.y);c*=1.-near*.5*(1.-smoothstep(0.,.45,f));gB=vec2(0.,.5*(f-.3))*near;}
else if(k==14){float f=fract(u.x/.4),near=1.-smoothstep(.05,.2,w.x);c*=1.-near*.35*bar(f,.13,.015,.03);gB=vec2(near*(bar(f,.1,.01,.04)-bar(f,0.,.01,.04)),0.);}
if(uRich>0.&&(k==1||k==2||k==8||k==10||k==14)){float y=vU.y+.5*ns(vec2(vU.x*.9,3.));c*=1.-uRich*(.34*(1.-smoothstep(-.1,1.1,y))+.1*smoothstep(.55,.9,ns(vec2(vU.x*1.7,vU.y*.16))));}
if(k==16)gE=c*vS.y/255.*(1.+vS.z);if(k==17){gE=c*vS.y/255.*(1.4+vS.z);c=mix(c,vec3(.5),.72);}
diffuseColor.rgb=c;}`,
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
{vec3 px=dFdx(vViewPosition),py=dFdy(vViewPosition);vec2 ux=dFdx(vU),uy=dFdy(vU);vec3 t=px*uy.y-py*ux.y,b=py*ux.x-px*uy.x;float d=max(dot(t,t),dot(b,b)),z=ux.x*uy.y-ux.y*uy.x;if(d>0.&&dot(gB,gB)>0.)normal=normalize(normal+(t*gB.x+b*gB.y)*inversesqrt(d)*sign(z));}`,
    )
    .replace(
      '#include <opaque_fragment>',
      `if(gG>0.){vec3 V=normalize(vViewPosition),r=reflect(-V,normal);float e=dot(r,(viewMatrix*vec4(0.,1.,0.,0.)).xyz),f=.16+.84*pow(1.-abs(dot(V,normal)),4.);
 outgoingLight+=mix(vec3(.045,.06,.035)*(1.-.8*uNight),fogColor,smoothstep(.02,.2,e+.09*ns(r.xy*9.+vS.y)))*(gT==vec3(1.)?f:max(f,.42))*gT*gG*.85;}
outgoingLight+=gE*uNight+vec3(1.,.62,.26)*gL*uNight*(.65+.5*fract(vS.y*.37));
#include <opaque_fragment>`,
    );
};
mBuild.onBeforeCompile = wallShader;
// All versions of it, for those two to know them by.
export const walls = new Set<T.Material>([mBuild]);
// Shop signs. Each is two triangles, and the shader puts the board, its edge, the icon and the letters on them, in the pixels the sign is
// thought to have: 72 high. which: the letters of all signs of a square, one after another, as places on the sheet.
// aInk: the colour, and where the icon is or 0 for plain letters without a board. aLine: the first letter, how many, how wide each is here and on
// the sheet. aSize: how wide the sign is, and where its letters begin.
const signs = new Set<T.MeshLambertMaterial>();
const LETTERS = `uniform sampler2D uSheet,uWhich;varying vec2 vU;flat varying vec4 vInk,vLine;flat varying vec2 vSize;
vec3 lin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
float cover(float d,float f){return clamp(d/f+.5,0.,1.);}
vec3 over(vec3 a,vec3 b,float k,float far){return mix(lin(mix(a,b,k)),mix(lin(a),lin(b),k),far);}`;
const SIGN = `{const vec2 Z=vec2(${WIDE}.,${HIGH}.);vec2 p=vU,a=dFdx(p),b=dFdy(p),f=max(abs(a)+abs(b),vec2(1e-3));
float u=length(a),v=length(b),foot=max(u,v),far=smoothstep(1.,3.,foot),blur=max(smoothstep(8.,14.,min(u,v)),smoothstep(22.,40.,foot)),k=0.,q=(p.x-vSize.y)/vLine.z,n=vInk.a<.5?0.:floor(q);
// Letters from the sheet. Seen from so far that one would run into the next on the sheet, they are an even gray.
if(vLine.y>0.&&n>=0.&&n<vLine.y){int i=int(vLine.x+n);vec2 at=floor(texelFetch(uWhich,ivec2(i%256,i/256),0).rg*255.+.5)*vec2(${STEP}.,${ROW}.),s=vec2(vLine.w/vLine.z,1.);
k=mix(textureGrad(uSheet,(at+vec2((q-n)*vLine.w,p.y))/Z,a*s/Z,b*s/Z).r,.24*cover(15.-abs(p.y-37.),f.y),blur);}
vec3 ink=vInk.rgb/255.;
if(vInk.a<.5){diffuseColor=vec4(lin(ink),k);}
else{vec3 dark=vec3(.0745,.0784,.0863),edge=vec3(.294,.306,.333);float m=vSize.y>0.?36.:vSize.x*.5;
vec2 o=vec2(p.x-m,p.y-36.);float i=0.;if(max(abs(o.x),abs(o.y))<24.)i=mix(textureGrad(uSheet,(vec2(vInk.a*${STEP}.+24.,36.)+o)/Z,a/Z,b/Z).r,.2,blur);
float rim=max(cover(3.-min(p.x,vSize.x-p.x),f.x),cover(3.-min(p.y,${ROW}.-p.y),f.y));if(vSize.y>0.)rim=max(rim,cover(1.-abs(p.x-72.),f.x)*min(1.,2./f.x));
vec3 c=over(dark,vec3(.957,.957,.945),k,far);c=mix(c,lin(ink),i);c=mix(c,lin(edge),rim);diffuseColor=vec4(c,1.);}}`;
export function mSign(sheet: Sheet, which: T.Texture) {
  const m = new T.MeshLambertMaterial({
    emissive: '#fff',
    emissiveIntensity: 0.12 + 0.8 * night.value,
    transparent: true,
    alphaTest: 0.05,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSheet = { value: sheet.texture };
    s.uniforms.uWhich = { value: which };
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aInk,aLine;attribute vec2 aSize;varying vec2 vU;flat varying vec4 vInk,vLine;flat varying vec2 vSize;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvU=uv;vInk=aInk;vLine=aLine;vSize=aSize;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${LETTERS}`)
      .replace('#include <map_fragment>', SIGN)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance*=diffuseColor.rgb;');
  };
  signs.add(m);
  sheet.users++;
  m.addEventListener('dispose', () => {
    if (!signs.delete(m)) return;
    which.dispose();
    if (!--sheet.users) sheet.texture.dispose();
  });
  return m;
}
// Stall lines in car parks: only near the rider, since they are thinner than a pixel further off.
export const mLine = new T.MeshLambertMaterial({
  color: '#dcdcd6',
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: -5,
  polygonOffsetUnits: -75,
});
mLine.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);');
  s.fragmentShader = s.fragmentShader.replace(
    '#include <color_fragment>',
    'float far=length(vViewPosition);if(far>110.)discard;diffuseColor.a*=.8*(1.-smoothstep(45.,110.,far));',
  );
};
// Light that lamps throw on the ground at night, added on top of whatever lies there. Vertex colour is the light.
export const mPool = new T.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: 0,
  blending: T.AdditiveBlending,
  depthWrite: false,
  side: T.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: -6,
  polygonOffsetUnits: -90,
  visible: false,
});
// lit: how many windows have a light on. More than k on a dark day.
export const setNight = (k: number, lit = k) => {
  night.value = lit;
  mPool.opacity = k;
  mPool.visible = k > 0.02;
  for (const m of signs) m.emissiveIntensity = 0.12 + 0.8 * lit;
};

export const mRoad = new T.MeshLambertMaterial({
  vertexColors: true,
  side: T.DoubleSide,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -4,
  polygonOffsetUnits: -60,
});
mRoad.onBeforeCompile = (s) => {
  s.uniforms.uRich = rich; // grain on asphalt and concrete, blades on planted strips
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vG;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=position.xz;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec2 vG;uniform float uRich;${NOISE}`)
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
{float d=length(vViewPosition),n=1.-smoothstep(10.,45.,d),grass=step(1.12*diffuseColor.r,diffuseColor.g);diffuseColor.rgb*=1.+(ns(vG*1.3)-.5)*mix(.12,.4,grass)+(ns(vG*vec2(38.,31.))-.5)*n*mix(.16,.75,grass)+(ns(vG.yx*83.)-.5)*n*mix(.12,.5,grass);
// Worn asphalt: broad lighter and darker areas, nothing with an edge.
if(uRich>0.&&diffuseColor.r<.22&&abs(diffuseColor.r-diffuseColor.b)<.04)diffuseColor.rgb*=1.+uRich*((ns(vG*.13)-.45)*.32+(ns(vG*.6+3.)-.5)*.12);}`,
    );
};

// 1 in a dense city: paved between the buildings, where a suburb has lawns.
export const paved = { value: 0 };
// Ground: the aerial gives broad colour; the GPU adds grass detail and corrects the photo's blue-green cast.
// How much of each ground is painted over.
const trusts = new WeakMap<T.Material, { value: number }>();
export const trustOf = (m: T.Material) => trusts.get(m);
// dry: in a desert gravel lies where elsewhere grass grows. What the picture shows as really green stays green. 1 over painted ground, 2 over an
// aerial photo, which is mostly left as it is.
export function ground(map: T.Texture, wet: T.Texture = none, dry: 0 | 1 | 2 = 0) {
  const m = new T.MeshLambertMaterial({ map }),
    trust = { value: 1 };
  trusts.set(m, trust); // how much grass to paint over the photo: less once the sharp photo is in
  // The picture of the water is this square's own, and only this material knows it. The one for dry land is everybody's.
  if (wet !== none)
    m.addEventListener('dispose', () => {
      wet.dispose();
    });
  m.onBeforeCompile = (s) => {
    s.uniforms.uT = trust;
    s.uniforms.uC = paved;
    s.uniforms.uD = { value: dry };
    s.uniforms.uW = { value: wet };
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vG;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec2 vG;uniform float uT,uC,uTime,uD;uniform sampler2D uW;${NOISE}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{vec3 c=diffuseColor.rgb;float l=dot(c,vec3(.3,.6,.1)),g=smoothstep(-.01,.035,c.g-c.r),dist=length(vViewPosition),near=1.-smoothstep(25.,140.,dist),close=1.-smoothstep(8.,38.,dist);
vec3 grass=mix(vec3(.05,.085,.02),vec3(.17,.25,.075),smoothstep(.0,.35,l));
if(uD>0.){float lush=smoothstep(.084,.112,c.g-.5*(c.r+c.b));vec3 sand=mix(vec3(.27,.2,.135),vec3(.56,.46,.34),smoothstep(.02,.34,l))*(.9+.22*ns(vG*.21));grass=mix(sand*(1.+(ns(vG*3.1)-.5)*.1+(step(.72,ns(vG*17.))-.25)*.3*close),grass*1.15,lush);g=uD>1.5?-.3:1.;c*=uD>1.5?vec3(1.34,1.26,1.12):vec3(1.);}
float green=mix(1.,smoothstep(.012,.04,c.g-max(c.r,c.b)),uC);vec2 q=abs(fract(vG/1.5)-.5);float joint=smoothstep(.485,.495,max(q.x,q.y))*close;
vec3 slab=vec3(.40,.39,.37)*(.75+.5*smoothstep(0.,.4,l))*(1.-.25*joint)*(1.+(ns(vG*.6)-.5)*.16+(ns(vG*vec2(38.,31.))-.5)*.14*close);
c=mix(c,grass,(.45+.5*g)*uT);
c*=1.+near*((ns(vG*9.)-.5)*.35+(ns(vG*1.7)-.5)*.3)*mix(.45,1.,uT);
c*=1.+close*((ns(vG*vec2(38.,31.))-.5)*.7+(ns(vG.yx*vec2(83.,71.))-.5)*.5)*mix(.5,1.,uT);c*=mix(vec3(.82,.8,.66),vec3(1.),step(.9,uT));diffuseColor.rgb=mix(slab,c,green);
vec4 w=texture2D(uW,vMapUv);if(w.r+w.g>.02){float wave=ns(vG*.11+uTime*.35)*.5+ns(vG.yx*.33-uTime*.6)*.3+ns(vG*1.1+uTime*.9)*.2*near,low=clamp(1.-abs(dot(normalize(vNormal),normalize(vViewPosition))),0.,1.);
vec3 sand=vec3(.62,.52,.36)*(.88+.2*ns(vG*.7)+.14*close*ns(vG*31.)),blue=mix(vec3(.018,.085,.12),vec3(.16,.33,.44),low*low)*(.8+.45*wave);
diffuseColor.rgb=mix(diffuseColor.rgb,sand,smoothstep(.35,.65,w.g));diffuseColor.rgb=mix(diffuseColor.rgb,blue,smoothstep(.4,.6,w.r));}}`,
      );
  };
  return m;
}

// Trees. Near ones are cards of leaves cut out of this picture; far ones are plain lumps with leafy shading.
function leaves() {
  const N = 128,
    d = new Uint8Array(N * N * 4);
  let s = 7;
  const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N * N * 4; i++) d[i] = i % 4 === 3 ? 0 : 150;
  for (let i = 0; i < 230; i++) {
    const r = Math.sqrt(R()) * 48,
      t = R() * 6.283,
      x = 64 + Math.cos(t) * r,
      y = 64 + Math.sin(t) * r,
      a = R() * 6.283,
      L = 5 + R() * 5,
      W = L * 0.5,
      v = 120 + R() * 135,
      ca = Math.cos(a),
      sa = Math.sin(a);
    for (let j = -10; j <= 10; j++)
      for (let k = -10; k <= 10; k++) {
        const p = (k * ca + j * sa) / L,
          q = (-k * sa + j * ca) / W;
        if (Math.abs(p) > 1 || Math.abs(q) > 1 - p * p) continue;
        const m = (((y + j) | 0) * N + ((x + k) | 0)) * 4;
        d[m] = d[m + 1] = d[m + 2] = Math.abs(q) < 0.15 ? v * 0.75 : v;
        d[m + 3] = 255;
      }
  }
  for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) d.fill(255, (j * N + i) * 4, (j * N + i) * 4 + 4); // solid corner, used by trunks
  const t = new T.DataTexture(d, N, N);
  t.colorSpace = T.SRGBColorSpace;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
export const mLeaf = new T.MeshLambertMaterial({
  map: leaves(),
  alphaTest: 0.4,
  vertexColors: true,
  side: T.DoubleSide,
});
// A tree with a lamp at its foot has this place on the leaf picture, which is as plain as the one of all trunks: see palm() in desert.ts.
export const LIT = 0.032;
function litFromBelow(s: { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> }) {
  s.uniforms.uNight = night;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vLit;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLit=vec2(step(abs(uv.x-${LIT}),.002),position.y);`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vLit;uniform float uNight;')
    .replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\nif(vLit.x>.5)totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.82,.52)*uNight*mix(1.9,.85,vLit.y);',
    );
}
// Leaf cards keep the crown's rounded normals whichever way they face, so a tree is lit as one mass.
mLeaf.onBeforeCompile = (s) => {
  litFromBelow(s);
  s.fragmentShader = s.fragmentShader.replace(
    '#include <normal_fragment_begin>',
    'float faceDirection=1.;vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;',
  );
};
export const mTree = new T.MeshLambertMaterial({ vertexColors: true });
mTree.onBeforeCompile = (s) => {
  litFromBelow(s);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vG;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=(instanceMatrix*vec4(position,1.)).xyz;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vG;${NOISE}`)
    .replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n{float t=ns(vG.xy*1.7+vG.z)*.5+ns(vG.zy*1.9-vG.x)*.5,f=ns(vG.xy*5.+vG.z*3.);diffuseColor.rgb*=.45+.8*t+.3*(f-.5);if(vColor.g>vColor.r*1.05&&dot(normalize(vNormal),normalize(vViewPosition))<.62*ns(vG.xy*3.1+vG.z*2.3)-.02)discard;}',
    );
};

// Materials all tiles share. world.ts must not dispose these when a tile goes away.
export const mSold = new T.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: 0.68,
  depthWrite: false,
  side: T.DoubleSide,
}); // floors with a recent sale
export const mGlow = new T.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: -5,
  polygonOffsetUnits: -75,
}); // around a house with a recent sale
export const mHere = mGlow.clone();
mHere.color.set('#ffe9a8'); // around the house someone looked up
export const shared = new Set<T.Material | T.BufferGeometry>([
  mGlow,
  mHere,
  mSold,
  mBuild,
  mRoad,
  mLine,
  mPool,
  mLeaf,
  mTree,
]);
