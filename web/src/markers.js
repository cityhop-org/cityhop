// Place markers: a small icon for the type of place, with its name when there is room. Drawn as HTML over the 3D view,
// so text stays sharp and nearer places can push away farther ones instead of piling up.
import * as T from '../vendor/three.module.min.js';
import {lookUp} from './links.js';
import {zipAt} from './geo.js';
import {layerPlaces} from './layers.js';
export const TYPES={food:['Food','#ff9f5a','M7 3v6a2.5 2.5 0 0 0 5 0V3M9.500 11.500V21M17 21V3c-3 2-3 7 0 9'],coffee:['Coffee','#d8a878','M4 9h12v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM16 10h2a2 2 0 0 1 0 5h-2M8 3v3M12 3v3'],shop:['Shops','#c79bff','M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2'],
 fuel:['Gas','#ff6b6b','M5 21V5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v16M3 21h13M8 7h3M14 12h2a1.500 1.500 0 0 1 1.500 1.500V16a1.500 1.500 0 0 0 3 0V9l-3-3'],bank:['Banks','#7fd1ff','M3 9l9-6 9 6zM6 9v9M10 9v9M14 9v9M18 9v9M3 21h18'],
 health:['Health','#5fe0c0','M9.500 4h5v5.500H20v5h-5.500V20h-5v-5.500H4v-5h5.500z'],civic:['Schools and civic','#ffd166','M5 21V4h13l-3 4 3 4H5'],home:['Home tax values','#4ade80','M4 11l8-7 8 7v10H4zM10 21v-6h4v6'],building:['Named buildings','#aab3c0','M6 21V3h12v18M10 7h4M10 11h4M10 15h4']};
const ALL={...TYPES,layer:['Layer','#ffd166',TYPES.civic[2]]};
const OF={restaurant:'food',fast_food:'food',pub:'food',bar:'food',ice_cream:'food',cafe:'coffee',fuel:'fuel',bank:'bank',atm:'bank',dentist:'health',clinic:'health',hospital:'health',doctors:'health',pharmacy:'health',veterinary:'health',building:'building',shop:'shop',car_rental:'shop'};
export const typeOf=c=>OF[c]||'civic';
// Choose what to show, nearest first. Boxes are [x, y, name width] in pixels; a name that would overlap is dropped to its icon, an icon that would overlap is hidden.
export function layout(items,mode,size=1,busy=[]){const taken=[...busy],out=[],clash=b=>taken.some(t=>b[0]<t[2]&&b[2]>t[0]&&b[1]<t[3]&&b[3]>t[1]),r=15*size;
 for(const m of items){const icon=[m.x-r,m.y-r,m.x+r,m.y+r];if(clash(icon))continue;const wants=mode==='names'||mode==='near'&&m.d<(m.p?.type==='home'?60:130),full=[icon[0],icon[1],m.x+r+m.w*size+12,icon[3]],named=wants&&!clash(full);taken.push((named?full:icon).map((v,i)=>v+(i<2?-4:4)));out.push({m,named});if(out.length>=24)break}return out}
const NS='http://www.w3.org/2000/svg',ruler=globalThis.document?.createElement('canvas').getContext('2d');
export function markers(root,tiles,cam){
 const live=new Map(),v=new T.Vector3();let chosen=[];
 const make=p=>{const[label,color,d]=ALL[p.type],e=document.createElement(p.address?'a':'div'),i=document.createElement('i'),s=document.createElementNS(NS,'svg'),q=document.createElementNS(NS,'path'),n=document.createElement('span');s.setAttribute('viewBox','0 0 24 24');q.setAttribute('d',p.cat==='school'?'M2 9l10-5 10 5-10 5zM6 12v5l6 3 6-3v-5M22 9v8':d);s.append(q);i.append(s);n.textContent=p.name;e.className='mk';e.title=p.address?`${p.address}: search for its listing`:p.layer?`${p.name}\n${p.layer.source}, ${p.layer.updated}`:`${p.name}, ${label}`;if(p.address)Object.assign(e,{href:lookUp(p.address,zipAt(p.x,p.y)),target:'_blank',rel:'noopener noreferrer'});e.style.setProperty('--c',color);e.append(i,n);root.append(e);return e};
 const screen=p=>{v.set(p.x,p.z,-p.y).project(cam);return v.z<1?[(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight]:null};
 return{pick(me,ui,busy,skip=()=>false){const near=[];if(ui.markers!=='off')for(const t of tiles.values())for(const p of t.places||[]){p.type??=typeOf(p.cat);if(!ui.types[p.type]||p.type==='home'&&(p.listed??=skip(p.x,p.y)))continue;const d=Math.hypot(p.x-me.x,p.y-me.y);if(p.type==='home'?d<110&&me.z<70:d<ui.distance)near.push({p,d})}
   if(ui.markers!=='off'){const extra=layerPlaces(me,ui.distance);for(let i=near.length;i--;)if(near[i].p.cat==='school'&&extra.some(({p})=>p.cat==='school'&&Math.hypot(p.x-near[i].p.x,p.y-near[i].p.y)<60))near.splice(i,1);near.push(...extra)} // a layer says more than the plain map name
   near.sort((a,b)=>a.d-b.d);const items=[],seen=[];for(const o of near){if(o.p.type!=='home'&&seen.some(q=>q.name===o.p.name&&Math.hypot(q.x-o.p.x,q.y-o.p.y)<70))continue;const at=screen(o.p);if(!at||at[0]<-40||at[0]>innerWidth+40||at[1]<-40||at[1]>innerHeight+40)continue;seen.push(o.p);if(!o.p.w){ruler.font='600 13px system-ui';o.p.w=Math.min(190,ruler.measureText(o.p.name).width)}items.push({p:o.p,d:o.d,x:at[0],y:at[1],w:o.p.w})}
   chosen=layout(items,ui.markers,ui.scale,busy);const keep=new Set(chosen.map(c=>c.m.p));for(const[p,e]of live)if(!keep.has(p)){e.remove();live.delete(p)}
   for(const{m,named}of chosen){let e=live.get(m.p);if(!e)live.set(m.p,e=make(m.p));e.classList.toggle('named',named);e.style.opacity=Math.min(1,Math.max(.35,1.25-m.d/ui.distance))}},
  move(){for(const[p,e]of live){const at=screen(p);e.style.visibility=at?'visible':'hidden';if(at)e.style.transform=`translate(${at[0].toFixed(1)}px,${at[1].toFixed(1)}px)`}},count:()=>live.size}}
