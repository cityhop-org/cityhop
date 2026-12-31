// The search box and its list. Type, then click a result or press Enter to go there. The list of homes and places is
// only downloaded when someone first uses the box, so it never slows the start.
import {gz,DATA,TOWNS,town,county,findable} from './net.js';
import {cityMatches,zipPoint,link} from './cities.js';
import {searchIndex} from './search.js';
import {hopTo} from './hop.js';
const KEY='city-ride-recent',MAX=8;
const ICON={address:'M4 11l8-7 8 7v10H4zM10 21v-6h4v6',street:'M9 3L5 21M15 3l4 18M12 4v3M12 11v3M12 18v3',school:'M2 9l10-5 10 5-10 5zM6 12v5l6 3 6-3v-5',place:'M12 21s7-6.500 7-12a7 7 0 0 0-14 0c0 5.500 7 12 7 12zM12 11.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',area:'M4 4h16v16H4zM4 12h16M12 4v16',city:'M4 21V9h6v12M10 21V3h6v18M16 21v-9h4v9M3 21h18',recent:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z'};
// Split "12 Main Street Dunwoody, GA 30338" into the part people look for and the rest.
export function describe(name,streets){const m=name.match(/^(\d+\S*\s.+?)\s+((?:[A-Z][a-z]+ (?:Springs|Corners|Hills|Park|Point)|[A-Z][A-Za-z]+),\s*G[Aa](?:\s+\d{5})?)$/);if(m)return{kind:'address',title:m[1],sub:m[2].replace(/, ga/i,', GA')};if(/^\d+\s/.test(name))return{kind:'address',title:name,sub:'Home'};if(name in streets)return{kind:'street',title:name,sub:'Street'};if(/\b(school|academy|elementary|middle|high)\b/i.test(name))return{kind:'school',title:name,sub:'School'};return{kind:'place',title:name,sub:'Place'}}
export const away=(m,mi=true)=>mi?(m<160?`${Math.round(m*3.281/10)*10} ft`:`${(m/1609).toFixed(1)} mi`):(m<1000?`${Math.round(m/10)*10} m`:`${(m/1000).toFixed(1)} km`);
const recents=()=>{try{const r=JSON.parse(localStorage.getItem(KEY));return Array.isArray(r)?r.filter(x=>typeof x==='string').slice(0,5):[]}catch{return[]}};
const remember=n=>{try{localStorage.setItem(KEY,JSON.stringify([n,...recents().filter(x=>x!==n)].slice(0,5)))}catch{}};
// special(query) gives extra rows such as a zip code or coordinates: {name, title, sub, kind, go}. go(point) moves the rider.
export function searchBox(form,{streets,extra,me,special,go,metric}){const input=form.querySelector('input'),list=document.createElement('div');list.id='results';list.setAttribute('role','listbox');list.setAttribute('aria-label','Matching places');list.hidden=true;form.append(list);
 for(const[k,v]of Object.entries({role:'combobox','aria-controls':'results','aria-expanded':'false','aria-autocomplete':'list'}))input.setAttribute(k,v);
 let find=null,all={},loading=null,rows=[],at=-1;const others=[]; // others: {id, name, idx, find} for every other city
 const load=()=>loading??=(county?findable(town).then(f=>{Object.assign(streets,f.streets);return f.places}):gz(DATA+'destinations.json.gz')).catch(()=>({})).then(d=>{all={...d,...extra,...streets};find=searchIndex({...d,...extra},streets);if(document.activeElement===input)draw();loadOthers()});
 const loadOthers=()=>{for(const[id,t]of Object.entries(TOWNS))if(id!==town)findable(id).then(({places,streets:s,index})=>{others.push({id,name:t.name,idx:index||{streets:s},find:searchIndex(places,s)});if(document.activeElement===input&&input.value.trim())draw(true)}).catch(()=>{})};
 const elsewhere=q=>others.flatMap(o=>{const zip=/^\d{5}$/.test(q)&&zipPoint(o.idx,q);if(zip)return[{name:q,title:q,sub:'Zip code in '+o.name,kind:'area',href:link(o.id,zip)}];return o.find(q).slice(0,4).map(r=>{const d=describe(r.name,o.idx.streets);return{...d,name:r.name,sub:d.kind==='address'?d.sub:`${d.sub} in ${o.name}`,href:link(o.id,r.point)}})});
 const row=(name,point,kind)=>({...describe(name,streets),name,point,...(kind?{kind}:{})});
 const matches=()=>{const q=input.value.trim();if(!q)return recents().filter(n=>all[n]).map(n=>row(n,all[n],'recent'));const far=elsewhere(q),zip=far.some(r=>r.kind==='area'),first=[...cityMatches(q),...(zip?[]:special(q))],near=(find?.(q)||[]).map(r=>row(r.name,r.point));return[...first,...near.slice(0,Math.max(1,MAX-first.length-Math.min(3,far.length))),...far].slice(0,MAX)};
 const close=()=>{list.hidden=true;at=-1;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant')};
 const mark=i=>{at=i;[...list.querySelectorAll('[role=option]')].forEach((e,j)=>{e.setAttribute('aria-selected',j===i);if(j===i){input.setAttribute('aria-activedescendant',e.id);e.scrollIntoView({block:'nearest'})}});if(i<0)input.removeAttribute('aria-activedescendant')};
 const choose=r=>{if(r.href){close();input.blur();hopTo(r.href);return}const bad=r.go?r.go():go(r.point);if(bad){note(bad);return}if(r.point)remember(r.name);input.value='';close();input.blur()};
 const note=t=>{const p=document.createElement('p');p.textContent=t;list.replaceChildren(p);list.hidden=false;input.setAttribute('aria-expanded','true')};
 const el=(t,c,text)=>{const e=document.createElement(t);if(c)e.className=c;if(text!=null)e.textContent=text;return e},NS='http://www.w3.org/2000/svg';
 function draw(keep){const was=keep===true?rows[at]?.name:null;rows=matches();if(!rows.length){const q=input.value.trim();if(!q)return close();note(find?'Nothing here by that name. Try a street, shop or house number.':'Loading places');return}
  const head=input.value.trim()?[]:[el('p','','Recent')];list.replaceChildren(...head,...rows.map((r,i)=>{const o=el('div','opt'),s=document.createElementNS(NS,'svg'),p=document.createElementNS(NS,'path'),t=el('span','t');o.id='opt'+i;o.setAttribute('role','option');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');p.setAttribute('d',ICON[r.kind]||ICON.place);s.append(p);t.append(el('b','',r.title),el('small','',r.sub));o.append(s,t);if(r.point)o.append(el('em','',away(Math.hypot(r.point[0]-me.x,r.point[1]-me.y),!metric())));
   o.onpointerdown=e=>e.preventDefault();o.onclick=()=>choose(r);o.onpointermove=()=>{if(at!==i)mark(i)};return o}));list.hidden=false;input.setAttribute('aria-expanded','true');mark(input.value.trim()?Math.max(0,rows.findIndex(r=>r.name===was)):-1)}
 input.onfocus=()=>{load();draw()};input.oninput=draw;input.onblur=close;
 input.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(list.hidden)draw();if(rows.length)mark((at+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length)}else if(e.key==='Escape'){e.preventDefault();if(input.value){input.value='';draw()}else input.blur()}};
 form.onsubmit=async e=>{e.preventDefault();if(!input.value.trim())return input.focus();input.focus();await load();draw();const r=rows[Math.max(0,at)];if(r)choose(r)}}
