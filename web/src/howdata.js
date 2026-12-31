// Two tabs of the "How it works" window: how data travels from Cloudflare to the browser, and what the data looks like.
import {layers,credit} from './layers.js';
import {world} from './world.js';
import {gz,DATA,county} from './net.js';
const NS='http://www.w3.org/2000/svg',S=(t,a={},...k)=>{const e=document.createElementNS(NS,t);for(const n in a)e.setAttribute(n,a[n]);e.append(...k);return e},el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};
let count=0;
// boxes: [x, y, w, title, second line, planned?]; lines: [path, label, label x, label y, planned?]
function figure(label,height,boxes,lines){const id='f'+count++,box=el('div',{className:'sys'});box.append(S('svg',{viewBox:`0 0 1000 ${height}`,role:'img','aria-label':label},
 S('defs',{},S('marker',{id,viewBox:'0 0 8 8',refX:7,refY:4,markerWidth:7,markerHeight:7,orient:'auto'},S('path',{d:'M0 0L8 4L0 8z'}))),
 ...lines.map(([d,,,,plan])=>S('path',{d,class:plan?'plan':'','marker-end':`url(#${id})`})),...lines.map(([,t,x,y])=>S('text',{class:'s',x,y,'text-anchor':'middle'},t)),
 ...boxes.map(([x,y,w,t,s,plan])=>S('g',{class:plan?'plan':''},S('rect',{x,y,width:w,height:62}),S('text',{x:x+14,y:y+26},t),S('text',{class:'s',x:x+14,y:y+46},s)))));return box}
const part=(title,text,...k)=>el('section',{},el('h3',{textContent:title}),el('p',{textContent:text}),...k);
export function delivery(){return el('div',{},
 part('When you ride','Your browser asks the Cloudflare data centre nearest to you for small files. There is no database: Cloudflare hands over the file as it is, and your device does the drawing.',
  figure('The browser asks a nearby Cloudflare data centre for the page, the list of squares and then each nearby square, and draws them.',250,[[20,30,210,'Your browser','decides what is near'],[395,30,210,'Cloudflare','data centre near you'],[770,30,210,'Site files','page, code, map files'],[20,166,210,'Graphics chip','draws the city']],
   [['M230 48H391','1. page, squares',311,40],['M605 48H766','2. finds the file',686,40],['M766 76H609','3. the file',686,95],['M391 76H234','4. up to 40 KB each',311,95],['M125 92V162','5. unpack and draw',206,132]])),
 el('ol',{},...['The page and the code arrive first, then index.json.gz: the list of squares and streets.','For each square nearby: one shapes file and one small aerial photo. Sharper photos come only when you are close.','As you move, the next squares are fetched ahead of you and far ones are dropped.','Search, prices and extra layers load after the first picture, so they never slow the start.'].map(t=>el('li',{textContent:t}))),
 part('When something changes','Code and map files both go through GitHub. A failed test stops the update and the old version stays online.',
  figure('A change goes to GitHub, is tested there, and is published to Cloudflare as the live site.',122,[[20,30,200,'Someone\u2019s computer','code, or a rebuilt city'],[280,30,200,'GitHub','reviewed, kept forever'],[540,30,200,'GitHub checks','tests, privacy check'],[800,30,180,'Live site','updates by itself']],
   [['M220 61H276','push',248,50],['M480 61H536','starts',508,50],['M740 61H796','passes',768,50]])),
 part('The rest of the US: R2 storage','New York and Dunwoody are part of the site. Every other county is one big file in R2, Cloudflare\u2019s file storage. A list says where each square starts inside it, so your browser takes a few kilobytes out of the middle and never the whole file. Reading from R2 has no traffic fee.',
  figure('For a county, the browser asks the Worker for a piece of a file. The Worker looks up the live version and reads that piece from R2. The build uploads changed counties.',236,[[20,30,210,'Your browser','which squares are near?'],[395,30,210,'Worker','read-only, map files only'],[770,30,210,'R2 storage','one pack per county'],[770,152,210,'Map build','sends only what changed']],
   [['M230 48H391','bytes 81,200 to 95,900',311,40],['M605 48H766','that piece',686,40],['M766 76H609','a few KB',686,95],['M391 76H234','the squares',311,95],['M875 152V96','new version',930,128]])))}
// The files of one US county, 13089 being DeKalb County, Georgia.
const US=[['Live list','versions/13.json',[['13089','the county'],['map, find, around','name of the live file of each'],['','an update changes this file last']]],
 ['Pack','map/13089/4be1\u2026.pack',[['square, ground','shapes and a painted ground picture, pair after pair'],['','no names inside, only the list knows']]],
 ['Pack list','map/13089/4be1\u2026.json.gz',[['name, state','DeKalb County, GA'],['origin','latitude, longitude'],['start','where you begin'],['squares','i_j: start, size, picture size'],['buildings, bytes','totals']]],
 ['Search','find/13089/91c2\u2026.gz',[['streets','name, start point'],['places','name, position']]],
 ['Surroundings','around/13089/77d0\u2026.gz',[['zips','code, outline'],['prices','typical value and rent, by zip and area'],['map','county, neighbours, towns']]],
 ['Going back','history/13/2027-01-06.json',[['','what the live list said before that day']]]];
const cards=t=>el('div',{className:'tables'},...t.map(([n,f,rows])=>el('table',{},el('caption',{},n,el('small',{textContent:f})),el('tbody',{},...rows.map(([a,b])=>el('tr',{},a?el('th',{scope:'row',textContent:a}):'',el('td',{textContent:b,colSpan:a?1:2})))))));
const TABLES=[['City','index.json.gz',[['tiles','list of squares'],['streets','name, start point'],['zips','code, outline'],['origin','latitude, longitude']]],
 ['Square','i_j.json.gz',[['h','ground heights, every 16 m'],['b','buildings'],['r','roads'],['p','places'],['t','trees']]],
 ['Building','inside a square',[['height','10 cm steps'],['kind','house, shop, tower'],['colour','of the roof'],['shape','outline']]],
 ['Home','inside a square',[['x, y','position'],['value','in $1000'],['units','homes in the building'],['address','street and zip']]],
 ['Sale','inside a square, New York',[['unit','such as 15A'],['floor','read from the unit'],['price','in $1000'],['month','2026-07']]],
 ['Layer','layers.json.gz',[['name, about','what it is'],['source, license','where from, may we share'],['updated','date of the data'],['updated_by','who added it'],['records','place, name, value']]]];
// '2026-11' or '2026-11-30' to 'Nov 2026' and 'about 1 month ago'.
export function age(date,now=new Date()){const[y,m,d]=date.split('-').map(Number),name=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m-1],then=Date.UTC(y,d?m-1:m,d||0),days=Math.max(0,Math.floor((now-then)/864e5));
 return{label:d?`${name} ${d}, ${y}`:`${name} ${y}`,ago:days<2?'just now':days<14?`${days} days ago`:days<60?`${Math.round(days/7)} weeks ago`:days<700?`${Math.round(days/30.4)} months ago`:`${Math.round(days/365)} years ago`}}
function oldness(){const body=el('tbody'),note=el('p',{className:'per'}),table=el('table',{className:'old'},el('thead',{},el('tr',{},...['Data','From','Last updated'].map(t=>el('th',{scope:'col',textContent:t})))),body);let asked=false;
 return{root:part('How old is this?','The date of the data itself, as its source reports it.',table,note),load(){if(asked||!world.idx)return;asked=true;const row=(what,from,date)=>{const a=age(date);body.append(el('tr',{},el('td',{textContent:what}),el('td',{textContent:from}),el('td',{textContent:`${a.label}, ${a.ago}`})))};
  (county?Promise.resolve({rows:world.idx.dates||[]}):gz(DATA+'dates.json.gz')).then(d=>{for(const r of d.rows)row(r.what,r.source,r.date);for(const l of layers)row(l.name,l.source,l.updated);note.textContent=d.built?`Checked on ${age(d.built).label}. Ground photos come from USGS flights of different years.`:''}).catch(()=>{note.textContent='No dates are recorded for this place yet.'})}}}
export function schema(){const old=oldness();const list=el('div',{className:'lay'}),built=el('p',{className:'per'});return{root:el('div',{},old.root,
 part('What the data looks like','A city is cut into 512 m squares. Each square is one small file that holds everything standing on it. Extra data sits in layers beside it.',cards(TABLES)),built,
 part('How a US county is stored','The squares are the same as above. A county adds the files that let a browser find them. Names come from the content, so a changed file gets a new name and nothing is overwritten.',cards(US)),
 part('Layers in this city','Switch them on and off in the menu. Each one says where it is from and who last updated it.',list),
 part('Adding one','Write one file that describes itself and lists its places, then open a pull request. No code is needed. The build refuses a layer without a source, a date, a name, or permission to share.',
  figure('A layer file is checked, packed with the others and drawn with its own switch.',122,[[20,30,210,'layers/nyc/name.json','one file you write'],[290,30,200,'Check','source, date, permission'],[550,30,190,'layers.json.gz','all layers of a city'],[800,30,180,'In the ride','icons and a switch']],[['M230 61H286','',0,0],['M490 61H546','',0,0],['M740 61H796','',0,0]]))),
 update(){old.load();built.textContent=world.idx?`This city: ${world.idx.tiles.length} squares, ${Object.keys(world.idx.streets).length} named streets.`:'';list.replaceChildren(...(layers.length?layers.map(l=>el('p',{},el('b',{textContent:`${l.name}, ${l.records.length} places. `}),...credit(l))):[el('p',{textContent:'None yet.'})]))}}}
