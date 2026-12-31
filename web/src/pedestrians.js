import * as T from '../vendor/three.module.min.js';
import {hgt,S} from './tile-mesh.js';

// 2017 NHTS walking + cycling peaks, Spring 2021 NextGen newsletter p.3.
// The weights and peak density (one walker per 45 m) are gameplay estimates.
const hourly=[.03,.02,.01,.01,.02,.06,.24,.56,.94,.66,.59,.72,1,.78,.72,.95,.78,.87,1,.7,.41,.24,.13,.07];
export function activity(hour){
 const h=(hour%24+24)%24,i=Math.floor(h);
 return hourly[i]+(hourly[(i+1)%24]-hourly[i])*(h-i);
}
export function route(points){
 const segments=[];let length=0;
 for(let i=1;i<points.length;i++){
  const [x,y]=points[i-1],dx=points[i][0]-x,dy=points[i][1]-y,d=Math.hypot(dx,dy);
  if(!d)continue;
  segments.push({x,y,dx:dx/d,dy:dy/d,start:length,end:length+d});
  length+=d;
 }
 return {segments,length};
}
export function position(path,travel){
 const l=path.length;if(!l)return null;
 const phase=travel%(2*l),reverse=phase>=l,d=reverse?2*l-phase:phase;
 const s=path.segments.find(q=>q.end>=d),u=d-s.start;
 return [s.x+s.dx*u,s.y+s.dy*u,Math.atan2(s.dx,s.dy)+(reverse?Math.PI:0)];
}
function populate(tile){
 const people=[];
 let seed=(Math.imul(tile.i,73856093)^Math.imul(tile.j,19349663)^7141)>>>0;
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 for(const points of tile.walks){
  const path=route(points);
  if(path.length<12)continue;
  for(let i=Math.floor(path.length/45+rand());i>0;i--){
   people.push({tile,path,start:rand()*2*path.length,speed:1.05+rand()*.65,threshold:rand(),
    size:.9+rand()*.2,width:.84+rand()*.38,shirt:shirts[Math.floor(rand()*shirts.length)],skin:skins[Math.floor(rand()*skins.length)]});
  }
 }
 return people;
}
const shirts=[0x237ab1,0xffa434,0x419377,0xcc4e66,0xe7dfcf,0x7755aa],skins=[0x874e34,0xe6ab82,0xb8754d,0x613821];
const limit=64;
export function pedestrians(scene,tiles){
 const mesh=new T.InstancedMesh(new T.SphereGeometry(1,8,6),new T.MeshLambertMaterial(),limit*11);
 mesh.frustumCulled=false;mesh.count=0;scene.add(mesh);
 const part=new T.Object3D(),base=new T.Object3D(),color=new T.Color(),cache=new WeakMap();
 let nearby=[],time=0;
 function draw(x,y,z,w,h,d,c,angle=0){
  part.position.set(x,y,z);part.scale.set(w,h,d);part.rotation.x=angle;part.updateMatrix();
  mesh.setMatrixAt(mesh.count,part.matrix.premultiply(base.matrix));
  mesh.setColorAt(mesh.count++,color.setHex(c));
 }
 function sync(me){
  nearby=[];
  for(const t of tiles.values()){
   if(!t.walks||Math.abs((t.i+.5)*S-me.x)>S/2+350||Math.abs((t.j+.5)*S-me.y)>S/2+350)continue;
   if(!cache.has(t))cache.set(t,populate(t));
   nearby.push(...cache.get(t));
  }
 }
 function step(dt,me,hour,enabled){
  mesh.count=0;time+=dt;
  if(!enabled||me.z>300)return;
  const density=activity(hour),visible=[];
  for(const p of nearby){
   if(p.threshold>density)continue;
   const t=p.tile,travel=p.start+time*p.speed,[x,y,a]=position(p.path,travel);
   const X=t.i*S+x,Y=t.j*S+y,r=Math.hypot(X-me.x,Y-me.y);
   if(r<300)visible.push({p,X,Y,a,r,travel,height:hgt(t,x,y)+.11});
  }
  visible.sort((a,b)=>a.r-b.r);
  for(const {p,X,Y,a,travel,height} of visible.slice(0,limit)){
   const swing=Math.sin(travel*4.6)*.39;
   base.position.set(X,height+.035*Math.abs(swing),-Y);base.rotation.y=-a;
   base.scale.set(p.size*p.width,p.size,p.size);base.updateMatrix();
   draw(0,1.17,0,.21,.39,.15,p.shirt);
   draw(0,1.64,-.015,.128,.16,.132,p.skin);
   draw(0,1.73,.01,.135,.095,.14,0x352723);
   for(const side of [-1,1]){
    const angle=side*swing,z=Math.sin(angle),c=Math.cos(angle);
    draw(side*.098,.9-.43*c,-.43*z,.087,.49,.094,0x273449,angle);
    draw(side*.098,.9-.84*c,-.84*z-.045,.084,.064,.15,0x242329);
    draw(side*.225,1.39-.26*c,.26*z,.066,.31,.074,p.shirt,-angle);
    draw(side*.225,1.39-.57*c,.57*z,.056,.095,.06,p.skin,-angle);
   }
  }
  if(mesh.count){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true}
 }
 return {sync,step,mesh};
}
