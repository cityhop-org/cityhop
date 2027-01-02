// Materials close by, all worked out in the shader, so nothing is downloaded: rooms behind windows, joints with depth, the grain of plaster and
// stone, stones in the asphalt, blades in the grass, and what glass and water reflect. Each is gone before it gets smaller than a pixel.
import { reflected, swap } from './light.ts';
import type { Look } from './looks.ts';
// u: the spot on the glass in metres from the lower left corner, r: the way the eye looks, with z into the room, size: of the room.
const ROOM = `vec3 inside(vec2 u,vec3 r,vec3 z,float id,out float lamp){r.z=max(r.z,.02);vec3 t=vec3((r.x>0.?z.x-u.x:u.x)/max(abs(r.x),1e-4),(r.y>0.?z.y-u.y:u.y)/max(abs(r.y),1e-4),z.z/r.z);
float m=min(t.x,min(t.y,t.z));vec3 p=vec3(u,0.)+r*m,w=mix(vec3(.30,.27,.22),vec3(.24,.27,.29),h2(vec2(id,2.)))*(.7+.6*h2(vec2(id,9.)));float deep=exp(-p.z*.38);
vec3 c;if(m==t.z){c=w*.8;float f=h2(vec2(id,floor(p.x*1.1)));c*=p.y<.5+f*1.3?.35+.5*f:1.;c=mix(c,vec3(.25,.17,.12),step(abs(p.x-z.x*.5),.45)*step(abs(p.y-1.65),.3)*step(.5,f));}
else if(m==t.x){c=w*.9;c*=p.y<.9&&h2(vec2(id,floor(p.z)))>.5?.5:1.;}else if(r.y>0.){c=vec3(.42);}else c=mix(vec3(.16,.10,.06),vec3(.2,.2,.19),step(.5,h2(vec2(id,4.))))*(.8+.3*step(.5,fract(p.x*3.)));
vec2 l=abs(p.xz-z.xz*.5);lamp=m==t.y&&r.y>0.&&max(l.x,l.y)<.35?3.:.35+.9/(1.+dot(p-vec3(z.x*.5,z.y,z.z*.5),p-vec3(z.x*.5,z.y,z.z*.5))*.35);return c*deep*.55;}`;
const WATER = `vec3 swell(vec2 p,float t,float k){vec2 e=vec2(.05,0.);
#define W(q) (ns((q)*.35+t*vec2(.5,.2))*1.2+ns((q).yx*.9-t*vec2(.3,.8))*.5+ns((q)*2.3+t*vec2(-.9,.7))*.2+ns((q).yx*5.1+t)*.07)
float h=W(p);vec2 g=vec2(W(p+e.xy*4.)-h,W(p+e.yx*4.)-h)/.2;return normalize(vec3(-g.x*k,1.,-g.y*k));}`;
export function BUILD(text: string, look: Look) {
  let f = text;
  const put = (line: string, by: string) => {
    f = swap(f, line, by);
  };
  // The reflection of the city in place of one plain colour, each pane a little out of line.
  put(
    'outgoingLight+=mix(vec3(.045,.06,.035)*(1.-.8*uNight),fogColor,smoothstep(.02,.2,e+.09*ns(r.xy*9.+vS.y)))',
    `vec3 R=inverseTransformDirection(r,viewMatrix);R=normalize(R+(vec3(h2(floor(vU)+vS.y),h2(floor(vU)+vS.y+3.),h2(floor(vU)+vS.y+5.))-.5)*.035+(ns(vFw.xz*.45+vFw.y*.6)-.5)*.007);
 outgoingLight+=uSunC*fSun*pow(max(dot(R,uSun),0.),900.)*6.*gG;
 outgoingLight+=${look.mirror ? reflected(look, 'R', 'inverseTransformDirection(nonPerturbedNormal,viewMatrix)', '60.') + '*1.15' : 'mix(vec3(.045,.06,.035)*(1.-.8*uNight),fogColor*mix(1.,.6,clamp(R.y,0.,1.)),smoothstep(.02,.2,e+.09*ns(r.xy*9.+vS.y)))'}`,
  );
  if (!look.detail) return f;
  put('float bar(float x,float c', `${ROOM}\nfloat bar(float x,float c`);
  // How the eye looks at the wall: metres to the right, up and into it, for each metre of the way.
  put(
    'int k=int(vS.x+.5);',
    `int k=int(vS.x+.5);float fd=length(vViewPosition);vec3 fe=vec3(0.),fa=vec3(1.,0.,0.),fb=vec3(0.,1.,0.);vec2 fm=vec2(1.);float fq=1.;
{vec3 px=dFdx(vViewPosition),py=dFdy(vViewPosition);vec2 ux=dFdx(vU),uy=dFdy(vU);float z=ux.x*uy.y-ux.y*uy.x;if(abs(z)>1e-12){vec3 a=-(px*uy.y-py*ux.y)/z,b=-(py*ux.x-px*uy.x)/z,e=-vViewPosition/fd;fm=vec2(length(a),length(b));a/=max(fm.x,1e-5);b/=max(fm.y,1e-5);fa=a;fb=b;float y=dot(e,normalize(cross(a,b)));fq=-sign(y);fe=vec3(dot(e,a),dot(e,b),abs(y));}}`,
  );
  // Joints lie deeper than the bricks: looked at from the side, the edge of a brick hides them.
  put(
    'q=bricks(u,vec2(.21,.075),w,b);',
    `q=bricks(u,vec2(.21,.075),w,b);if(fd<14.){vec2 s=(k==12?fe.yx:fe.xy)/max(fe.z,.25)*.011*q.y*(1.-smoothstep(8.,14.,fd));vec2 b2,q2=bricks(u+s,vec2(.21,.075),w,b2);q=q2;b=b2*1.5;}`,
  );
  put(
    'vec3 room=vec3(.02,.025,.03);',
    `vec3 room=vec3(.02,.025,.03);float fl=1.,fs=1.-smoothstep(70.,130.,fd);if(fs>0.&&(k==4||k==9&&vS.w<1.5)){vec2 M=fm;vec3 Z=vec3(max(3.2,M.x+1.6),2.75,4.2);vec2 o=k==9?vec2(.2,0.)+u*M:vec2((Z.x-M.x)*(.2+.6*h2(vec2(vS.y,1.))),.75)+u*M;Z.y=max(Z.y,(k==9?0.:.75)+M.y+.1);
 float l;room=mix(room,inside(o,fe,Z,id+vS.y*3.,l),fs);fl=mix(1.,l*1.25,fs);}`,
  );
  put('step(id,k==9?70.:115.)*(.55+.45*u.y)', 'step(id,k==9?70.:115.)*mix(.55+.45*u.y,1.,k==15?0.:fs)*fl');
  // Plaster, stone and boards up close. Flatter at night: the rider's lamp shines along the wall, and would make pepper of it.
  put(
    'if(uRich>0.&&(k==1',
    `if(fd<30.&&(k==1||k==2||k==8||k==10||k==12||k==14)){float a=1.-smoothstep(12.,30.,fd),g=k==10?1.:k==8?.8:.45;vec2 e=vec2(.006,0.),p=vU;
 #define G(q) (ns((q)*60.)*.6+ns((q)*140.)*.4+ns((q)*9.)*.8)
 float h=G(p);gB+=vec2(G(p+e.xy)-h,G(p+e.yx)-h)*-1.1*(1.-.75*uNight)*g*a;c*=1.+(h-.9)*.22*g*a;if(k==8){vec2 j=abs(fract(p/vec2(1.2,.6)+vec2(step(.5,fract(p.y/1.2))*.5,0.))-.5)*vec2(1.2,.6);float l=1.-smoothstep(.006,.014,.0+min(.6-j.x,.3-j.y));c*=1.-.35*l*a;}}
if(uRich>0.&&(k==1`,
  );
  return f;
}
// Small bumps of the ground, lit by the sun. h: how high it is, in metres.
const TILT = `vec3 tilt(vec3 n,float h){vec3 x=dFdx(-vViewPosition),y=dFdy(-vViewPosition),a=cross(y,n),b=cross(n,x);float d=dot(x,a);return normalize(abs(d)*n-sign(d)*(dFdx(h)*a+dFdy(h)*b));}`;
export function ROAD(text: string, look: Look) {
  if (!look.detail) return text;
  let f = text;
  const put = (line: string, by: string) => {
    f = swap(f, line, by);
  };
  put(
    'varying vec2 vG;uniform float uRich;',
    `varying vec2 vG;uniform float uRich,uAbove;float fH,fTar,fGr;
// How far it is to the closest edge between stones, and what colour the stone has.
vec2 stones(vec2 p){vec2 i=floor(p),f=p-i;float a=9.,b=9.,c=0.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 g=vec2(x,y),o=fract(sin(vec2(dot(i+g,vec2(127.1,311.7)),dot(i+g,vec2(269.5,183.3))))*43758.5);float d=length(g+o-f);if(d<a){b=a;a=d;c=o.x;}else b=min(b,d);}return vec2(b-a,c);}`,
  );
  put(
    '// Worn asphalt: broad lighter',
    `float tar=(1.-grass)*step(diffuseColor.r,.25)*step(abs(diffuseColor.r-diffuseColor.b),.05);fTar=tar;fH=0.;fGr=grass;
if(d<32.){float a=1.-smoothstep(9.,32.,d);if(tar>.5){vec2 s=stones(vG*70.),l=stones(vG*.3+ns(vG*1.1)*.3+ns(vG*7.)*.05);float top=smoothstep(.02,.4,s.x);
 diffuseColor.rgb*=mix(1.,(.72+.36*top)*(.8+.5*s.y*s.y),a);fH=top*.0035*a;float cr=(1.-smoothstep(.0,.016,l.x))*smoothstep(.6,.66,ns(vG*.13+4.))*a;diffuseColor.rgb*=1.-.6*cr;fH-=cr*.006;}
 else if(grass<.5){float g=ns(vG*90.)*.6+ns(vG*190.)*.4;diffuseColor.rgb*=1.+(g-.5)*.2*a;fH=g*.0012*a;}
 else fH=ns(vG*vec2(40.,37.))*.02*a;}
// Worn asphalt: broad lighter`,
  );
  put('void main() {', `${TILT}\nvoid main() {`);
  put('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=tilt(normal,fH);');
  // Where tyres have been it shines a little against the sun.
  put(
    '#include <opaque_fragment>',
    `{vec3 V=normalize(vViewPosition),H=normalize(V+(viewMatrix*vec4(uSun,0.)).xyz);outgoingLight+=uSunC*fSun*fTar*pow(max(dot(normal,H),0.),42.)*.22;}\n#include <opaque_fragment>`,
  );
  return f;
}
export function GROUND(text: string, look: Look) {
  let f = text;
  const put = (line: string, by: string) => {
    f = swap(f, line, by);
  };
  put('varying vec2 vG;uniform float uT', `uniform float uAbove;float fWet,fH,fGr;varying vec2 vG;uniform float uT`);
  put('vec4 w=texture2D(uW,vMapUv);', 'vec4 w=texture2D(uW,vMapUv);fWet=smoothstep(.4,.6,w.r)*(1.-step(.5,w.g));');
  if (look.detail) {
    // Blades: thin strokes that lean all ways, darker at their foot.
    put(
      'diffuseColor.rgb=mix(slab,c,green);',
      `fH=0.;fGr=green*(uD>0.?.0:1.)*smoothstep(-.005,.03,c.g-c.r);if(dist<36.&&fGr>.05){float a=(1.-smoothstep(10.,36.,dist))*fGr,t=ns(vG*.9)*6.;vec2 q=vG+vec2(sin(t),cos(t))*.06;
 float b=max(ns(vec2(q.x*95.+q.y*21.,q.y*17.)),max(ns(vec2(q.x*80.-q.y*37.,q.y*21.+9.)),ns(vec2(q.y*88.+q.x*13.,q.x*19.+5.))));float tip=smoothstep(.45,.95,b);c*=mix(1.,.42+1.05*tip,a);c=mix(c,c*vec3(1.18,1.08,.6),a*step(.78,ns(vG*31.))*tip);fH=tip*.022*a;}
diffuseColor.rgb=mix(slab,c,green);`,
    );
    put('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=tilt(normal,fH);');
  }
  // Water: the sky and the far shore in it, clearer the flatter one looks, and the sun on the waves.
  put(
    '#include <opaque_fragment>',
    `if(fWet>.01){float d=length(vViewPosition);vec3 V=normalize(cameraPosition-vFw),n=swell(vFw.xz,uTime,.26/(1.+d*.012)),R=reflect(-V,n);R.y=abs(R.y);float F=.03+.97*pow(1.-max(dot(V,n),0.),5.);
 outgoingLight=mix(outgoingLight,${look.mirror ? reflected(look, 'R', 'vec3(0.,1.,0.)', '600.') : 'fogColor*fogColor'},min(F,.85)*fWet);outgoingLight+=uSunC*fSun*fWet*pow(max(dot(R,uSun),0.),260.)*3.;}\n#include <opaque_fragment>`,
  );
  put('void main() {', `${WATER}\n${look.detail ? TILT : ''}\nvoid main() {`);
  return f;
}
