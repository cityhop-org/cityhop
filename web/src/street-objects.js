// Street lights, poles, signals, bins, hydrants and signs near the rider, from pipeline/mapillary.py. One model for each kind, drawn many
// times, and only close by. Loaded a while after the ride began, so it never holds up the first picture. Most places have no such file.
import * as T from '../vendor/three.module.min.js';
import {at} from './world.js';
const S=512,MOST=120,STEP=12;export const REACH={light:220,pole:220,signal:200},NEAR=130,HIGH=180;     // metres, and the height from which none is drawn
// Signs share one picture of 4 x 4 cells. The first is plain white: everything that is not a sign takes its colour from the model.
const CELLS=['plain','stop','yield','no entry'];for(let v=15;v<70;v+=5)CELLS.push('speed '+v);
function picture(){const N=128,c=document.createElement('canvas');c.width=c.height=N*4;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,N*4,N*4);g.textAlign='center';g.textBaseline='middle';
 const text=(t,y,size,col)=>{g.fillStyle=col;g.font=`700 ${size}px Arial, Helvetica, sans-serif`;g.fillText(t,N/2,y)};
 CELLS.forEach((k,n)=>{if(!n)return;g.save();g.translate(n%4*N,Math.floor(n/4)*N);
  if(k==='stop'){g.fillStyle='#b5121b';g.fillRect(0,0,N,N);text('STOP',N/2+3,42,'#fff')}
  else if(k==='yield'){g.fillStyle='#b5121b';g.fillRect(0,0,N,N);g.fillStyle='#fff';g.beginPath();g.moveTo(30,22);g.lineTo(98,22);g.lineTo(64,88);g.closePath();g.fill();text('YIELD',37,16,'#b5121b')}
  else if(k==='no entry'){g.fillStyle='#b5121b';g.fillRect(0,0,N,N);g.fillStyle='#fff';g.fillRect(18,N/2-11,N-36,22)}
  else{g.fillStyle='#111';g.fillRect(5,5,N-10,N-10);g.fillStyle='#fff';g.fillRect(9,9,N-18,N-18);text('SPEED',28,21,'#111');text('LIMIT',49,21,'#111');text(k.slice(6),91,54,'#111')}g.restore()});
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t}
// x is right, y up, z back, in metres. The object's heading is away from us, the street is on the left.
class Model{constructor(){this.p=[];this.c=[];this.u=[]}
 tri(c,a,b,d,uv=[[.1,.9],[.1,.9],[.1,.9]]){const k=new T.Color(c);for(const q of[a,b,d]){this.p.push(...q);this.c.push(k.r,k.g,k.b)}for(const q of uv)this.u.push(...q);return this}
 quad(c,a,b,d,e){return this.tri(c,a,b,d).tri(c,a,d,e)}
 box(c,x0,x1,y0,y1,z0,z1){const q=(x,y,z)=>[x?x1:x0,y?y1:y0,z?z1:z0];for(const f of[[[0,0,1],[1,0,1],[1,1,1],[0,1,1]],[[1,0,0],[0,0,0],[0,1,0],[1,1,0]],[[0,0,0],[0,0,1],[0,1,1],[0,1,0]],[[1,0,1],[1,0,0],[1,1,0],[1,1,1]],[[0,1,1],[1,1,1],[1,1,0],[0,1,0]],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]]])this.quad(c,...f.map(v=>q(...v)));return this}
 post(c,x,z,y0,y1,r0,r1=r0,n=8){const P=(i,y,r)=>[x+Math.cos(i/n*6.2832)*r,y,z+Math.sin(i/n*6.2832)*r];for(let i=0;i<n;i++){this.quad(c,P(i+1,y0,r0),P(i,y0,r0),P(i,y1,r1),P(i+1,y1,r1));this.tri(c,P(i+1,y1,r1),P(i,y1,r1),[x,y1,z])}return this}
 // A flat plate with its picture towards a driver who comes up from behind, and a grey back.
 plate(cell,shape,y,w,h){const n=CELLS.indexOf(cell),uv=([a,b])=>[(n%4+.5+a/2*.98)/4,1-(Math.floor(n/4)+.5-b/2*.98)/4],at=(q,z)=>[q[0]*w/2,y+q[1]*h/2,z];for(let i=1;i+1<shape.length;i++){const q=[shape[0],shape[i],shape[i+1]];this.tri('#ffffff',...q.map(v=>at(v,.08)),q.map(uv));this.tri('#8d9296',...[q[0],q[2],q[1]].map(v=>at(v,.06)))}return this}
 geometry(){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));g.setAttribute('uv',new T.Float32BufferAttribute(this.u,2));g.computeVertexNormals();return g}}
const ring=(n,a=0)=>Array.from({length:n},(_,i)=>{const t=a+i/n*6.2832;return[Math.cos(t),Math.sin(t)]}),SQUARE=[[-1,-1],[1,-1],[1,1],[-1,1]];
const head=(m,x,y,z=.16)=>{m.box('#c99a22',x-.17,x+.17,y-.5,y+.5,z-.14,z+.14);['#c8281e','#4a3a12','#123d20'].forEach((c,i)=>m.box(c,x-.1,x+.1,y+.22-i*.31,y+.42-i*.31,z+.14,z+.17))};
const sign=(cell,shape,w,h=w)=>new Model().post('#8d9296',0,0,0,2.2+h/2,.035).plate(cell,shape,2.2+h/2-.05,w,h);
export function model(type){const m=new Model(),steel='#7d858b';
 if(type==='light')return m.post('#5f676c',0,0,0,.5,.19,.16).post(steel,0,0,.5,8.6,.11,.07).box(steel,-2.3,0,8.45,8.55,-.05,.05).box('#5f676c',-3,-2.2,8.38,8.56,-.16,.16).box('#fff6dc',-2.95,-2.3,8.35,8.385,-.12,.12);
 if(type==='pole')return m.post('#6b5340',0,0,0,10.6,.17,.11).box('#5b4635',-1.25,1.25,9.6,9.75,-.06,.06).post('#8d9296',.32,.12,8,8.9,.19).post('#c9cdd0',-1.1,0,9.75,9.95,.05,.04,6).post('#c9cdd0',-.55,0,9.75,9.95,.05,.04,6).post('#c9cdd0',1.1,0,9.75,9.95,.05,.04,6);
 if(type==='signal'){m.post('#5f676c',0,0,0,.35,.2,.16).post(steel,0,0,.35,6.1,.1,.08).box(steel,-4.4,0,5.75,5.86,-.05,.05);head(m,-4.1,5.35);head(m,0,3.2,.28);return m}
 if(type==='bin'){m.post('#2f5140',0,0,.06,.9,.27,.34,10).post('#22392d',0,0,.9,.96,.36,.36,10).post('#15211b',0,0,.961,.962,.27,.27,10);return m}
 if(type==='hydrant')return m.post('#a5342a',0,0,0,.08,.19).post('#b23a2f',0,0,.08,.6,.12).post('#a5342a',0,0,.6,.66,.16).post('#b23a2f',0,0,.66,.8,.12,.04).box('#c9cdd0',-.24,.24,.38,.52,-.065,.065).box('#c9cdd0',-.08,.08,.35,.51,-.2,.1);
 if(type==='stop')return sign('stop',ring(8,Math.PI/8),.8);
 if(type==='yield')return sign('yield',[[0,-1],[1,1],[-1,1]],.9,.8);
 if(type==='no entry')return sign('no entry',ring(16),.76);
 if(CELLS.includes(type))return sign(type,SQUARE,.62,.76);
 return null}
// The objects to draw from a spot: {type: [[x, y, heading], ...]}, the nearest first when there are too many.
export function near({types,squares},x,y){const out={},i0=Math.floor(x/S),j0=Math.floor(y/S);
 for(let i=i0-1;i<=i0+1;i++)for(let j=j0-1;j<=j0+1;j++)for(const[n,a,b,h]of squares[i+'_'+j]||[]){const type=types[n],X=i*S+a/10,Y=j*S+b/10,d=Math.hypot(X-x,Y-y);if(d<(REACH[type]||NEAR))(out[type]??=[]).push([X,Y,h,d])}
 for(const k in out)if(out[k].length>MOST)out[k]=out[k].sort((a,b)=>a[3]-b[3]).slice(0,MOST);return out}
export function streetObjects(scene,data){const material=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,map:picture()}),sets=new Map,M=new T.Matrix4,q=new T.Quaternion,up=new T.Vector3(0,1,0),one=new T.Vector3(1,1,1),v=new T.Vector3;let px=1e9,py=1e9,missing=true,high=false;
 const mesh=type=>{if(!sets.has(type)){const g=model(type)?.geometry(),m=g&&new T.InstancedMesh(g,material,MOST);if(m){m.frustumCulled=false;m.count=0;scene.add(m)}sets.set(type,m||null)}return sets.get(type)};
 const draw=me=>{const up_=me.z>HIGH;if(!missing&&up_===high&&Math.hypot(me.x-px,me.y-py)<STEP)return;px=me.x;py=me.y;high=up_;missing=false;const here=high?{}:near(data,px,py);
  for(const type of new Set([...sets.keys(),...Object.keys(here)])){const m=mesh(type);if(!m)continue;let n=0;for(const[x,y,h]of here[type]||[]){const z=at(x,y);if(z===null){missing=true;continue}m.setMatrixAt(n++,M.compose(v.set(x,z+.1,-y),q.setFromAxisAngle(up,-h*Math.PI/180),one))}m.count=n;m.visible=n>0;m.instanceMatrix.needsUpdate=true}};
 // Switched off: everything goes from the scene and from graphics memory. The next draw makes it again.
 draw.clear=()=>{for(const m of sets.values())if(m){m.removeFromParent();m.geometry.dispose();m.dispose()}sets.clear();material.map.dispose();material.dispose();missing=true;px=1e9};return draw}
