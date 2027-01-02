// How far away something on the screen is, for the materials.
export const DEEP = `uniform highp sampler2D uFar;uniform vec4 uFarP;
float deep(ivec2 i){float d=texelFetch(uFar,i,0).r;return uFarP.z*uFarP.w/(uFarP.w-d*(uFarP.w-uFarP.z));}`;
// What is really there in glass, water and wet streets: it follows the reflected ray over the screen until it meets something, and takes its
// colour. Where the ray leaves the screen, the reflection of mirror.ts is taken, which shows the city all around but not from quite this spot.
export const SEEN = `uniform sampler2D uLast;uniform mat4 uNow,uLastM;
vec3 seen(vec3 P,vec3 R,vec3 N,float near){vec3 all=mirror(R,P,near);if(uCorner.z<=0.)return all;
float z=(uNow*vec4(P,1.)).w;if(z>300.)return all;vec3 from=P+N*(.02+z*.0025);float t=(.06+z*.004)*(1.+.3*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))),last=0.;ivec2 S=textureSize(uFar,0);
for(int i=0;i<26;i++){vec4 c=uNow*vec4(from+R*t,1.);vec2 v=c.xy/c.w*.5+.5;if(c.w<.4||any(greaterThan(abs(v-.5),vec2(.498))))return all;
float d=c.w-deep(ivec2(v*vec2(S)));if(d>0.){if(d>t*.35+.15)return all;float a=last,b=t;for(int j=0;j<6;j++){float m=(a+b)*.5;c=uNow*vec4(from+R*m,1.);v=c.xy/c.w*.5+.5;if(c.w>deep(ivec2(v*vec2(S))))b=m;else a=m;}
c=uNow*vec4(from+R*b,1.);v=c.xy/c.w*.5+.5;if(abs(c.w-deep(ivec2(v*vec2(S))))>.12+b*.03)return all;
vec4 u=uLastM*vec4(from+R*b,1.);v=u.xy/u.w*.5+.5;vec2 e=smoothstep(vec2(.5),vec2(.42),abs(v-.5));vec3 C=textureLod(uLast,v,0.).rgb;return mix(all,C*C,e.x*e.y*(1.-smoothstep(90.,180.,b)));}
last=t;t=t*1.3+.02;}return all;}`;
