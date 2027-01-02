// Depth that one sees from the side: glass stands back behind its frame, and the joints between bricks lie in the shade of the brick above.
import { swap } from '../light.ts';
export function relief(text: string) {
  let f = text;
  const put = (line: string, by: string) => {
    f = swap(f, line, by);
  };
  put(
    '\n vec2 e=smoothstep(vec2(fr),vec2(fr)+a,u)',
    `\n float side=0.;if(fd<60.&&all(greaterThan(u,vec2(fr)))&&all(lessThan(u,vec2(1.-fr)))){vec2 v=u+fe.xy/max(fe.z,.12)*(k==4?.08:.11)*(1.-smoothstep(35.,60.,fd))/fm,o=max(vec2(fr)-v,v-vec2(1.-fr));
 if(max(o.x,o.y)>0.)side=o.x*fm.x>o.y*fm.y?.62:(v.y>.5?.42:.85);else u=v;}
 vec2 e=smoothstep(vec2(fr),vec2(fr)+a,u)`,
  );
  put(' float cur=h2(vec2(vS.y,5.));', ' if(side>0.){g=0.;c*=side;}float cur=h2(vec2(vS.y,5.));');
  put(
    'q=q2;b=b2*1.5;}',
    `q=q2;b=b2*1.5;vec3 L=(viewMatrix*vec4(uSun,0.)).xyz;vec2 m=vec2(dot(L,fa),dot(L,fb));if(k==12)m=m.yx;float up=dot(L,normalize(cross(fa,fb)))*fq;
if(up>0.){vec2 b3,q3=bricks(u+s+m/max(up,.2)*.012,vec2(.21,.075),w,b3);c*=1.-.5*q.y*(1.-q3.y)*(1.-smoothstep(6.,14.,fd));}}`,
  );
  return f;
}
