// Finding a house number. Census data gives the numbers at both ends of each piece of street (see pipeline/addresses.py),
// and the house is taken to be the same share of the way along.
import {normalize} from './search.js';
const DIRECTION={n:'north',s:'south',e:'east',w:'west',ne:'northeast',nw:'northwest',se:'southeast',sw:'southwest',hwy:'highway',plz:'plaza',trce:'trace',xing:'crossing',pt:'point',aly:'alley',crk:'creek',mt:'mount'};
'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth'.split(' ').forEach((w,i)=>DIRECTION[w]=i+1+(['st','nd','rd'][i]||'th'));
// The Census shortens Spanish words: its "Cmt Arenoso" is Caminito Arenoso. The last word is left alone, it may still be being typed.
const SPANISH={cmt:'caminito',cmto:'caminito',camto:'caminito',cam:'camino',cmno:'camino',cll:'calle',pso:'paseo',vis:'vista'};
export const spellOut=name=>name.replace(/\b(Cmto?|Camto|Cam|Cmno|Cll|Pso|Vis)\b(?=\s)/g,w=>{const f=SPANISH[w.toLowerCase()];return f[0].toUpperCase()+f.slice(1)});
export const streetKey=s=>normalize(s).split(' ').map((w,i,all)=>i<all.length-1&&SPANISH[w]||DIRECTION[w]||w).join(' ');
// '3003 Carlsbad Blvd, Carlsbad, CA 92008' to {number, street key, zip}. null when it does not start with a number and a letter.
export function parse(q){const m=/^(\d{1,6})\s+(\S.*)$/.exec(q.trim());if(!m||!/[a-z]/i.test(m[2]))return null;const zip=/\b(\d{5})(?:-\d{4})?\s*$/.exec(m[2]);const text=(zip?m[2].slice(0,zip.index):m[2]);return{number:+m[1],street:streetKey(text.split(',')[0]),zip:zip?.[1]||''}}
// find(query, me) gives up to `most` {title, zip, point: [x, y, facing]}, nearest first, exact street names before longer ones.
export function addressIndex(streets){const rows=streets.map(([name,zip,p])=>({name,zip,p,key:streetKey(name)}));
 return(query,me,most=5)=>{const q=parse(query);if(!q)return[];const best=new Map();
  for(const r of rows){if(q.zip&&r.zip!==q.zip)continue;const whole=r.key===q.street||q.street.startsWith(r.key+' ');if(!whole&&!r.key.startsWith(q.street))continue;
   const p=r.p;for(let i=0;i<p.length;i+=7){const a=p[i],step=p[i+1],b=a+step;if(q.number<Math.min(a,b)||q.number>Math.max(a,b)||(q.number-a)%2&&step%2===0)continue;
    const t=step?(q.number-a)/step:.5,right=p[i+2],dx=p[i+5]-p[i+3],dy=p[i+6]-p[i+4],x=p[i+3]+dx*t,y=p[i+4]+dy*t,d=Math.hypot(x-me.x,y-me.y)+(whole?0:1e7),id=r.name+r.zip;
    if(!best.has(id)||best.get(id).d>d)best.set(id,{d,title:`${q.number} ${spellOut(r.name)}`,zip:r.zip,point:[x,y,Math.atan2(dx,dy)+(right?1:-1)*Math.PI/2]})}} // turned towards the house
  return[...best.values()].sort((a,b)=>a.d-b.d).slice(0,most)}}
// The other way round: the number a spot most likely has. {title, zip} from the closest piece of street, on the right side of it.
export function nearestAddress(streets,x,y,most=70){let best=null,far=most;for(const[name,zip,p]of streets)for(let i=0;i<p.length;i+=7){const ax=p[i+3],ay=p[i+4],dx=p[i+5]-ax,dy=p[i+6]-ay,l2=dx*dx+dy*dy;if(!l2)continue;const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/l2)),d=Math.hypot(ax+dx*t-x,ay+dy*t-y);if(d>=far)continue;
  const right=(x-ax)*dy-(y-ay)*dx>0;if(right!==!!p[i+2])continue;far=d;const step=p[i+1],n=p[i]+(step%2===0?2*Math.round(step*t/2):Math.round(step*t));best={title:`${n} ${spellOut(name)}`,zip}}return best}
