import {system} from './system.js';
import {dataTab} from './datatab.js';
import {delivery,schema} from './howdata.js';
// The "How it works" window: a small street that builds itself one data source at a time, then what is real and what is guessed.
const steps=[['1. The open map','OpenStreetMap gives streets and the outline of every building. Seen from above, nothing has height yet.'],
 ['2. Real heights','The county measured most buildings, so each outline rises to its measured height.'],
 ['3. The view from a plane','Aerial photos give roof colours, lawns, driveways and where the trees are.'],
 ['4. Drawn on your device','Windows, doors and siding are drawn by your graphics chip. They cost no download, and they are guesses.'],
 ['5. Next: street photos','AI would read a photo of each home and correct the wall, door and garage. This step is not built yet.']];
const facts=[['Real',['Streets and building outlines (OpenStreetMap)','Building heights, where the county measured them (DeKalb County)','Brick, siding or stucco, home values, bedrooms and year built, for most homes (county tax records)','Hills (AWS terrain tiles)','Roof and ground colours (USGS aerials)','Shop names (OpenStreetMap)']],
 ['Estimated',['Windows, doors and the exact shade of each wall','Building types, from shape and roof','Tree positions, from green spots in the aerials','Pedestrians on mapped paths. Simulated counts with busy hours based on the 2017 National Household Travel Survey for walking and cycling.']],
 ['Not real yet',['Homes for rent and sale: none are loaded. Click a home tag to search for its listing','Fronts of homes: these need street photos']]];
const el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};
// Isometric scene. x runs right-down, y left-down, z up. Units are metres.
const homes=[{x:4,y:3,w:11,d:9,h:6,roof:'#7b6a5c',wall:'#e2dccd',real:'#a4553f'},{x:20,y:3,w:10,d:9,h:8.5,roof:'#5f666b',wall:'#e2dccd',real:'#d8cfba'},{x:35,y:3,w:12,d:9,h:5,roof:'#8a7a63',wall:'#e2dccd',real:'#8f4b3a'}],trees=[[17.5,4],[33,4],[1.5,10],[49,9],[17,24],[33,25],[46,24]];
function draw(c,k,t){const g=c.getContext('2d'),s=c.width/66,P=(x,y,z=0)=>[(x-y)*s*.62+c.width*.36,(x+y)*s*.33-z*s*.72+c.height*.2],
 poly=(col,pts,line)=>{g.beginPath();pts.forEach((p,i)=>g[i?'lineTo':'moveTo'](...P(...p)));g.closePath();if(col){g.fillStyle=col;g.fill()}if(line){g.strokeStyle=line;g.lineWidth=s*.12;g.stroke()}},
 on=n=>k>n?1:k===n?t:0,mix=(a,b,m)=>'#'+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-m)+parseInt(b.slice(i,i+2),16)*m).toString(16).padStart(2,'0')).join('');
 g.clearRect(0,0,c.width,c.height);const air=on(2),rise=on(1),fine=on(3),photo=on(4);
 poly(mix('#f3f1ea','#8fa862',air),[[0,0],[51,0],[51,28],[0,28]],'#14202a');poly(mix('#d9d6cc','#5b5e61',air),[[0,16],[51,16],[51,22],[0,22]]);
 for(let x=1;x<50;x+=4)poly(mix('#ffffff','#e0b53a',air),[[x,18.8],[x+2,18.8],[x+2,19.2],[x,19.2]]);
 if(air)for(const h of homes){g.globalAlpha=air;poly('#c9c3b4',[[h.x+h.w-4,h.y+h.d],[h.x+h.w-1,h.y+h.d],[h.x+h.w-1,16],[h.x+h.w-4,16]]);g.globalAlpha=1}
 const tree=([x,y])=>{const[a,b]=P(x,y),z=s*.72;g.globalAlpha=air;g.fillStyle='#5b4636';g.fillRect(a-s*.2,b-3*z,s*.4,3*z);g.fillStyle='#4d7440';g.beginPath();g.ellipse(a,b-5.6*z*(.4+.6*air),s*1.9,s*2.7,0,0,7);g.fill();g.globalAlpha=1};
 if(air)trees.filter(q=>q[1]<12).forEach(tree);
 for(const h of homes){const{x,y,w,d}=h,z=h.h*rise,X=x+w,Y=y+d,wall=mix(mix('#f7f6f2',h.wall,fine),h.real,photo),side=mix(wall,'#000000',.18);
  if(!rise){poly('#ffffff',[[x,y],[X,y],[X,Y],[x,Y]],'#b3235a');continue}
  poly(wall,[[x,Y,0],[X,Y,0],[X,Y,z],[x,Y,z]],'#14202a');poly(side,[[X,y,0],[X,Y,0],[X,Y,z],[X,y,z]],'#14202a');
  if(!air)poly('#ffffff',[[x,y,z],[X,y,z],[X,Y,z],[x,Y,z]],'#14202a');
  else{const m=(y+Y)/2,r=z+3*air;poly(mix('#ffffff',h.roof,air),[[x,y,z],[X,y,z],[X,m,r],[x,m,r]],'#14202a');poly(side,[[X,y,z],[X,Y,z],[X,m,r]],'#14202a');poly(mix('#ffffff',h.roof,air),[[x,Y,z],[X,Y,z],[X,m,r],[x,m,r]],'#14202a')}
  if(fine){g.globalAlpha=fine;const q=(a,b,lo,hi,col)=>poly(col,[[a,Y,lo],[b,Y,lo],[b,Y,hi],[a,Y,hi]],'#f7f6f2');for(let f=0;f<Math.floor(h.h/2.8);f++)for(let i=0;i<3;i++){const a=x+1+i*(w-1)/3;if(f||i<1)q(a,a+1.6,f*2.8+1,f*2.8+2.4,'#46545f')}q(x+w*.4,x+w*.4+1.2,0,2.3,'#4a2f28');q(X-4,X-1,0,2.4,photo?mix('#dcd8cd','#ffffff',photo):'#dcd8cd');g.globalAlpha=1}}
 if(air)trees.filter(q=>q[1]>12).forEach(tree)}
export function about(button,stats,squares,scene){const d=el('dialog',{id:'about'}),c=el('canvas',{width:1200,height:600}),h=el('h2',{id:'at',textContent:'How it works',tabIndex:-1}),name=el('div',{id:'sn'}),text=el('p',{id:'sx'});c.setAttribute('role','img');text.setAttribute('aria-live','polite');d.setAttribute('aria-labelledby','at');
 const calm=matchMedia('(prefers-reduced-motion: reduce)');let k=0,raf=0,auto=true,timer=0,poll=0;const stop=()=>{cancelAnimationFrame(raf);clearTimeout(timer)};
 const show=n=>{k=n;stop();[name.textContent,text.textContent]=steps[k];c.setAttribute('aria-label',steps[k].join('. '));back.disabled=!k;next.disabled=k===steps.length-1;const t0=performance.now(),tick=now=>{const t=calm.matches?1:Math.min(1,(now-t0)/900);draw(c,k,t*t*(3-2*t));if(t<1)raf=requestAnimationFrame(tick);else if(auto&&!calm.matches&&k<steps.length-1)timer=setTimeout(()=>show(k+1),2600)};raf=requestAnimationFrame(tick)};
 const b=(textContent,f)=>el('button',{type:'button',textContent,onclick:f}),back=b('Back',()=>{auto=false;show(k-1)}),next=b('Next',()=>{auto=false;show(k+1)}),again=b('Play again',()=>{auto=true;show(0)});
 const sys=system(stats,squares),data=dataTab(scene),plan=schema(),tabs=[['System',sys.root],['Cloudflare',delivery()],['Data and layers',plan.root],['Loading, live',data.root],['Build a street',el('div',{},c,name,text,el('nav',{},back,next,again))],['Real or guessed',el('div',{},...facts.map(([t,l])=>el('section',{},el('h3',{textContent:t}),el('ul',{},...l.map(x=>el('li',{textContent:x}))))))]];
 let at=0;const tickle=()=>{if(at===0)sys.update();if(at===2)plan.update();if(at===3)data.update()};
 const open=i=>{stop();tabs.forEach(([,p],j)=>{p.hidden=j!==i;btns[j].setAttribute('aria-selected',j===i)});at=i;tickle();if(i===4){auto=true;show(0)}},btns=tabs.map(([t,p],i)=>{p.classList.add('tab');p.setAttribute('role','tabpanel');p.setAttribute('aria-label',t);const x=b(t,()=>open(i));x.setAttribute('role','tab');return x}),list=el('div',{},...btns);list.setAttribute('role','tablist');list.style.cssText='display:flex;gap:8px;flex-wrap:wrap';
 d.append(el('header',{},h,list,b('Back to the ride',()=>d.close())),...tabs.map(t=>t[1]));
 document.body.append(d);d.onclose=()=>{stop();clearInterval(poll)};d.onclick=e=>{if(e.target===d)d.close()};
 const showTab=i=>{d.showModal();h.focus();d.scrollTop=0;open(i);poll=setInterval(tickle,500)};button.onclick=()=>{button.blur();showTab(0)};return showTab}
