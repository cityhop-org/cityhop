import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import {tiles,world} from '../../web/src/world.js';
import {seen,kindOf,homeAhead,factsOf,outlineOf} from '../../web/src/homecard.js';
import {nearestAddress} from '../../web/src/addresses.js';
import {toLatLon,toLocal} from '../../web/src/geo.js';
const square=(x,y,s)=>[[x,y],[x+s,y],[x+s,y+s],[x,y+s]];
// Two houses, one behind the other, a row of townhouses and an office, on flat ground at height 0.
const town=(more={})=>{const t={i:0,j:0,g:{add(){}},H:new Float32Array(1089),outlines:[square(100,100,10),square(100,130,10),null,square(200,100,30)],entries:[[80,1],[80,1],[90,2,0,[3000,1000,400,100,0,1]],[300,0]],places:[],...more};tiles.clear();tiles.set('0_0',t);world.idx={origin:[40,-74],zips:{'00501':[[0,0,512,0,512,512,0,512]]}};return t};
test('a click meets the first building in line, the ground or the sky',()=>{
 town();const from=[105,80,5];assert.equal(seen(from,[0,1,0]).n,0);assert.equal(seen([105,80,12],[0,.99,-.1]).n,1,'over the first roof, into the second house');
 assert.equal(seen(from,[0,.7,-.7]),null);assert.equal(seen(from,[0,0,1]),null);assert.equal(seen([300,80,4],[0,1,0]).n,2);
});
test('a townhouse row gets an outline from its size and angle',()=>{const P=outlineOf(town(),2);assert.deepEqual(P[0],[280,95]);assert.deepEqual(P[2],[320,105])});
test('what is a home, and what is not',()=>{assert.equal(kindOf([80,1]),'House');assert.equal(kindOf([80,3]),'');assert.equal(kindOf([80,3],true),'Homes above shops');assert.equal(kindOf([80,4,0,[],'church']),'');assert.equal(kindOf([80,4,0,[],'flats']),'Apartments');assert.match(kindOf([300,0]),/homes or offices/)});
test('the key picks the nearest home ahead, never one behind',()=>{town();const me={x:105,y:80,a:0};assert.equal(homeAhead(me).n,0);assert.equal(homeAhead({...me,a:Math.PI}),null);assert.equal(homeAhead({...me,y:200,a:Math.PI}).n,1);assert.equal(homeAhead({...me,x:215,a:0},30),null,'an office is not a home')});
test('facts come with where they are from, and what is missing is empty',async()=>{
 const t=town();t.homes=[{P:t.outlines[0],sales:[[105,95,640,'2025-03',0,'12 Main St']]}];t.places=[{type:'home',x:105,y:135,name:'$355K, 1990',address:'14 Main St'}];
 const sold=await factsOf({t,n:0});assert.deepEqual([sold.address,sold.guess,sold.zip,sold.kind],['12 Main St',false,'00501','House']);assert.deepEqual(sold.sales,[{text:'12 Main St',price:'$640K',month:'Mar 2025'}]);
 const taxed=await factsOf({t,n:1});assert.equal(taxed.address,'14 Main St');assert.equal(taxed.tax,'$355K, 1990');assert.deepEqual(taxed.sales,[]);
 t.homes=[{P:t.outlines[3],sales:[[1,1,300,'2025-03',1,'5 Elm St Unit 2'],[1,1,200,'2025-01',1,'5 Elm St Unit 1']]}];const flats=await factsOf({t,n:3});assert.equal(flats.kind,'Apartments');assert.equal(flats.sales.length,2);tiles.clear();
});
test('a spot gets the number of its side of the street',()=>{
 const streets=[['Main St','00501',[101,98,0,0,0,0,200,100,98,1,0,0,0,200]]];assert.equal(nearestAddress(streets,-15,100).title,'151 Main St');assert.equal(+nearestAddress(streets,15,100).title.split(' ')[0]%2,0);assert.equal(nearestAddress(streets,300,100),null);assert.match(nearestAddress([['Cmt Uno',...streets[0].slice(1)]],15,100).title,/ Caminito Uno$/);
});
test('metres can be counted from another map',()=>{town();const p=toLatLon(1000,2000);assert.ok(Math.hypot(...toLocal(...p).map((v,i)=>v-[1000,2000][i]))<1e-6);const q=toLocal(...p,[40.01,-74]);assert.ok(Math.abs(q[0]-1000)<1&&q[1]<900)});
