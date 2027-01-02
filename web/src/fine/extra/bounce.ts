// Darker corners as in corners.ts, and with them the light that walls and ground throw on what is close to them: a sunny pavement brightens the
// wall beside it, a red wall tints the street. The colours are those of the picture before this one.
import type { Recipe } from '../corners.ts';
import { WHERE } from '../corners.ts';
import { VALUES } from '../light.ts';
const WORK = `${WHERE}uniform sampler2D uLast;uniform mat4 uBack;uniform float uTurn;
vec3 at(ivec2 i,vec2 s){float z=far(i);return vec3(((vec2(i)+.5)/s*2.-1.)*uFarP.xy*z,-z);}
void main(){ivec2 i=ivec2(gl_FragCoord.xy),S=textureSize(uFar,0),E=S-1;vec2 s=vec2(S);vec3 P=at(i,s);float z=-P.z;
if(z>uFarP.w*.97){gl_FragColor=vec4(0.,0.,0.,1.);return;}
vec3 l=P-at(max(i-ivec2(1,0),ivec2(0)),s),r=at(min(i+ivec2(1,0),E),s)-P,b=P-at(max(i-ivec2(0,1),ivec2(0)),s),t=at(min(i+ivec2(0,1),E),s)-P;
vec3 N=normalize(cross(i.x>0&&(i.x==E.x||abs(l.z)<abs(r.z))?l:r,i.y>0&&(i.y==E.y||abs(b.z)<abs(t.z))?b:t)),V=normalize(-P),gi=vec3(0.);
float R=mix(1.6,7.,smoothstep(8.,120.,z)),W=R*5.,px=min(W/z/uFarP.y*s.y*.5,s.y*.33),vis=0.;
if(px<1.5){gl_FragColor=vec4(0.,0.,0.,1.);return;}
P+=N*z*.0015;int k=(i.x&3)*4+(i.y&3);float turn=fract(float((k*7+(i.x>>1&1)*3)&15)/16.+uTurn),start=fract(float((k*5+3)&15)/16.+uTurn*1.618);
for(int a=0;a<3;a++){float f=(float(a)+turn)*1.04719755;vec2 w=vec2(cos(f),sin(f));vec3 D=vec3(w,0.),O=D-dot(D,V)*V,X=normalize(cross(D,V)),F=N-X*dot(N,X);
float L=max(length(F),1e-4),n=sign(dot(O,F))*acos(clamp(dot(F,V)/L,-1.,1.));vec2 h=vec2(cos(n+1.5707963),cos(n-1.5707963)),low=h,lit=h;
for(int j=0;j<10;j++){float e=(float(j)+start)/10.;vec2 o=w*max(e*e*px,1.3);for(int g=0;g<2;g++){ivec2 c=i+ivec2(round(g==0?o:-o));if(any(lessThan(c,ivec2(0)))||any(greaterThan(c,E)))continue;
vec3 d=at(c,s)-P;float m=length(d),q=dot(d/m,V),nl=dot(d/m,N);h[g]=max(h[g],mix(low[g],q,clamp(2.-m/R*2.,0.,1.)));
if(q>lit[g]){if(nl>0.&&m<W){vec4 u=uBack*vec4(P+d,1.);vec2 v=u.xy/u.w*.5+.5;if(all(lessThan(abs(v-.5),vec2(.5)))){vec3 C=textureLod(uLast,v,0.).rgb;gi+=C*C*nl*(acos(lit[g])-acos(q))*(1.-m/W);}}lit[g]=q;}}}
float A=-acos(clamp(h[1],-1.,1.)),B=acos(clamp(h[0],-1.,1.)),C=cos(n),Q=2.*sin(n);vis+=L*((C+A*Q-cos(2.*A-n))+(C+B*Q-cos(2.*B-n)))*.25;}
gl_FragColor=vec4(gi*.23,mix(clamp(vis/3.,0.,1.),1.,smoothstep(.55,.95,z/uFarP.w)));}`;
const SMOOTH = `${WHERE}uniform sampler2D uA;
void main(){ivec2 i=ivec2(gl_FragCoord.xy),E=textureSize(uA,0)-1;float m=far(i),w=0.;vec4 s=vec4(0.);
for(int y=-2;y<2;y++)for(int x=-2;x<2;x++){ivec2 c=clamp(i+ivec2(x,y),ivec2(0),E);float k=max(0.,1.-abs(far(c)-m)/(.04*m+.05))+1e-4;s+=texelFetch(uA,c,0)*k;w+=k;}gl_FragColor=s/w;}`;
// How far away something on the screen is, for the materials.
export const DEEP = `uniform highp sampler2D uFar;uniform vec4 uFarP;
float deep(ivec2 i){float d=texelFetch(uFar,i,0).r;return uFarP.z*uFarP.w/(uFarP.w-d*(uFarP.w-uFarP.z));}`;
// What a material asks: how dark the corner is, and in fGi the light that comes from around.
export const BOUNCE = `uniform sampler2D uAo;uniform vec3 uCorner;vec3 fGi=vec3(0.);
float corner(float z){if(uCorner.z<=0.)return 1.;vec2 p=gl_FragCoord.xy*uCorner.xy*vec2(textureSize(uAo,0))-.5;ivec2 i=ivec2(floor(p)),E=textureSize(uAo,0)-1;vec2 f=p-vec2(i);vec4 s=vec4(0.);float w=0.;
for(int y=0;y<2;y++)for(int x=0;x<2;x++){ivec2 c=clamp(i+ivec2(x,y),ivec2(0),E);float k=(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y)/(.01+abs(deep(c)-min(z,uFarP.w))/z)+1e-4;s+=texelFetch(uAo,c,0)*k;w+=k;}
s/=w;fGi=s.rgb*PI*uCorner.z;return mix(1.,s.a,uCorner.z);}`;
export const bounce = (): Recipe => ({
  work: WORK,
  smooth: SMOOTH,
  far: 420,
  uniforms: { uLast: VALUES.uLast, uBack: VALUES.uBack, uTurn: VALUES.uTurn },
});
