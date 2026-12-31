import test from 'node:test';
import assert from 'node:assert/strict';
import './fake-canvas.mjs';
import {progress} from '../../web/src/hop.js';
import {cityMatches,zipPoint,link,landing} from '../../web/src/cities.js';
test('a city is found by any word of its name, except the one you are in',()=>{
 assert.deepEqual(cityMatches('dun','nyc').map(r=>[r.title,r.href]),[['Dunwoody, GA','?town=dunwoody']]);
 assert.equal(cityMatches('manhat','dunwoody')[0].href,'./');assert.equal(cityMatches('NYC','dunwoody').length,1);
 assert.equal(cityMatches('dun','dunwoody').length,0);assert.equal(cityMatches('d','nyc').length,0);
});
test('a link to a spot in another city lands there',()=>{
 const url=link('dunwoody',[-12.345,60,1.5]);assert.deepEqual(landing(url),[-12.35,60,1.5].map(v=>+v.toFixed(2)));
 for(const bad of['','?at=','?at=1,2','?at=1,2,x'])assert.equal(landing(bad),null);
});
test('a zip code lands on the street nearest its middle',()=>{
 const idx={zips:{12345:[[0,0,100,0,100,100,0,100]]},streets:{A:[10,10,0],B:[50,50,0],C:[90,90,0],Far:[500,500,0]}};
 assert.deepEqual(zipPoint(idx,'12345'),[50,50,0]);assert.equal(zipPoint(idx,'99999'),null);
});
test('the loader counts squares and megabytes',()=>{
 assert.deepEqual(progress({got:9,need:14},420000),{share:9/14,text:'9 of 14 squares · 0.42 MB'});assert.equal(progress({got:0,need:0},0).share,0);
});
