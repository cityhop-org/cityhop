// Searching beyond the city you are in: the cities themselves, and streets, places, homes and zip codes in the others.
import {TOWNS,FIRST,town} from './net.js';
import {normalize} from './search.js';
const ALSO={nyc:'nyc manhattan new york city'};
export const link=(id,point)=>{const q=new URLSearchParams;if(id!==FIRST)q.set('town',id);if(point)q.set('at',point.map(v=>+v.toFixed(2)).join(','));const s=q.toString();return s?'?'+s:'./'};
// Cities whose name has a word starting with what was typed, the current one left out.
export function cityMatches(query,here=town,towns=TOWNS){const q=normalize(query);if(q.length<2)return[];
 return Object.entries(towns).filter(([id,t])=>id!==here&&[t.name,ALSO[id]||''].some(n=>{const k=normalize(n.replace(/[()]/g,' '));return k.startsWith(q)||k.includes(' '+q)})).map(([id,t])=>({name:t.name,title:t.name,sub:'City',kind:'city',href:link(id)}))}
// Where to land in a zip code: the named street nearest its middle. zips and streets as in index.json.
export function zipPoint({zips={},streets={}},code){const rings=zips[code];if(!rings)return null;
 const inside=(x,y)=>{let hit=false;for(const r of rings)for(let i=0,j=r.length-2;i<r.length;j=i,i+=2)if((r[i+1]>y)!==(r[j+1]>y)&&x<(r[j]-r[i])*(y-r[i+1])/(r[j+1]-r[i+1])+r[i])hit=!hit;return hit};
 const p=Object.values(streets).filter(s=>inside(s[0],s[1]));if(!p.length)return null;const m=[0,1].map(i=>p.reduce((t,s)=>t+s[i],0)/p.length),d=s=>Math.hypot(s[0]-m[0],s[1]-m[1]);return p.reduce((a,b)=>d(b)<d(a)?b:a)}
// "at" in the address bar, x,y,heading in local metres, as written by link().
export function landing(search){const v=(new URLSearchParams(search).get('at')||'').split(',').map(Number);return v.length===3&&v.every(Number.isFinite)?v:null}
