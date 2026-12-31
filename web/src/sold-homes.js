// Homes sold, outside New York: a soft glow around the house and a price pin over it. The data is one file per county, see
// docs/housing.md. A sale's position is often the street in front, so each one looks for the building it most likely means.
import * as T from '../vendor/three.module.min.js';
import {money,when,facing,hulls} from './sold.js';
import {mGlow} from './materials.js';
const S=512,FAR=45,SMALL=35,WALL=5,RING=3.2,HOUSE=1,MOST=40;   // metres, and square metres for SMALL: below it is a shed
export const months=(a,b)=>(+b.slice(0,4)-+a.slice(0,4))*12+(+b.slice(5,7)-+a.slice(5,7));
export const area=P=>Math.abs(P.reduce((t,[x,y],i)=>{const[u,v]=P[(i+1)%P.length];return t+x*v-u*y},0))/2;
// [[building number, [sale, ...]], ...]. The closest pairs are settled first. A house takes one sale, since each sale is of another
// home; condos and small apartment buildings may share. What finds nothing near is left out.
export function match(sales,outlines,kinds){const pairs=[],boxes=outlines.map((P,n)=>!P||area(P)<SMALL?null:P.reduce((b,[x,y])=>[Math.min(b[0],x),Math.min(b[1],y),Math.max(b[2],x),Math.max(b[3],y)],[1e9,1e9,-1e9,-1e9]));
 sales.forEach((s,i)=>boxes.forEach((b,n)=>{if(!b||Math.hypot(Math.max(b[0]-s[0],0,s[0]-b[2]),Math.max(b[1]-s[1],0,s[1]-b[3]))>FAR)return;const[x,y]=facing(outlines[n],s[0],s[1]),d=Math.hypot(x-s[0],y-s[1]);if(d<=FAR)pairs.push([d,i,n])}));
 pairs.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const done=new Set(),got=new Map();
 for(const[,i,n]of pairs){if(done.has(i))continue;const own=got.get(n);if(own&&(sales[i][4]===0||kinds[n]===HOUSE))continue;done.add(i);own?own.push(sales[i]):got.set(n,[sales[i]])}
 for(const list of got.values())list.sort((a,b)=>a[3]<b[3]?1:-1);return[...got]}
// Called once per tile while it is built: all glows of the tile in one mesh, or nothing.
export function soldHomes(t,{sales,newest},entries,outlines,ground,material=mGlow){const p=[],c=[];t.homes=[];t.hulls??=hulls(entries,outlines,ground);
 for(const[n,list]of match(sales,outlines,entries.map(b=>b[1]))){const P=outlines[n],hs=P.map(([x,y])=>ground(x,y)),top=Math.max(...hs)+entries[n][0]/10,k=Math.max(.35,1-months(list[0][3],newest)/36);
  t.homes.push({P,top,q:t.hulls[n],sales:list});let turn=0;P.forEach(([x,y],i)=>{const[u,v]=P[(i+1)%P.length];turn+=x*v-u*y});const s=turn>0?1:-1,add=(x,h,y,a)=>{p.push(x,h,-y);c.push(1,1,1,a)};
  P.forEach(([x,y],i)=>{const[u,v]=P[(i+1)%P.length],l=Math.hypot(u-x,v-y);if(l<.05)return;const nx=(v-y)/l*s,ny=-(u-x)/l*s,h=hs[i],g=hs[(i+1)%P.length],X=x+nx*.12,Y=y+ny*.12,U=u+nx*.12,V=v+ny*.12,W=Math.min(WALL,entries[n][0]/10);
   add(X,h,Y,.8*k);add(U,g,V,.8*k);add(U,g+W,V,0);add(X,h,Y,.8*k);add(U,g+W,V,0);add(X,h+W,Y,0);             // up the wall
   const ax=x+nx*RING,ay=y+ny*RING,bx=u+nx*RING,by=v+ny*RING,H=ground(ax,ay)+.3,G=ground(bx,by)+.3;
   add(X,h+.3,Y,.75*k);add(U,g+.3,V,.75*k);add(bx,G,by,0);add(X,h+.3,Y,.75*k);add(bx,G,by,0);add(ax,H,ay,0)})}  // and out over the lawn
 if(!p.length)return;const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('color',new T.Float32BufferAttribute(c,4));t.soldMesh=new T.Mesh(g,material);t.soldMesh.renderOrder=2;return t.soldMesh}
const middle=P=>{const b=P.reduce((b,[x,y])=>[Math.min(b[0],x),Math.min(b[1],y),Math.max(b[2],x),Math.max(b[3],y)],[1e9,1e9,-1e9,-1e9]);return[(b[0]+b[2])/2,(b[1]+b[3])/2]};
// Homes ahead whose pin may show, nearest first; sold.js leaves out the hidden ones. From the air you see farther.
export const homesReach=me=>Math.min(700,190+(me.z||0)*4);
export function homesNear(tiles,me){const far=homesReach(me),found=[],sin=Math.sin(me.a||0),cos=Math.cos(me.a||0);
 for(const t of tiles)for(const h of t.homes||[]){h.at??=middle(h.P);const x=t.i*S+h.at[0],y=t.j*S+h.at[1],d=Math.hypot(x-me.x,y-me.y,h.top-(me.h||0)-(me.z||0));if(d>far||(x-me.x)*sin+(y-me.y)*cos<Math.hypot(x-me.x,y-me.y)*.5)continue;
  const[,,price,month,,address]=h.sales[0],n=h.sales.length;h.pin??={d:{kind:'unit',x,y,text:h.sales.slice(0,12).map(s=>`${s[5]} ${money(s[2])} ${when(s[3])}`).join(' · ')},price:money(price),more:n>1?`${n} sold`:when(month),z:h.top+2,address};found.push({o:h.pin,far:d,q:h.q})}
 return found.sort((a,b)=>a.far-b.far).slice(0,MOST)}
