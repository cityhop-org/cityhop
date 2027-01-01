// A peregrine falcon, in the same square style as the bunny. It flaps to climb, holds its wings out to glide and folds them to dive.
import * as T from '../../vendor/three.module.min.js';
// How far the wings are folded (0 out, 1 in) and how hard they beat (0 to 1).
export const wings=({air,v,vz,dive})=>!air?{fold:.92,beat:0}:dive?{fold:.8,beat:0}:{fold:.06,beat:vz>1?1:v<12?.7:.12};
export function falcon(){const g=new T.Group(),body=new T.Group(),lam=c=>new T.MeshLambertMaterial({color:c}),slate=lam('#4c5d70'),dark=lam('#242d38'),cream=lam('#efe6d2'),bar=lam('#6d6558'),gold=lam('#f0b429'),ink=lam('#0a0a0a');g.add(body);
 const box=(to,m,w,h,d,x,y,z)=>{const o=new T.Mesh(new T.BoxGeometry(w,h,d),m);o.position.set(x,y,z);to.add(o);return o};
 box(body,slate,.5,.26,1.05,0,.78,.05);box(body,cream,.46,.22,.9,0,.58,0);for(const z of[-.25,0,.25])box(body,bar,.47,.04,.05,0,.52,z);
 box(body,dark,.42,.36,.42,0,.9,-.66);box(body,cream,.34,.12,.3,0,.74,-.7);box(body,gold,.14,.12,.16,0,.84,-.93);box(body,ink,.08,.1,.08,0,.77,-1);for(const s of[-1,1]){box(body,gold,.03,.13,.13,s*.215,.92,-.74);box(body,ink,.035,.08,.08,s*.22,.92,-.75)}
 const tail=new T.Group();tail.position.set(0,.78,.55);box(tail,slate,.36,.07,.55,0,0,.26);box(tail,dark,.38,.075,.1,0,0,.46);body.add(tail);
 const legs=new T.Group();for(const s of[-1,1]){box(legs,cream,.12,.22,.14,s*.14,.36,.1);box(legs,gold,.1,.24,.1,s*.14,.14,.08);box(legs,gold,.16,.06,.26,s*.14,.03,.02)}body.add(legs);
 // Each wing bends in two places: at the shoulder and half way out.
 const arms=[-1,1].map(s=>{const inner=new T.Group(),outer=new T.Group();inner.position.set(s*.24,.84,-.16);box(inner,slate,.72,.08,.56,s*.36,0,.08);box(inner,dark,.72,.07,.12,s*.36,-.005,.4);outer.position.set(s*.72,0,0);box(outer,slate,.62,.06,.42,s*.31,0,.04);box(outer,dark,.3,.065,.34,s*.72,0,.08);inner.add(outer);body.add(inner);return{s,inner,outer}});
 let fold=.92,beat=0,t=0;
 return{g,move(dt,at){const want=wings(at),k=Math.min(1,dt*7);fold+=(want.fold-fold)*k;beat+=(want.beat-beat)*k;t+=dt*(5+9*beat);const up=Math.sin(t)*beat*.75,tip=Math.sin(t-.9)*beat*.6;
  for(const{s,inner,outer}of arms){inner.rotation.set(0,-s*fold*1.52,s*(up+.1-fold*.2));outer.rotation.set(0,-s*fold*.1,s*(tip-.06))}
  legs.rotation.x=at.air?1.25:0;legs.position.set(0,at.air?.28:0,at.air?.12:0);tail.scale.x=at.air&&!at.dive?1.35:1;body.position.y=at.air?-Math.sin(t)*beat*.08:Math.abs(Math.sin(t*1.5))*Math.min(.08,Math.abs(at.v)*.03);body.rotation.z=-at.turn*.28}}}
