// Shadows that are sharp where they begin and get wider the farther away is what throws them, as the sun is no point. First it looks how far
// that is, then over how wide a spot to ask. The spots are turned for each dot, so that no steps show.
const DOT = 'float turn=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2831853;';
export const soft = (n: number) => `${Array.from({ length: n }, (_, i) => `uniform highp sampler2D uS${i};`).join('')}
uniform mat4 uSM[${n}];uniform float uDot[${n}];uniform float uDeep[${n}];uniform float uShade;
float under(highp sampler2D s,vec2 p,float z){vec2 S=vec2(textureSize(s,0)),q=p*S-.5,f=fract(q);ivec2 i=ivec2(floor(q));
vec4 t=step(vec4(z),vec4(texelFetch(s,i,0).r,texelFetch(s,i+ivec2(1,0),0).r,texelFetch(s,i+ivec2(0,1),0).r,texelFetch(s,i+ivec2(1,1),0).r));return mix(mix(t.x,t.y,f.x),mix(t.z,t.w,f.x),f.y);}
float taps(highp sampler2D s,vec3 p,float dot1,float deep){${DOT}float one=1./float(textureSize(s,0).x),most=max(2.5*one,min(1.1/dot1*one,.02)),a=0.,b=0.;
for(int i=0;i<8;i++){float r=sqrt((float(i)+.5)/8.),w=float(i)*2.3999632+turn;float d=textureLod(s,p.xy+vec2(cos(w),sin(w))*r*most,0.).r;if(d<p.z-.0000002){a+=d;b+=1.;}}
if(b<.5)return 1.;float wide=clamp((p.z-a/b)*deep*.022/dot1*one,1.4*one,most);float k=0.;
for(int i=0;i<14;i++){float r=sqrt((float(i)+.5)/14.),w=float(i)*2.3999632+turn;k+=under(s,p.xy+vec2(cos(w),sin(w))*r*wide,p.z);}return k/14.;}
float sunlit(vec3 P,vec3 N,float off){if(uShade<=0.)return 1.;float nl=dot(N,uSun),k=1.,left=1.;vec3 q;float e;if(nl<-.05&&off<.1)return 1.;
${Array.from(
  { length: n },
  (_, i) =>
    `q=(uSM[${i}]*vec4(P+N*(uDot[${i}]*(1.6+2.5*(1.-abs(nl)))+off),1.)).xyz;e=max(abs(q.x-.5),abs(q.y-.5));if(e<.48&&q.z<1.){float w=left*(1.-smoothstep(.42,.48,e));k-=w*(1.-taps(uS${i},q,uDot[${i}],uDeep[${i}]));left-=w;if(left<.01)return k;}`,
).join('\n')}
return k;}`;
