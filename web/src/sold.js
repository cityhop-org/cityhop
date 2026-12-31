// Flats sold in the last year, on the floor where they are: a lit band around the building, and a price pin on it.
// Tile field s: [[building number, floors, [[unit, floor or 0, price in $1000, "2026-07"], ...]], ...], newest sale first.
import * as T from '../vendor/three.module.min.js';
import {tiles} from './world.js';
import {mSold} from './materials.js';
import {inside} from './buildings/footprint.js';
import {homesNear,homesReach} from './sold-homes.js';
const S=512,OUT=.3,MONTH=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const money=k=>k>=1000?'$'+(k/1000).toFixed(k<10000?2:1).replace(/\.?0+$/,'')+'M':'$'+k+'K';
export const when=m=>MONTH[+m.slice(5)-1]+' '+m.slice(0,4);
export const middle=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length>>1;return s.length%2?s[n]:Math.round((s[n-1]+s[n])/2)};
// How many of these sales have the same price and month as one of them. A deal for many homes is often written down for each of them
// at its full price, so from MANY on it is not shown as the price of one.
export const MANY=3;
export function alike(list){const n=new Map(),key=s=>s.price+' '+s.month;for(const s of list)n.set(key(s),(n.get(key(s))||0)+1);return s=>n.get(key(s))||0}
// The outline, box and height of every building in a tile, to tell what stands in front of a pin.
export const hulls=(entries,outlines,ground)=>outlines.map((P,n)=>{if(!P)return null;let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,lo=1e9,hi=-1e9;for(const[x,y]of P){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);const h=ground(x,y);lo=Math.min(lo,h);hi=Math.max(hi,h)}const z=(lo+hi)/2;return{P,x0,y0,x1,y1,z,top:z+entries[n][0]/10}});
// Called once per tile while it is built. Returns the mesh of bands, or nothing.
export function soldFloors(t,entries,outlines,ground,material=mSold){
 t.hulls=hulls(entries.b,outlines,ground);
 const p=[];t.sold=[];
 for(const[n,floors,sales]of entries.s||[]){const q=t.hulls[n];if(!q)continue;const count=alike(sales.map(s=>({price:s[2],month:s[3]}))),own=sales.filter(s=>count({price:s[2],month:s[3]})<MANY);const each=(q.top-q.z)/floors,by=new Map();
  for(const[unit,floor,price,month]of sales){if(!by.has(floor))by.set(floor,[]);by.get(floor).push({unit,price,month})}
  t.sold.push({q,each,count:sales.length,middle:own.length?middle(own.map(s=>s[2])):0,worth:s=>count(s)<MANY?money(s.price):'',floors:by});
  let turn=0;q.P.forEach(([x,y],i)=>{const[a,b]=q.P[(i+1)%q.P.length];turn+=x*b-a*y});const s=turn>0?1:-1;
  for(const f of by.keys())if(f){const a=q.z+(f-1)*each+each*.12,b=q.z+f*each-each*.12;q.P.forEach(([x,y],i)=>{const[u,v]=q.P[(i+1)%q.P.length],l=Math.hypot(u-x,v-y);if(l<.05)return;const dx=(u-x)/l*OUT,dy=(v-y)/l*OUT,nx=dy*s,ny=-dx*s,X=x+nx-dx,Y=y+ny-dy,U=u+nx+dx,V=v+ny+dy;p.push(X,a,-Y,U,a,-V,U,b,-V,X,a,-Y,U,b,-V,X,b,-Y)})}}
 if(!p.length)return;const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));t.soldMesh=new T.Mesh(g,material);t.soldMesh.renderOrder=2;return t.soldMesh}
// The point of an outline nearest to the rider, so a pin sits on the side they can see.
export function facing(P,x,y){let best=[0,0],bd=1e9;P.forEach(([a,b],i)=>{const[c,d]=P[(i+1)%P.length],dx=c-a,dy=d-b,u=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1))),X=a+dx*u,Y=b+dy*u,far=Math.hypot(X-x,Y-y);if(far<bd){bd=far;best=[X,Y]}});return best}
// Whether another building stands between two points [x, y, height] in world metres.
export function hidden(a,b,own,near){const steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/6);for(let i=1;i<steps;i++){const u=i/steps,x=a[0]+(b[0]-a[0])*u,y=a[1]+(b[1]-a[1])*u,z=a[2]+(b[2]-a[2])*u;for(const t of near)for(const q of t.hulls||[]){if(!q||q===own||z>q.top)continue;const X=x-t.i*S,Y=y-t.j*S;if(X>q.x0&&X<q.x1&&Y>q.y0&&Y<q.y1&&inside(q.P,X,Y))return true}}return false}
const REACH=170,LEVEL=60,MOST=14;
// Pins to show now: one per lit floor near the rider's own height, or one summary per building from the street.
export function soldNear(me,on){const near=[];for(const t of tiles.values()){if(t.soldMesh)t.soldMesh.visible=on;if(on&&(t.sold||t.homes)&&Math.hypot(Math.max(t.i*S-me.x,0,me.x-t.i*S-S),Math.max(t.j*S-me.y,0,me.y-t.j*S-S))<(t.homes?homesReach(me):REACH))near.push(t)}
 const eye=[me.x,me.y,(me.h||0)+(me.z||0)+3],found=[];
 for(const t of near)for(const b of t.sold||[]){const[x,y]=facing(b.q.P,me.x-t.i*S,me.y-t.j*S),X=t.i*S+x,Y=t.j*S+y,flat=Math.hypot(X-me.x,Y-me.y);if(flat>REACH)continue;
  const add=(key,z,price,more,title)=>{const far=Math.hypot(flat,z-eye[2]);b.pins??=new Map();let o=b.pins.get(key);if(!o)b.pins.set(key,o={d:{kind:'unit',text:title},price,more});o.d.x=X;o.d.y=Y;o.z=z;found.push({o,far,q:b.q})};
  if((me.z||0)<12){add('all',b.q.z+7,b.middle?money(b.middle):'Sold',b.count>1?b.count+' sold':'1 sold',`${b.count} sold in the last year, ${b.middle?`middle price ${money(b.middle)}`:'many at one price, perhaps for all of them'}`);continue}
  for(const[f,list]of b.floors)if(f){const z=b.q.z+(f-.5)*b.each;if(Math.abs(z-eye[2])<LEVEL){const s=list[0];add(f,z,b.worth(s)||'Sold',`${s.unit}, ${when(s.month)}${list.length>1?` +${list.length-1}`:''}`,'Sold: '+list.map(s=>`${s.unit} ${b.worth(s)||'price not clear'} ${when(s.month)}`).join(' · '))}}}
 found.push(...homesNear(near,me));found.sort((a,b)=>a.far-b.far);const out=[];for(const f of found){if(out.length>=MOST)break;if(!hidden(eye,[f.o.d.x,f.o.d.y,f.o.z],f.q,near))out.push(f)}return out}
