// Click or tap a home, or press E for the nearest one ahead: it glows and a card says what we know about it, and from where.
// Facts about this home come first. Typical prices describe the area and are kept apart, so nobody takes them for an estimate.
import * as T from '../vendor/three.module.min.js';
import {tiles} from './world.js';
import {hgt} from './tile-mesh.js';
import {inside} from './buildings/footprint.js';
import {glow,area,nearestBuilding} from './sold-homes.js';
import {money,when} from './sold.js';
import {mHere} from './materials.js';
import {numbers,numbersOf,originOf,homes,county,town} from './net.js';
import {nearestAddress} from './addresses.js';
import {zipAt,toLatLon,toLocal} from './geo.js';
import {prices,areaAt,dollars} from './prices.js';
import {lookUp,linksFor} from './links.js';
const S=512,FAR=260,STEP=.75,HOUSE=1,ROW=2,PLACE=4,LEAVE=450;
// The outline of building n of a tile. A row of townhouses is stored as a centre, two sizes and an angle.
export function outlineOf(t,n){const e=t.entries[n];if(e[1]!==ROW)return t.outlines[n];const[x,y,l,d,a]=e[3].map((v,i)=>i===4?v:v/10),c=Math.cos(a),s=Math.sin(a);return[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[x+(u*l*c-v*d*s)/2,y+(u*l*s+v*d*c)/2])}
const shapes=t=>t.shapes??=t.entries.map((e,n)=>{const P=outlineOf(t,n);if(!P||P.length<3)return null;let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,low=1e9,high=-1e9;for(const[x,y]of P){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);const h=hgt(t,x,y);low=Math.min(low,h);high=Math.max(high,h)}return{P,n,x0,y0,x1,y1,top:(low+high)/2+e[0]/10,ground:low}});
const tileAt=(x,y)=>{const t=tiles.get(Math.floor(x/S)+'_'+Math.floor(y/S));return t?.g&&t.entries?t:null};
// The first building a line of sight meets: {t, n}, or null for the ground and the sky. from and along: [x, y, height].
export function seen(from,along){for(let d=1;d<FAR;d+=STEP){const x=from[0]+along[0]*d,y=from[1]+along[1]*d,z=from[2]+along[2]*d,t=tileAt(x,y);if(!t)continue;const a=x-t.i*S,b=y-t.j*S;
  for(const q of shapes(t))if(q&&z<q.top&&z>q.ground-1&&a>=q.x0&&a<=q.x1&&b>=q.y0&&b<=q.y1&&inside(q.P,a,b))return{t,n:q.n};if(z<hgt(t,a,b))return null}return null}
// What kind of home a building is, '' when it is not one. Large plain buildings may be homes or offices: the map does not say.
export function kindOf(entry,sold){const k=entry[1];return k===HOUSE?'House':k===ROW?'Row of townhouses':k===PLACE?entry[4]==='flats'?'Apartments':'':k===0?sold?'Apartments':'Larger building, homes or offices':sold?'Homes above shops':''}
export function homeAhead(me,most=90){let best=null,far=most;const sin=Math.sin(me.a),cos=Math.cos(me.a);for(const t of tiles.values()){if(!t.g||!t.entries||Math.hypot(Math.max(t.i*S-me.x,0,me.x-t.i*S-S),Math.max(t.j*S-me.y,0,me.y-t.j*S-S))>most)continue;
  for(const q of shapes(t)){if(!q||t.entries[q.n][1]!==HOUSE&&t.entries[q.n][1]!==ROW||area(q.P)<35)continue;const x=t.i*S+(q.x0+q.x1)/2-me.x,y=t.j*S+(q.y0+q.y1)/2-me.y,d=Math.hypot(x,y);if(d<far&&x*sin+y*cos>d*.3){far=d;best={t,n:q.n}}}}return best}
// The address a spot most likely has. New York's own files have no house numbers, so it asks the county map of Manhattan.
const MANHATTAN='36061';
async function guessAt(x,y){if(county)return nearestAddress(await numbers(),x,y);if(town!=='nyc')return null;const[list,origin]=await Promise.all([numbersOf(MANHATTAN),originOf(MANHATTAN)]);return origin&&nearestAddress(list,...toLocal(...toLatLon(x,y),origin))}
// Everything known about a building: {kind, address, guess, sales: [{text, price, month}], tax, zip, typical, area}.
export async function factsOf({t,n}){const P=outlineOf(t,n),cx=P.reduce((s,p)=>s+p[0],0)/P.length,cy=P.reduce((s,p)=>s+p[1],0)/P.length,x=t.i*S+cx,y=t.j*S+cy,zip=zipAt(x,y)||'';
 const own=t.homes?.find(h=>h.P===t.outlines[n]),units=t.sold?.find(b=>b.q.P===t.outlines[n]);
 const sales=own?own.sales.map(s=>({text:s[5],price:money(s[2]),month:when(s[3])})):units?[...units.floors.values()].flat().sort((a,b)=>a.month<b.month?1:-1).map(s=>({text:'Unit '+s.unit,price:money(s.price),month:when(s.month)})):[];
 const tax=t.places?.find(p=>p.type==='home'&&inside(P,p.x-t.i*S,p.y-t.j*S)),records=own?.sales.length===1?own.sales[0][5]:tax?.address||'';
 const near=records?null:await guessAt(x,y),source=own?(await homes()).source:units?'NYC Open Data':'';
 return{kind:kindOf(t.entries[n],sales.length>0),address:records||near?.title||'',guess:!records&&!!near,sales,source,tax:tax?.name||'',zip,typical:prices?.zips?.[zip]||{},area:areaAt(x,y),x,y}}
const el=(tag,cls,...kids)=>{const e=document.createElement(tag);if(cls)e.className=cls;e.append(...kids);return e};
export function homeCard(box,me,cam){let mesh=null,at=null,turn=0;const v=new T.Vector3();
 const drop=()=>{if(mesh){mesh.removeFromParent();mesh.geometry.dispose();mesh=null}},close=()=>{drop();at=null;turn++;box.hidden=true};
 const fact=(name,value,from)=>el('div','fact',el('small','',name),el('b','',value),...(from?[el('em','',from)]:[]));
 async function open(hit){drop();const mine=++turn,P=outlineOf(hit.t,hit.n),high=hit.t.entries[hit.n][0]/10;mesh=glow([{P,high,strength:1}],(a,b)=>hgt(hit.t,a,b),mHere);if(mesh)hit.t.g.add(mesh);
  const f=await factsOf(hit);if(mine!==turn)return;at=[f.x,f.y];const x=el('button','x','\u00d7');x.type='button';x.setAttribute('aria-label','Close');x.onclick=close;
  const title=el('h3','',f.address||'Address not known'),links=el('div','links');if(f.address)links.append(Object.assign(el('a','','Search it'),{href:lookUp(f.address,f.zip),target:'_blank',rel:'noopener noreferrer'}));for(const[text,href]of linksFor(f.zip).slice(0,2))links.append(Object.assign(el('a','',text.split(':')[0]),{href,target:'_blank',rel:'noopener noreferrer'}));
  const s=f.sales[0],rest=f.sales.length-1;
  box.replaceChildren(x,el('header','',title,el('p','',[f.guess?'A guess from the street\u2019s house numbers':'',f.zip&&'Zip '+f.zip].filter(Boolean).join(' \u00b7 '))),
   el('div','facts',fact('Kind',f.kind,'OpenStreetMap, partly a guess'),fact('Last sale',s?`${s.price}, ${s.month}`:'Not known',s?[f.sales.length>1?s.text:'',rest?`${rest} more in this building`:'',f.source].filter(Boolean).join(' \u00b7 '):county?'No public record here yet':'Not in the last year\u2019s records'),...(f.tax?[fact('Tax value',f.tax.split(',')[0],'County tax records')]:[])),
   ...(f.typical.value||f.typical.rent||f.area?.value?[el('div','typical',el('p','','Typical around here, not this home'),el('div','facts',...(f.typical.value?[fact('Homes in '+f.zip,dollars(f.typical.value),'Zillow Research')]:[]),...(f.typical.rent?[fact('Rent in '+f.zip,dollars(f.typical.rent)+'/mo','Zillow Research')]:[]),...(f.area?.value?[fact('Nearby homes',dollars(f.area.value),'US Census')]:[])))]:[]),links);
  box.hidden=false}
 const pick=hit=>{const f=hit&&kindOf(hit.t.entries[hit.n],!!(hit.t.homes?.some(h=>h.P===hit.t.outlines[hit.n])||hit.t.sold?.some(b=>b.q.P===hit.t.outlines[hit.n])));if(f)open(hit);else close()};
 return{close,isOpen:()=>!box.hidden,
  click(px,py){v.set(px/innerWidth*2-1,1-py/innerHeight*2,.5).unproject(cam).sub(cam.position).normalize();pick(seen([cam.position.x,-cam.position.z,cam.position.y],[v.x,-v.z,v.y]))},
  nearest(){const h=homeAhead(me);if(h)open(h)},
  // A price pin was clicked: the building under it.
  at(x,y){const t=tileAt(x,y),n=t?nearestBuilding([x-t.i*S,y-t.j*S],t.outlines):-1;if(n>=0)open({t,n})},
  leave(){if(at&&Math.hypot(at[0]-me.x,at[1]-me.y)>LEAVE)close()}}}
