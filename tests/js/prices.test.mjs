import './fake-canvas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {inRing,dollars}=await import('../../web/src/prices.js');
const {shade}=await import('../../web/src/minimap.js');
test('dollars',()=>assert.deepEqual([699246,1685,1250000,undefined].map(dollars),['$699K','$1,685','$1.25M','\u2013']));
test('inside an area',()=>{const r=[[0,0],[10,0],[10,10],[0,10]];assert.ok(inRing(r,5,5));assert.ok(!inRing(r,15,5))});
test('every value has a colour',()=>{for(const v of[1,5e5,9e5,5e6])assert.match(shade(v),/^#/)});
