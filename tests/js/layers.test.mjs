import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import {merge,FALLBACK} from '../../web/src/config.js';
import {shown} from '../../web/src/layers.js';
test('a layer follows its own default until the rider chooses',()=>{
 assert.equal(shown({id:'a',on:true},[]),true);assert.equal(shown({id:'a',on:false},[]),false);
 assert.equal(shown({id:'a',on:true},['-a']),false);assert.equal(shown({id:'a',on:false},['+a']),true);
});
test('saved layer choices are cleaned',()=>{
 assert.deepEqual(merge(FALLBACK,{layers:['+schools','<b>',3,'-crime-map']}).layers,['+schools','-crime-map']);
 assert.deepEqual(merge(FALLBACK,{layers:{}}).layers,[]);
});
