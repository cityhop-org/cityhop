import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
await import('../../web/src/world.js');
const {shorten,boardWidth,signs,BOARD}=await import('../../web/src/buildings/signs.js');
const {plan}=await import('../../web/src/buildings/block.js');
const tile={ground:()=>0,aisles:[],lanes:[],streets:[{x:-50,y:-6,dx:200,dy:0,l2:40000,w:8}]};
const shops=(l,names,more={})=>plan([[0,0],[l,0],[l,12],[0,12]],[50,3,0x888888,0,names.map((n,i)=>[(i+.5)*l/names.length,2,n,'cafe'])],0,{...tile,...more}).signs;

test('a name keeps its letters while it fits, then ends in an ellipsis',()=>{assert.equal(shorten('Corner Books',1000),'Corner Books');assert.match(shorten('Corner Books',100),/^Corne?…$/);assert.equal(shorten('Corner Books',10),'')});
test('signs on one wall are the same height and never overlap, however tight it is',()=>{
 for(const l of[40,16]){const list=shops(l,['Subterranean Coffee Boutique','North Park Computers','Bo']).sort((a,b)=>a.s-b.s);assert.equal(list.length,3);
  for(const g of list){assert.equal(g.h,BOARD);assert.equal(g.board,'coffee');assert.ok(g.s-g.w/2>=-1e-6&&g.s+g.w/2<=l+1e-6)}
  for(let i=1;i<3;i++)assert.ok(list[i].s-list[i].w/2>=list[i-1].s+list[i-1].w/2)}
 assert.ok(Math.abs(shops(40,['Bo'])[0].w-boardWidth('Bo'))<1e-6);
});
test('places with a look of their own keep plain letters',()=>assert.equal(shops(40,['Bo'],{letters:true})[0].board,false));
test('one mesh holds every sign of a tile',()=>{assert.equal(signs([]),null);assert.equal(signs([...shops(40,['A','B']),...shops(40,['C'],{letters:true})]).geometry.attributes.position.count,12)});
