import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.js';
import {measured} from '../../web/src/net.js';
import {plan,scanned} from '../../web/src/buildings/house.js';
test('measured heights go into the buildings, and not sure keeps the estimate',()=>{const o={b:[[56,1],[56,1],[90,0]]};measured(o,[3,[31,0,120],[392,0,1]]);assert.deepEqual(o.b.map(b=>b[0]),[31,56,120]);assert.deepEqual(o.roofs,[392,0,1])});
test('a list for another version of the map, or none, changes nothing',()=>{for(const list of[undefined,[2,[1,1],[0,0]]]){const o={b:[[56,1]]};measured(o,list);assert.equal(o.b[0][0],56);assert.equal(o.roofs,undefined)}});
test('the roof numbers mean what laser.py says',()=>{assert.equal(scanned(0),null);assert.deepEqual(scanned(24*16+8+4),{rise:2.4,hip:true,ridge:Math.PI/2});assert.equal(scanned(24*16).hip,false);assert.equal(scanned(1).ridge,null)});
const P=[[0,0],[20,0],[20,12],[0,12]],tile=roof=>({ground:()=>0,streets:[{x:-50,y:-8,dx:120,dy:0,l2:14400,w:8}],lanes:[],drives:[],lawns:[],solid:()=>false,blocked:()=>false,roofs:roof&&[roof]});
test('a house gets the ridge that was measured, whichever side the street is on',()=>{
 const along=plan(P,[30,1,0x777777],0,tile(24*16)).R[0],away=plan(P,[30,1,0x777777],0,tile(24*16+4)).R[0];
 assert.equal(along.along,'x');assert.ok(Math.abs(along.rise-2.4)<.01);assert.deepEqual(along.ends,['gable','gable']);assert.equal(away.along,'y');assert.ok(Math.abs(away.rise-2.4)<.01);
 assert.deepEqual(plan(P,[30,1,0x777777],0,tile(24*16+8)).R[0].ends,['hip','hip']);assert.ok(plan(P,[30,1,0x777777],0,tile(1)).R[0].rise<.5,'flat stays nearly flat');
 assert.ok(plan(P,[56,1,0x777777],0,tile(0)).R[0].rise>1,'no measurement: as before');
});
test('laser heights are map files too',async()=>{const key='roofs/06073/0123456789.roofs.json.gz',env={MAPS:{get:async k=>k===key?{body:'x'}:null}};assert.equal((await worker.fetch(new Request('https://x.test/us/'+key),env)).status,200)});
