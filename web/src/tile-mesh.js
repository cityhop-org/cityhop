// Turns one tile's data into meshes: ground, roads, buildings, trees, pins.
import * as T from '../vendor/three.module.min.js';
import {ground,mRoad} from './materials.js';
import * as house from './buildings/house.js';
import * as townhouse from './buildings/townhouse.js';
import * as block from './buildings/block.js';
import * as place from './places/index.js';
import {lots} from './places/lots.js';
import {signs} from './buildings/signs.js';
import {trees} from './buildings/trees.js';
import {farMesh} from './buildings/detail.js';
import {inside} from './buildings/footprint.js';
import {soldFloors} from './sold.js';
import {soldHomes} from './sold-homes.js';
import {mask,hasSea,seaLevel} from './water.js';
export const S=512;
export function hgt(t,x,y){ // same triangle split as the ground mesh, so roads sit on it
 let gx=Math.min(31.999,Math.max(0,x/16)),gy=Math.min(31.999,Math.max(0,y/16)),i=gx|0,j=gy|0,u=gx-i,v=gy-j,H=t.H,a=H[j*33+i],b=H[j*33+i+1],c=H[j*33+33+i],d=H[j*33+34+i];
 return u+v<1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v)}
class Geo{constructor(){this.p=[];this.c=[]}
 v(x,h,y,c){this.p.push(x,h,-y);this.c.push(c.r,c.g,c.b)}
 // Sort triangles by layer, lowest first. Roads are drawn without depth, so later layers simply cover earlier ones and can't flicker.
 paintOrder(up){const n=up.length/3,at=Array.from({length:n},(_,i)=>i).sort((a,b)=>up[a*3]-up[b*3]||a-b),pick=a=>{const o=new Float32Array(a.length);at.forEach((s,i)=>{for(let k=0;k<9;k++)o[i*9+k]=a[s*9+k]});return o};this.p=pick(this.p);this.c=pick(this.c)}
 mesh(m,g){if(!this.p.length)return;const b=new T.BufferGeometry();b.setAttribute('position',new T.Float32BufferAttribute(this.p,3));b.setAttribute('color',new T.Float32BufferAttribute(this.c,3));b.computeVertexNormals();g.add(new T.Mesh(b,m))}}
const un=a=>{const o=[];let x=0,y=0;for(let i=0;i<a.length;i+=2){x+=a[i];y+=a[i+1];o.push([x/10,y/10])}return o};
export function label(n,color='#b3235a'){const c=document.createElement('canvas'),g=c.getContext('2d');g.font='600 30px system-ui';c.width=Math.min(520,g.measureText(n).width+32);c.height=52;g.font='600 30px system-ui';g.fillStyle='#fff';g.beginPath();g.roundRect(0,0,c.width,52,12);g.fill();g.fillStyle=color;g.fillText(n,16,37,c.width-32);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;const s=new T.Sprite(new T.SpriteMaterial({map:t}));s.scale.set(c.width/c.height*2.4,2.4,1);return s}
// Two swinging leaves between brick posts. Look is a guess; position comes from overrides.json.
function gate(w){const G=new T.Group(),iron=new T.MeshLambertMaterial({color:'#17191b'}),brick=new T.MeshLambertMaterial({color:'#8a5442'}),cap=new T.MeshLambertMaterial({color:'#d8d2c4'}),box=(p,m,x,y,a,b,c)=>{const o=new T.Mesh(new T.BoxGeometry(a,b,c),m);o.position.set(x,y,0);p.add(o)};
 G.userData.leaves=[-1,1].map(s=>{box(G,brick,s*(w/2+.35),1.1,.7,2.6,.7);box(G,cap,s*(w/2+.35),2.45,.9,.14,.9);const L=new T.Group();L.position.x=s*w/2;for(const y of[.35,1.75])box(L,iron,-s*w/4,y,w/2-.1,.07,.06);for(let i=0;i<=16;i++)box(L,iron,-s*(.1+i*(w/2-.2)/16),1.05,.035,1.7+.25*Math.sin(i/16*Math.PI/2),.035);G.add(L);return[L,s]});return G}
export function build(t,o,tex){const g=t.g=new T.Group(),H=t.H=new Float32Array(1089);let a=o.base;for(let i=0;i<1089;i++){a+=o.h[i];H[i]=a/10}const wet=o.water?mask(o.water):null;t.sea=hasSea(o.water);if(t.sea)seaLevel(H);
 const pg=new T.BufferGeometry(),p=[],uv=[],ix=[];for(let j=0;j<33;j++)for(let i=0;i<33;i++){p.push(i*16,H[j*33+i],-j*16);uv.push(i/32,j/32);if(i<32&&j<32){const n=j*33+i;ix.push(n,n+1,n+33,n+34,n+33,n+1)}}
 pg.setAttribute('position',new T.Float32BufferAttribute(p,3));pg.setAttribute('uv',new T.Float32BufferAttribute(uv,2));pg.setIndex(ix);pg.computeVertexNormals();g.add(new T.Mesh(pg,ground(tex,wet?.texture)));g.children[0].renderOrder=-2; // ground first, then roads, then everything else
 // What buildings need to know about their tile, and what they ask it to lay on the ground.
 const road=new Geo,layers=[],drives=[],lawns=[],outlines=o.b.map(b=>b[1]===2?null:un(b[3])),streets=[],lanes=[],aisles=[],parked=[];
 // Existing tiles encode OSM footway and path at 1.8 and 1.5 m, cycleway at 2.5 m.
 t.walks=o.r.filter(([w,,kind])=>kind===1&&(w===18||w===15)).map(r=>un(r[3]));
 // path: 1 is for feet, 2 is a parking aisle
 for(const[w,n,path,d]of o.r)if(path!==1){const P=un(d);if(path===2)parked.push(P);for(let i=0;i+1<P.length;i++){const[x,y]=P[i],dx=P[i+1][0]-x,dy=P[i+1][1]-y,l2=dx*dx+dy*dy;if(l2>.01){const s={x,y,dx,dy,l2,w:w/10};(w>=70&&(o.names[n]||w>=80)?streets:lanes).push(s);if(path===2)aisles.push(s)}}}
 const boxes=outlines.map(P=>P&&P.reduce((b,q)=>[Math.min(b[0],q[0]),Math.min(b[1],q[1]),Math.max(b[2],q[0]),Math.max(b[3],q[1])],[1e9,1e9,-1e9,-1e9]));
 const solid=(x,y,me)=>{for(let n=0;n<boxes.length;n++){const c=boxes[n];if(c&&n!==me&&x>c[0]&&x<c[2]&&y>c[1]&&y<c[3]&&inside(outlines[n],x,y))return true}return false};
 const ctx={photo:o.photo,entries:o.b,walls:o.w,roofs:o.roofs,outlines,streets,lanes,aisles,drives,lawns,ground:(x,y)=>hgt(t,x,y),solid,blocked:(a,b,me)=>{for(let i=0;i<=8;i++)if(solid(a[0]+(b[0]-a[0])*i/8,a[1]+(b[1]-a[1])*i/8,me))return true;return false}};
 t.ctx=ctx;const doors=[],list=[];o.b.forEach((b,n)=>{let kit=b[1]===2?townhouse:b[1]===1?house:b[1]===place.PLACE?place:block,spec=kit===townhouse?townhouse.plan(b,n,ctx):kit.plan(outlines[n],b,n,ctx);if(!spec&&(kit===house||kit===place)){kit=block;spec=block.plan(outlines[n],b.slice(0,4),n,ctx)}if(spec)list.push({draw:kit.draw,spec});if(spec&&kit===house)doors[n]=[spec.x+spec.u[1]*spec.reach,spec.y-spec.u[0]*spec.reach]});
 const far=farMesh(list);t.far=far.mesh;t.items=far.items;t.close=0;if(t.far)g.add(t.far);
 const names=list.flatMap(q=>q.spec.signs||[]),sign=signs(names);if(sign)g.add(sign);
 const pool=place.pools(list.map(q=>q.spec),ctx.ground);if(pool)g.add(pool);
 if(o.s){const lit=soldFloors(t,o,outlines,ctx.ground);if(lit)g.add(lit)}
 t.outlines=outlines;t.entries=o.b;t.doors=doors;t.taxed=o.v||[];t.years=o.y;
 if(o.homes){const lit=soldHomes(t,o.homes,o.b,outlines,ctx.ground);if(lit)g.add(lit)}
 t.roads=[];t.lines=o.r.filter(r=>r[2]===0).map(([w,,,d])=>[un(d),w>=100]);const asph=new T.Color('#55585b'),conc=new T.Color('#b9b4a8'),yel=new T.Color('#d9ac2e'),wht=new T.Color('#e8e8e4');
 const strip=(P,w,c,up)=>{for(let i=0;i+1<P.length;i++){const q=P[i],r=P[i+1],l=Math.hypot(r[0]-q[0],r[1]-q[1]);if(l<.05)continue;const nx=-(r[1]-q[1])/l*w/2,ny=(r[0]-q[0])/l*w/2,m=Math.ceil(l/4),cr=Math.ceil(w/3.5),X=w>4?w*.25/l:0;
  for(let s=0;s<m;s++){const e=(z,sd)=>{const x=q[0]+(r[0]-q[0])*z+nx*sd,y=q[1]+(r[1]-q[1])*z+ny*sd;road.v(x,hgt(t,x,y)+up,y,c);layers.push(up)};const a=s?s/m:-X,b=s==m-1?1+X:(s+1)/m;for(let c0=0;c0<cr;c0++){const L=-1+2*c0/cr,U=L+2/cr;e(a,L);e(b,L);e(b,U);e(a,L);e(b,U);e(a,U)}}}};
 for(const[w,n,path,d]of o.r){const P=un(d);if(path===1)strip(P,w/10,conc,.1);else{if(w>=80)strip(P,w/10+.5,conc,.12);strip(P,w/10,asph,.16);if(w>=80&&w<150){strip(P,.16,yel,.2)}if(w>=130)for(const s of[-1,1])strip(P.map((q,i)=>{const r=P[i+1]||q,z=P[i+1]?q:P[i-1]||q,l=Math.hypot(r[0]-z[0],r[1]-z[1])||1;return[q[0]-(r[1]-z[1])/l*s*w/40,q[1]+(r[0]-z[0])/l*s*w/40]}),.12,wht,.2);if(o.names[n])t.roads.push([o.names[n],P])}}
 for(const[a,b,w]of lawns)strip([a,b],w,new T.Color('#6a7547'),.07);for(const[P,w]of drives)strip(P,w,conc,.11);
 const busy=new Uint8Array(65536),stalls=lots(parked,ctx,(x,y,up,c)=>{road.v(x,hgt(t,x,y)+up,y,c);layers.push(up)},(x,y)=>{if(x>=0&&y>=0&&x<S&&y<S)busy[(y>>1)*256+(x>>1)]=1});if(stalls)g.add(stalls);road.paintOrder(layers);road.mesh(mRoad,g);g.children.at(-1).renderOrder=-1;
 for(const[P,w]of drives)for(let i=0;i+1<P.length;i++){const[a,b]=[P[i],P[i+1]],n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1]))+1;for(let s=0;s<=n;s++)for(let e=-w/2-.7;e<w/2+2;e+=1.5){const l=n-1||1,x=a[0]+(b[0]-a[0])*s/n+(b[1]-a[1])/l*e,y=a[1]+(b[1]-a[1])*s/n-(b[0]-a[0])/l*e;if(x>=0&&y>=0&&x<S&&y<S)busy[(y>>1)*256+(x>>1)]=1}}
 t.trees=trees(o.t,(x,y)=>hgt(t,x,y),(a,b)=>busy[b*256+a]||wet?.wet(a*2+1,b*2+1));g.add(t.trees.group);
 t.places=(o.v||[]).map(([x,y,k,year,beds,units,address])=>({x:t.i*S+x,y:t.j*S+y,z:hgt(t,x,y)+9,name:`$${k>=1000?(k/1000).toFixed(2)+'M':k+'K'}${units>1?`, ${units} units`:beds?`, ${beds} bed`:''}${year?`, ${year}`:''}`,type:'home',address})).concat(o.p.map(([x,y,name,cat])=>({x:t.i*S+x,y:t.j*S+y,z:hgt(t,x,y)+(names.some(q=>q.name===name)?8:10),name,cat})));
 t.gates=(o.g||[]).filter(p=>p[0]==='gate').map(([,x,y,a,w])=>{const s=gate(w);s.position.set(x,hgt(t,x,y)+.1,-y);s.rotation.y=-a;g.add(s);return s});
 g.position.set(t.i*S,0,-t.j*S);return g}
