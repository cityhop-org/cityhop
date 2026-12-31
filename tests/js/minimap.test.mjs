import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
const {fit,toMetres,unpack}=await import('../../web/src/minimap.js');
test('fit centres the box and keeps it inside',()=>{const v=fit([0,0,1000,500],300,200,10);assert.equal(v.x,500);assert.ok(1000*v.k<=280.001&&500*v.k<=180.001)});
test('a click in the middle is the middle, and up is north',()=>{const v={k:.5,x:10,y:20};assert.deepEqual(toMetres(v,150,100,300,200),[10,20]);assert.ok(toMetres(v,150,50,300,200)[1]>20)});
test('unpack undoes the deltas',()=>assert.deepEqual(unpack([5,5,1,-2]),[[5,5],[6,3]]));
