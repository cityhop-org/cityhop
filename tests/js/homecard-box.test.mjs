// The card itself: what it says, and when it opens and closes. The page is a few lines of make-believe.
import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import * as T from '../../web/vendor/three.module.min.js';
import {tiles,world} from '../../web/src/world.js';
const node=tag=>{const n={tag,kids:[],style:{},attributes:{},append(...k){n.kids.push(...k)},replaceChildren(...k){n.kids=k},setAttribute(k,v){n.attributes[k]=v},getContext:()=>null};return n};
const words=n=>typeof n==='string'?n:n.kids.map(words).join(' ');
const find=(n,test)=>typeof n==='string'?null:test(n)?n:n.kids.map(k=>find(k,test)).find(Boolean)||null;
const square=(x,y,s)=>[[x,y],[x+s,y],[x+s,y+s],[x,y+s]];
const until=async ok=>{for(let i=0;i<200&&!ok();i++)await new Promise(r=>setTimeout(r,5));assert.ok(ok())};
test('the card opens on a home, says what is known, and closes',async()=>{
 const before=globalThis.document;globalThis.document={...before,createElement:node};
 try{const{homeCard}=await import('../../web/src/homecard.js');
  const g=new T.Group(),t={i:0,j:0,g,H:new Float32Array(1089),outlines:[square(100,100,10),square(200,100,30)],entries:[[80,1],[300,3]],places:[{type:'home',x:105,y:105,name:'$355K, 1990',address:'14 Main St'}]};
  tiles.clear();tiles.set('0_0',t);world.idx={origin:[40,-74],zips:{'00501':[[0,0,512,0,512,512,0,512]]}};
  const box=node('aside'),me={x:105,y:80,a:0},cam=new T.PerspectiveCamera(60,1,.1,1000);box.hidden=true;globalThis.innerWidth=globalThis.innerHeight=100;
  const card=homeCard(box,me,cam);card.nearest();await until(()=>card.isOpen());
  assert.match(words(box),/14 Main St/);assert.match(words(box),/Zip 00501/);assert.match(words(box),/Last sale Not known/);assert.match(words(box),/Tax value \$355K/);assert.doesNotMatch(words(box),/A guess/);assert.equal(g.children.length,1,'it glows');
  find(box,n=>n.className==='x').onclick();assert.equal(card.isOpen(),false);assert.equal(g.children.length,0,'and stops glowing');
  cam.position.set(105,5,-80);cam.lookAt(105,5,-105);cam.updateMatrixWorld();card.click(50,50);await until(()=>card.isOpen());
  me.y=300;card.leave();assert.equal(card.isOpen(),true);me.y=900;card.leave();assert.equal(card.isOpen(),false,'left behind');
  t.homes=[{P:t.outlines[0],sales:[[105,105,640,'2025-03',0,'12 Main St']]}];card.at(105,105);await until(()=>card.isOpen());assert.match(words(box),/12 Main St/);assert.match(words(box),/\$640K, Mar 2025/);
  card.click(50,0);assert.equal(card.isOpen(),false,'a click on the sky closes it');
 }finally{globalThis.document=before;tiles.clear()}
});
