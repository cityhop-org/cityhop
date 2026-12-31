import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import {tiles} from '../../web/src/world.js';
import {soldHomes} from '../../web/src/sold-homes.js';
import {soldFloors} from '../../web/src/sold.js';
import {buildings,facts,hit,homeAt,homeOf,nearest,whatIs} from '../../web/src/homes.js';
import {numberAt} from '../../web/src/addresses.js';
import {homeLinks} from '../../web/src/links.js';

const square=(x,y,s=10)=>[[x,y],[x+s,y],[x+s,y+s],[x,y+s]];
// Flat ground at 5 m. Each building is [kind, outline, height in m, type].
function town(list,{v=[],sales,flats}={}){const b=list.map(([k,shape,h=8,type])=>[h*10,k,0,k===2?shape:[],type]),outlines=list.map(([k,P])=>k===2?null:P),t={i:0,j:0,H:new Float32Array(1089).fill(5),entries:b,taxed:v,outlines};
 if(sales)soldHomes(t,{sales,newest:'2025-09'},b,outlines,()=>5);if(flats)soldFloors(t,{b,s:flats},outlines,()=>5);tiles.clear();tiles.set('0_0',t);return buildings(t)}
const look=(from,to)=>{const d=to.map((v,i)=>v-from[i]),l=Math.hypot(...d);return[from,d.map(v=>v/l)]};
const everything=f=>JSON.stringify(f);

test('a click finds the building in front, from the street and from above',()=>{
 const[a,b]=town([[1,square(100,100)],[1,square(100,130)]]);
 assert.equal(hit(...look([105,60,7],[105,100,8])),a);
 assert.equal(hit(...look([105,60,60],[105,135,13])),b,'over the first roof');
 assert.equal(hit(...look([105,60,7],[105,20,7])),null);assert.equal(hit(...look([105,60,30],[105,80,5])),null);
 assert.equal(hit(...look([105,60,7],[105,100,8]),(x,y)=>y>70&&y<80?20:5),null,'a hill in between');
});
test('an office in front blocks the home behind it, and is never called a home',()=>{
 const[office]=town([[0,square(100,100),30],[1,square(100,130)]]);assert.equal(hit(...look([105,60,7],[105,135,8])),office);
 const w=whatIs(office);assert.equal(w.home,null);assert.match(w.word,/does not say/);
 assert.deepEqual(town([[3,square(0,0)],[4,square(20,0),8,'church'],[1,square(40,0,4)]]).map(q=>whatIs(q).home),[false,false,false],'shop, church and shed');
});
test('a sale in the street in front does not turn an office into a home',()=>{
 const sale=y=>[[105,y,300,'2025-05',1,'1 Main St']];
 assert.equal(whatIs(town([[0,square(100,100)]],{sales:sale(90)})[0]).home,null);
 const w=whatIs(town([[0,square(100,100)]],{sales:sale(105)})[0]);assert.equal(w.home,true);assert.equal(w.word,'Condo building');
});
test('guessed kinds are marked',()=>{const q=town([[1,square(100,100)],[4,square(130,100,20),12,'flats'],[2,[2000,1000,300,100,0,1]]]);
 assert.deepEqual(q.map(b=>whatIs(b).word),['House','Apartment building',...Array(4).fill('Townhouse')]);assert.ok(q.every(b=>whatIs(b).guess&&whatIs(b).source==='OpenStreetMap'));
 assert.equal(homeAt(186,100).home!==homeAt(213,100).home,true,'a row is one home at a time')});
test('the card gives the last sale, its source, and says when the match is not certain',()=>{
 const[q]=town([[1,square(100,100)]],{sales:[[105,90,640,'2025-03',0,'1 Main St']]}),f=facts(q,{sold:{source:'State records',url:'https://example.org'},zip:'06830',prices:{month:'2026-11',zips:{'06830':{value:699246,rent:2100}}}});
 assert.equal(f.title,'1 Main St');assert.equal(f.match,true);assert.match(f.note,/next door/);
 assert.deepEqual(f.rows.map(r=>[r.label,r.value,r.source,r.guess]),[['Last sale','$640K, Mar 2025','State records',true]]);assert.equal(f.missing,'tax value');
 assert.deepEqual(f.typical,{title:'Typical in zip 06830',value:'$699K',rent:'$2,100/mo',source:'Zillow Research, 2026-11'});
 const sure=facts(town([[1,square(100,100)]],{sales:[[105,105,640,'2025-03',0,'1 Main St']]})[0]);assert.equal(sure.match,false);assert.equal(sure.note,'');
 assert.equal(homeOf(tiles.get('0_0').homes[0].P).sales.length,1,'its price pin opens the same home');
});
test('a tax record gives address and tax value; year and bedrooms only when they are there',()=>{
 const rec=(year,beds)=>[[105,105,410,year,beds,1,'7 Oak Ln']],labels=f=>f.rows.map(r=>r.label);
 const f=facts(town([[0,square(100,100)]],{v:rec(0,0)})[0]);assert.equal(f.address,'7 Oak Ln');assert.equal(f.what.home,true);assert.deepEqual(labels(f),['Tax value']);assert.match(f.rows[0].more,/Not an asking price/);assert.doesNotMatch(everything(f),/[Bb]edroom|[Yy]ear/);
 assert.deepEqual(labels(facts(town([[1,square(100,100)]],{v:rec(1987,3)})[0])),['Tax value','Bedrooms','Year built']);
});
test('New York flats: the newest sale and how many',()=>{const[q]=town([[0,square(100,100,20),60]],{flats:[[0,20,[['15A',15,1500,'2026-07'],['12',0,800,'2026-02']]]]}),f=facts(q);
 assert.equal(f.what.home,true);assert.equal(f.rows[0].value,'$1.5M, Jul 2026');assert.match(f.rows[0].more,/Unit 15A. 2 sold here/);assert.match(f.rows[0].source,/NYC Open Data/)});
test('with nothing known the card says so and makes nothing up',()=>{const f=facts(town([[1,square(100,100)]])[0]);assert.equal(f.address,'');assert.equal(f.title,'Address not known');assert.deepEqual(f.rows,[]);assert.equal(f.missing,'address, last sale and tax value');assert.equal(f.typical,null);assert.deepEqual(f.links,[])});
test('an estimated address is marked and searched loosely',()=>{const[q]=town([[1,square(100,100)]]),f=facts(q,{number:'24 Oak Ln',zip:'06830'});assert.equal(f.title,'About 24 Oak Ln');assert.equal(f.guess,true);assert.match(f.note,/Estimated/);assert.equal(f.source,'US Census');assert.ok(!f.links[0][1].includes('%22'))});
test('the number is read from the right side of the street',()=>{const s=[['Oak Ln','06830',[101,98,0,0,0,0,200,100,98,1,0,0,0,200]]];assert.equal(numberAt(s,20,100),'150 Oak Ln');assert.equal(numberAt(s,-20,0),'101 Oak Ln');assert.equal(numberAt(s,300,100),'')});
test('the nearest home, ahead first, then the next one; a spot finds its home',()=>{
 const[behind,ahead,far]=town([[1,square(100,80)],[1,square(100,130)],[1,square(100,160)],[0,square(100,115)]]),me={x:105,y:100,a:0};
 assert.equal(nearest(me),ahead);assert.equal(nearest(me,new Set([ahead])),behind);assert.equal(nearest(me,new Set([ahead,behind])),far);assert.equal(nearest(me,new Set([ahead,behind,far])),null);
 assert.equal(nearest({x:105,y:900,a:0}),far,'and far away when nothing is close');
 assert.equal(homeAt(105,85),behind);assert.equal(homeAt(105,152),far);assert.equal(homeAt(400,400),null);
});
test('links go to listing sites over https, by address when there is one',()=>{const l=homeLinks('1 Main St #2','06830');assert.equal(l[1][1],'https://www.zillow.com/homes/1-Main-St-2-06830_rb/');assert.ok(l.every(([,u])=>u.startsWith('https://')));assert.equal(homeLinks('','06830').length,2)});
test.after(()=>tiles.clear());
